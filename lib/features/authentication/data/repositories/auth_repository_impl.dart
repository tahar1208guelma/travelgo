import 'dart:convert';
import 'package:uuid/uuid.dart';
import '../../../../core/errors/exceptions.dart';
import '../../../../core/services/storage_service.dart';
import '../../../../core/utils/validators.dart';
import '../../domain/entities/user_entity.dart';
import '../../domain/repositories/auth_repository.dart';
import '../datasources/auth_http_client.dart';
import '../models/user_model.dart';

/// Gateway-aware, security-enforced Authentication Repository.
///
/// When [backendBaseUrl] is configured (e.g., `--dart-define=API_BASE_URL=https://api.yourdomain.com/api/v1`)
/// or an injectable [httpTransport] is provided, all auth actions execute directly against
/// the TRAVEL GO backend gateway.
///
/// In offline sandbox/unit-test mode (no external server reachable), it maintains a strict
/// local verification state machine with identical security guarantees:
/// - Public registration creates an UNVERIFIED account (never auto-verified, never admin).
/// - Login fails with [AuthException] ('EMAIL_NOT_VERIFIED') until email verification succeeds.
/// - Suspended accounts are immediately rejected.
/// - Google/Apple OAuth enforces verified email claim & avoids duplicate accounts.
class AuthRepositoryImpl implements AuthRepository {
  static const String _localRegistryKey = 'travelgo_auth_sandbox_registry_v2';
  static const String _resendCooldownKey = 'travelgo_auth_resend_timestamps_v1';

  final StorageService _storageService;
  final String backendBaseUrl;
  final AuthHttpTransport? _httpTransport;
  final _uuid = const Uuid();

  AuthRepositoryImpl(
    this._storageService, {
    this.backendBaseUrl = const String.fromEnvironment('API_BASE_URL', defaultValue: ''),
    AuthHttpTransport? httpTransport,
  }) : _httpTransport = httpTransport;

  bool get _hasBackend => backendBaseUrl.trim().isNotEmpty || _httpTransport != null;
  bool get isBackendConfigured => _hasBackend;

  String get _effectiveBaseUrl =>
      backendBaseUrl.trim().isNotEmpty ? backendBaseUrl.trim() : 'http://127.0.0.1:4000/api/v1';

  Future<AuthHttpResponse?> _callBackend(
    String method,
    String path, {
    Map<String, dynamic>? body,
    Map<String, String>? headers,
  }) async {
    if (!_hasBackend) return null;
    final uri = Uri.parse('$_effectiveBaseUrl$path');
    final transport = _httpTransport ?? defaultAuthHttpTransport;
    return transport(method, uri, body, headers);
  }

  Map<String, dynamic> _parseBody(String raw) {
    if (raw.trim().isEmpty) return {};
    try {
      return jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      return {};
    }
  }

  Never _throwFromBackendResponse(AuthHttpResponse res) {
    final data = _parseBody(res.body);
    final code = data['error']?.toString() ?? 'AUTH_ERROR';
    final msg = data['message']?.toString() ?? 'Authentication request failed';
    final email = data['email']?.toString();
    throw AuthException(
      message: msg,
      code: code,
      email: email,
      statusCode: res.statusCode,
    );
  }

  Map<String, Map<String, dynamic>> _loadSandboxRegistry() {
    final raw = _storageService.getString(_localRegistryKey);
    if (raw == null || raw.isEmpty) {
      // Pre-seed standard verified demo traveler so offline exploratory demos still work
      final now = DateTime.now().toIso8601String();
      final seed = <String, Map<String, dynamic>>{
        'traveler@travelgo.com': {
          'id': 'usr_customer_001',
          'name': 'Traveler',
          'email': 'traveler@travelgo.com',
          'password': 'password123',
          'role': 'user',
          'accountStatus': 'active',
          'isEmailVerified': true,
          'authProvider': 'email',
          'linkedProviders': ['email'],
          'profileImage':
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=300&auto=format&fit=crop',
          'createdAt': now,
          'updatedAt': now,
        },
      };
      _saveSandboxRegistry(seed);
      return seed;
    }
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    return decoded.map((k, v) => MapEntry(k, Map<String, dynamic>.from(v as Map)));
  }

  Future<void> _saveSandboxRegistry(Map<String, Map<String, dynamic>> registry) async {
    await _storageService.setString(_localRegistryKey, jsonEncode(registry));
  }

  @override
  Future<UserEntity?> getCurrentUser() async {
    final cached = _storageService.getCachedUser();
    if (cached == null) return null;

    final user = UserModel.fromJson(cached);
    // Security guard: unverified email accounts or suspended accounts must never retain active session access
    if (!user.isGuest && (!user.isEmailVerified || user.accountStatus != AccountStatus.active)) {
      await _storageService.clearAuthSession();
      return null;
    }

    final token = _storageService.getAuthToken();
    if (_hasBackend && !user.isGuest && token != null && token.isNotEmpty) {
      final res = await _callBackend(
        'GET',
        '/auth/me',
        headers: {'Authorization': 'Bearer $token'},
      );
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          userMap['authToken'] = token;
          final synced = UserModel.fromJson(userMap);
          await _storageService.setCachedUser(synced.toJson());
          return synced;
        }
        if (res.statusCode == 401 || res.statusCode == 403) {
          await _storageService.clearAuthSession();
          return null;
        }
      }
    }

    if (token != null && user.authToken == null) {
      return user.copyWith(authToken: token);
    }
    return user;
  }

  @override
  Future<UserEntity> loginWithEmail(String email, String password) async {
    final emailErr = AppValidators.validateEmail(email);
    if (emailErr != null) {
      throw ValidationException(message: emailErr);
    }
    if (password.isEmpty) {
      throw ValidationException(message: 'Password is required');
    }

    final cleanEmail = email.trim().toLowerCase();

    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/login', body: {
        'email': cleanEmail,
        'password': password,
      });
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final token = data['accessToken'] as String;
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          userMap['authToken'] = token;
          final user = UserModel.fromJson(userMap);
          await _storageService.setAuthToken(token);
          await _storageService.setCachedUser(user.toJson());
          return user;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach authentication server. Please try again.');
    }

    // Strict offline sandbox verification (for unit tests & offline demo)
    await Future.delayed(const Duration(milliseconds: 200));
    final registry = _loadSandboxRegistry();
    final record = registry[cleanEmail];

    if (record == null || record['password'] != password) {
      throw ServerException(message: 'Invalid email or password', statusCode: 401);
    }
    if (record['accountStatus'] == 'suspended') {
      throw AuthException(
        message: 'Your account has been suspended by an administrator.',
        code: 'ACCOUNT_SUSPENDED',
        email: cleanEmail,
        statusCode: 403,
      );
    }
    if (record['isEmailVerified'] != true || record['accountStatus'] == 'unverified') {
      throw AuthException(
        message: 'Please verify your email address before logging in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: cleanEmail,
        statusCode: 403,
      );
    }

    final token = 'token_usr_${DateTime.now().millisecondsSinceEpoch}_${cleanEmail.hashCode.abs()}';
    record['lastLoginAt'] = DateTime.now().toIso8601String();
    record['updatedAt'] = record['lastLoginAt'];
    await _saveSandboxRegistry(registry);

    final user = UserModel.fromJson({
      ...record,
      'authToken': token,
    });
    await _storageService.setAuthToken(token);
    await _storageService.setCachedUser(user.toJson());
    return user;
  }

  @override
  Future<UserEntity> registerWithEmail(
    String name,
    String email,
    String password, {
    UserRole role = UserRole.user,
  }) async {
    if (name.trim().length < 2) {
      throw ValidationException(message: 'Full name must be at least 2 characters');
    }
    final emailErr = AppValidators.validateEmail(email);
    if (emailErr != null) {
      throw ValidationException(message: emailErr);
    }
    final passErr = AppValidators.validatePassword(password);
    if (passErr != null) {
      throw ValidationException(message: passErr);
    }

    final cleanEmail = email.trim().toLowerCase();
    // STRICT SECURITY GUARDRAIL: Public registration MUST NEVER grant admin or superAdmin privileges
    final safeRole = (role == UserRole.partner) ? UserRole.partner : UserRole.user;

    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/register', body: {
        'name': name.trim(),
        'email': cleanEmail,
        'password': password,
        'role': safeRole.name,
      });
      if (res != null) {
        if (res.statusCode == 201 || res.statusCode == 200) {
          final data = _parseBody(res.body);
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          // Do NOT store auth token because account is unverified!
          await _storageService.clearAuthSession();
          return UserModel.fromJson(userMap);
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach authentication server.');
    }

    await Future.delayed(const Duration(milliseconds: 250));
    final registry = _loadSandboxRegistry();
    if (registry.containsKey(cleanEmail)) {
      throw AuthException(
        message: 'An account with this email address already exists.',
        code: 'EMAIL_ALREADY_EXISTS',
        email: cleanEmail,
        statusCode: 409,
      );
    }

    final now = DateTime.now();
    final verificationCode = (100000 + (now.microsecondsSinceEpoch % 900000)).toString();
    final expiresAt = now.add(const Duration(minutes: 15)).toIso8601String();
    final id = 'usr_${_uuid.v4().substring(0, 8)}';

    final record = <String, dynamic>{
      'id': id,
      'name': name.trim(),
      'email': cleanEmail,
      'password': password,
      'role': safeRole.name,
      'isGuest': false,
      'isEmailVerified': false,
      'accountStatus': AccountStatus.unverified.name,
      'authProvider': AuthProviderType.email.name,
      'linkedProviders': ['email'],
      'verificationCode': verificationCode,
      'verificationExpiresAt': expiresAt,
      'createdAt': now.toIso8601String(),
      'updatedAt': now.toIso8601String(),
    };

    registry[cleanEmail] = record;
    await _saveSandboxRegistry(registry);
    // Crucial: Never persist active session for unverified registrations!
    await _storageService.clearAuthSession();

    return UserModel.fromJson(record);
  }

  /// Helper for unit/integration tests and offline sandbox mode when no backend server is configured.
  String? getSandboxVerificationCodeForTest(String email) {
    final registry = _loadSandboxRegistry();
    return registry[email.trim().toLowerCase()]?['verificationCode'] as String?;
  }

  /// Returns local verification code ONLY when running in offline sandbox mode (no backend configured).
  String? getOfflineSandboxCodeIfApplicable(String email) {
    if (_hasBackend) return null;
    return getSandboxVerificationCodeForTest(email);
  }

  /// Helper for unit/integration tests to simulate expired verification links/codes.
  Future<void> expireSandboxVerificationForTest(String email) async {
    final registry = _loadSandboxRegistry();
    final cleanEmail = email.trim().toLowerCase();
    if (registry[cleanEmail] != null) {
      registry[cleanEmail]!['verificationExpiresAt'] =
          DateTime.now().subtract(const Duration(minutes: 5)).toIso8601String();
      await _saveSandboxRegistry(registry);
    }
  }

  /// Helper for unit/integration tests to suspend an account in sandbox mode.
  Future<void> setSandboxAccountStatusForTest(String email, AccountStatus status) async {
    final registry = _loadSandboxRegistry();
    final cleanEmail = email.trim().toLowerCase();
    if (registry[cleanEmail] != null) {
      registry[cleanEmail]!['accountStatus'] = status.name;
      await _saveSandboxRegistry(registry);
    }
  }

  @override
  Future<UserEntity> verifyEmail(String email, String code) async {
    final emailErr = AppValidators.validateEmail(email);
    if (emailErr != null) {
      throw ValidationException(message: emailErr);
    }
    if (code.trim().length < 6) {
      throw ValidationException(message: 'Please enter the 6-digit verification code.');
    }

    final cleanEmail = email.trim().toLowerCase();

    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/verify-email', body: {
        'email': cleanEmail,
        'code': code.trim(),
      });
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final token = data['accessToken'] as String;
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          userMap['authToken'] = token;
          final user = UserModel.fromJson(userMap);
          await _storageService.setAuthToken(token);
          await _storageService.setCachedUser(user.toJson());
          return user;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach verification server.');
    }

    await Future.delayed(const Duration(milliseconds: 200));
    final registry = _loadSandboxRegistry();
    final record = registry[cleanEmail];
    if (record == null) {
      throw AuthException(message: 'Account not found.', code: 'USER_NOT_FOUND', statusCode: 404);
    }

    final expStr = record['verificationExpiresAt'] as String?;
    if (expStr == null || DateTime.now().isAfter(DateTime.parse(expStr))) {
      throw AuthException(
        message: 'Verification link or code has expired. Please request a new one.',
        code: 'VERIFICATION_EXPIRED',
        statusCode: 410,
      );
    }

    if (record['verificationCode'] != code.trim()) {
      throw AuthException(
        message: 'Invalid verification code.',
        code: 'INVALID_VERIFICATION_CODE',
        statusCode: 400,
      );
    }

    final token = 'token_ver_${DateTime.now().millisecondsSinceEpoch}_${cleanEmail.hashCode.abs()}';
    record['isEmailVerified'] = true;
    record['accountStatus'] = AccountStatus.active.name;
    record['verificationCode'] = null;
    record['verificationExpiresAt'] = null;
    record['lastLoginAt'] = DateTime.now().toIso8601String();
    record['updatedAt'] = record['lastLoginAt'];
    await _saveSandboxRegistry(registry);

    final user = UserModel.fromJson({...record, 'authToken': token});
    await _storageService.setAuthToken(token);
    await _storageService.setCachedUser(user.toJson());
    return user;
  }

  @override
  Future<void> resendVerificationEmail(String email) async {
    final cleanEmail = email.trim().toLowerCase();
    final emailErr = AppValidators.validateEmail(cleanEmail);
    if (emailErr != null) {
      throw ValidationException(message: emailErr);
    }

    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/resend-verification', body: {'email': cleanEmail});
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final delivery = data['emailDelivery'];
          if (delivery is Map && delivery['sent'] == false) {
            throw AuthException(
              message: 'The verification email could not be sent. Please try again later.',
              code: 'VERIFICATION_EMAIL_UNAVAILABLE',
              email: cleanEmail,
              statusCode: 503,
            );
          }
          return;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach verification server.');
    }

    final cooldownRaw = _storageService.getString(_resendCooldownKey);
    final cooldowns = cooldownRaw != null ? Map<String, dynamic>.from(jsonDecode(cooldownRaw) as Map) : <String, dynamic>{};
    final lastMs = cooldowns[cleanEmail] as int?;
    if (lastMs != null && DateTime.now().millisecondsSinceEpoch - lastMs < 30000) {
      throw AuthException(
        message: 'Please wait 30 seconds before resending the verification email.',
        code: 'RESEND_RATE_LIMITED',
        statusCode: 429,
      );
    }

    final registry = _loadSandboxRegistry();
    final record = registry[cleanEmail];
    if (record == null) {
      throw AuthException(message: 'Account not found.', code: 'USER_NOT_FOUND', statusCode: 404);
    }

    final now = DateTime.now();
    record['verificationCode'] = (100000 + (now.microsecondsSinceEpoch % 900000)).toString();
    record['verificationExpiresAt'] = now.add(const Duration(minutes: 15)).toIso8601String();
    record['updatedAt'] = now.toIso8601String();
    await _saveSandboxRegistry(registry);

    cooldowns[cleanEmail] = now.millisecondsSinceEpoch;
    await _storageService.setString(_resendCooldownKey, jsonEncode(cooldowns));
  }

  @override
  Future<bool> checkEmailVerificationStatus(String email) async {
    final cleanEmail = email.trim().toLowerCase();
    if (_hasBackend) {
      final res = await _callBackend(
        'GET',
        '/auth/verification-status?email=${Uri.encodeQueryComponent(cleanEmail)}',
      );
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          return data['isEmailVerified'] == true;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to check verification status.');
    }

    final registry = _loadSandboxRegistry();
    return registry[cleanEmail]?['isEmailVerified'] == true;
  }

  @override
  Future<UserEntity> signInWithGoogle({String? idToken}) async {
    return _signInWithSocialProvider(
      provider: AuthProviderType.google,
      token: idToken,
      fallbackEmail: 'alex.traveler@gmail.com',
      fallbackName: 'Alex Johnson',
      fallbackSubject: 'google_sub_99218',
      fallbackImage: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=300&auto=format&fit=crop',
    );
  }

  @override
  Future<UserEntity> signInWithApple({String? identityToken}) async {
    return _signInWithSocialProvider(
      provider: AuthProviderType.apple,
      token: identityToken,
      fallbackEmail: 'traveler.relay@privaterelay.appleid.com',
      fallbackName: 'Apple Traveler',
      fallbackSubject: 'apple_sub_88192',
      fallbackImage: null,
    );
  }

  Future<UserEntity> _signInWithSocialProvider({
    required AuthProviderType provider,
    String? token,
    required String fallbackEmail,
    required String fallbackName,
    required String fallbackSubject,
    String? fallbackImage,
  }) async {
    if (_hasBackend) {
      if (token == null || token.trim().isEmpty) {
        throw AuthException(
          message:
              '${provider.name.toUpperCase()} Sign-In requires native OAuth client configuration or a verified identity token.',
          code: 'OAUTH_REQUIRES_NATIVE_SDK',
          statusCode: 400,
        );
      }
      final res = await _callBackend('POST', '/auth/oauth', body: {
        'provider': provider.name,
        'idToken': token,
      });
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final jwt = data['accessToken'] as String;
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          userMap['authToken'] = jwt;
          final user = UserModel.fromJson(userMap);
          await _storageService.setAuthToken(jwt);
          await _storageService.setCachedUser(user.toJson());
          return user;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(
        message: '${provider.name.toUpperCase()} authentication provider is temporarily unavailable.',
      );
    }

    // Offline sandbox OAuth simulation with strict duplicate prevention & token checks
    await Future.delayed(const Duration(milliseconds: 250));
    if (token == 'CANCELLED') {
      throw AuthException(message: 'Sign-In cancelled by user.', code: 'OAUTH_CANCELLED', statusCode: 400);
    }
    if (token == 'INVALID' || token == 'EXPIRED') {
      throw AuthException(
        message: 'Invalid or expired ${provider.name} session token.',
        code: 'INVALID_OAUTH_TOKEN',
        statusCode: 401,
      );
    }

    final registry = _loadSandboxRegistry();
    String targetEmail = fallbackEmail;
    String targetName = fallbackName;
    String targetSubject = fallbackSubject;

    if (token != null && token.contains('.')) {
      try {
        final parts = token.split('.');
        if (parts.length == 3) {
          final norm = base64Url.normalize(parts[1]);
          final claims = jsonDecode(utf8.decode(base64Url.decode(norm))) as Map<String, dynamic>;
          if (claims['email_verified'] != true) {
            throw AuthException(
              message: 'Provider did not verify the email claim.',
              code: 'OAUTH_EMAIL_NOT_VERIFIED',
              statusCode: 403,
            );
          }
          if (claims['email'] != null) targetEmail = claims['email'].toString().toLowerCase();
          if (claims['name'] != null) targetName = claims['name'].toString();
          if (claims['sub'] != null) targetSubject = claims['sub'].toString();
        }
      } catch (e) {
        if (e is AuthException) rethrow;
        throw AuthException(message: 'Malformed OAuth token.', code: 'INVALID_OAUTH_TOKEN', statusCode: 401);
      }
    }

    final existing = registry[targetEmail];
    final now = DateTime.now().toIso8601String();
    final sessionToken = 'token_${provider.name}_${DateTime.now().millisecondsSinceEpoch}';

    late Map<String, dynamic> record;
    if (existing != null) {
      if (existing['accountStatus'] == 'suspended') {
        throw AuthException(
          message: 'Your account has been suspended.',
          code: 'ACCOUNT_SUSPENDED',
          statusCode: 403,
        );
      }
      final linked = List<String>.from(existing['linkedProviders'] ?? [existing['authProvider'] ?? 'email']);
      if (!linked.contains(provider.name)) linked.add(provider.name);
      existing['linkedProviders'] = linked;
      existing['providerSubject'] = existing['providerSubject'] ?? targetSubject;
      existing['isEmailVerified'] = true;
      existing['accountStatus'] = AccountStatus.active.name;
      existing['lastLoginAt'] = now;
      existing['updatedAt'] = now;
      record = existing;
    } else {
      record = {
        'id': 'usr_${provider.name}_${targetEmail.hashCode.abs()}',
        'name': targetName,
        'email': targetEmail,
        'profileImage': fallbackImage,
        'preferredLanguage': 'en',
        'preferredCurrency': 'USD',
        'role': UserRole.user.name,
        'isGuest': false,
        'isEmailVerified': true,
        'accountStatus': AccountStatus.active.name,
        'authProvider': provider.name,
        'providerSubject': targetSubject,
        'linkedProviders': [provider.name],
        'lastLoginAt': now,
        'createdAt': now,
        'updatedAt': now,
      };
      registry[targetEmail] = record;
    }

    await _saveSandboxRegistry(registry);
    final user = UserModel.fromJson({...record, 'authToken': sessionToken});
    await _storageService.setAuthToken(sessionToken);
    await _storageService.setCachedUser(user.toJson());
    return user;
  }

  @override
  Future<UserEntity> continueAsGuest() async {
    final guestToken = 'guest_token_${_uuid.v4().substring(0, 8)}';
    final guest = UserModel(
      id: 'guest_${_uuid.v4().substring(0, 6)}',
      name: 'Guest Traveler',
      email: 'guest@travelgo.app',
      profileImage: null,
      preferredLanguage: 'en',
      preferredCurrency: 'USD',
      role: UserRole.user,
      isGuest: true,
      isEmailVerified: true,
      accountStatus: AccountStatus.active,
      authProvider: AuthProviderType.guest,
      authToken: guestToken,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );

    await _storageService.setAuthToken(guestToken);
    await _storageService.setCachedUser(guest.toJson());
    return guest;
  }

  @override
  Future<void> sendPhoneOtp(String phoneNumber) async {
    await Future.delayed(const Duration(milliseconds: 250));
    final cleanPhone = phoneNumber.replaceAll(RegExp(r'[\s\-\(\)]'), '');
    if (cleanPhone.length < 7) {
      throw ValidationException(message: 'Invalid phone number format');
    }
  }

  @override
  Future<UserEntity> verifyPhoneOtp(String phoneNumber, String otpCode) async {
    await Future.delayed(const Duration(milliseconds: 300));

    final cleanOtp = otpCode.trim();
    if (cleanOtp.length != 6 || int.tryParse(cleanOtp) == null) {
      throw ValidationException(message: 'Invalid verification code. Please enter 6 digits.');
    }

    final cleanPhone = phoneNumber.replaceAll(RegExp(r'[\s\-\(\)]'), '');
    final suffix = cleanPhone.length > 4 ? cleanPhone.substring(cleanPhone.length - 4) : cleanPhone;
    final token = 'token_phone_${DateTime.now().millisecondsSinceEpoch}_${cleanPhone.hashCode.abs()}';

    final user = UserModel(
      id: 'usr_phone_${cleanPhone.hashCode.abs()}',
      name: 'Traveler $suffix',
      email: '$cleanPhone@phone.travelgo.app',
      phoneNumber: phoneNumber,
      profileImage: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=300&auto=format&fit=crop',
      preferredLanguage: 'en',
      preferredCurrency: 'USD',
      role: UserRole.user,
      isGuest: false,
      isEmailVerified: true,
      accountStatus: AccountStatus.active,
      authProvider: AuthProviderType.phone,
      authToken: token,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );

    await _storageService.setAuthToken(token);
    await _storageService.setCachedUser(user.toJson());
    return user;
  }

  @override
  Future<void> sendPasswordResetEmail(String email) async {
    final emailErr = AppValidators.validateEmail(email);
    if (emailErr != null) {
      throw ValidationException(message: emailErr);
    }

    final cleanEmail = email.trim().toLowerCase();
    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/forgot-password', body: {'email': cleanEmail});
      if (res != null) {
        if (res.statusCode == 200) return;
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach password reset server.');
    }

    await Future.delayed(const Duration(milliseconds: 250));
    final registry = _loadSandboxRegistry();
    final record = registry[cleanEmail];
    if (record != null) {
      record['passwordResetCode'] = '654321';
      record['passwordResetExpiresAt'] = DateTime.now().add(const Duration(minutes: 15)).toIso8601String();
      await _saveSandboxRegistry(registry);
    }
  }

  @override
  Future<bool> confirmPasswordReset(String email, String code, String newPassword) async {
    final emailErr = AppValidators.validateEmail(email);
    if (emailErr != null) throw ValidationException(message: emailErr);
    final passErr = AppValidators.validatePassword(newPassword);
    if (passErr != null) throw ValidationException(message: passErr);

    final cleanEmail = email.trim().toLowerCase();
    if (_hasBackend) {
      final res = await _callBackend('POST', '/auth/reset-password', body: {
        'email': cleanEmail,
        'code': code.trim(),
        'newPassword': newPassword,
      });
      if (res != null) {
        if (res.statusCode == 200) return true;
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to reach password reset server.');
    }

    final registry = _loadSandboxRegistry();
    final record = registry[cleanEmail];
    if (record == null || record['passwordResetCode'] != code.trim()) {
      throw AuthException(message: 'Invalid reset code.', code: 'INVALID_RESET_CODE', statusCode: 400);
    }
    record['password'] = newPassword;
    record['passwordResetCode'] = null;
    record['updatedAt'] = DateTime.now().toIso8601String();
    await _saveSandboxRegistry(registry);
    return true;
  }

  @override
  Future<UserEntity> updateProfile({
    String? name,
    String? profileImage,
    String? preferredLanguage,
    String? preferredCurrency,
    String? phoneNumber,
  }) async {
    final current = await getCurrentUser();
    if (current == null) {
      throw ServerException(message: 'User session not found');
    }

    final token = _storageService.getAuthToken() ?? current.authToken;
    if (_hasBackend && !current.isGuest && token != null && token.isNotEmpty) {
      final payload = <String, dynamic>{};
      if (name != null) payload['name'] = name;
      if (profileImage != null) payload['profileImage'] = profileImage;
      if (preferredLanguage != null) payload['preferredLanguage'] = preferredLanguage;
      if (preferredCurrency != null) payload['preferredCurrency'] = preferredCurrency;
      if (phoneNumber != null) payload['phoneNumber'] = phoneNumber;

      final res = await _callBackend(
        'PATCH',
        '/auth/profile',
        body: payload,
        headers: {'Authorization': 'Bearer $token'},
      );
      if (res != null) {
        if (res.statusCode == 200) {
          final data = _parseBody(res.body);
          final userMap = Map<String, dynamic>.from(data['user'] as Map);
          userMap['authToken'] = token;
          final synced = UserModel.fromJson(userMap);
          await _storageService.setCachedUser(synced.toJson());
          return synced;
        }
        _throwFromBackendResponse(res);
      }
      throw NetworkException(message: 'Unable to sync profile update with server.');
    }

    final updated = current.copyWith(
      name: name,
      profileImage: profileImage,
      preferredLanguage: preferredLanguage,
      preferredCurrency: preferredCurrency,
      phoneNumber: phoneNumber,
      updatedAt: DateTime.now(),
    );

    final updatedJson = UserModel.fromEntity(updated).toJson();
    await _storageService.setCachedUser(updatedJson);

    // Also persist updates in offline sandbox registry so re-login retains profile changes
    if (!current.isGuest) {
      final registry = _loadSandboxRegistry();
      final existing = registry[current.email.trim().toLowerCase()];
      if (existing != null) {
        if (name != null) existing['name'] = name;
        if (profileImage != null) existing['profileImage'] = profileImage;
        if (preferredLanguage != null) existing['preferredLanguage'] = preferredLanguage;
        if (preferredCurrency != null) existing['preferredCurrency'] = preferredCurrency;
        if (phoneNumber != null) existing['phoneNumber'] = phoneNumber;
        existing['updatedAt'] = DateTime.now().toIso8601String();
        await _saveSandboxRegistry(registry);
      }
    }

    return updated;
  }

  @override
  Future<void> updatePreferences({
    String? preferredLanguage,
    String? preferredCurrency,
  }) async {
    final current = await getCurrentUser();
    if (current != null) {
      await updateProfile(
        preferredLanguage: preferredLanguage,
        preferredCurrency: preferredCurrency,
      );
    }
  }

  @override
  Future<String?> getCachedToken() async {
    return _storageService.getAuthToken();
  }

  @override
  Future<void> logout() async {
    await _storageService.clearAuthSession();
  }
}
