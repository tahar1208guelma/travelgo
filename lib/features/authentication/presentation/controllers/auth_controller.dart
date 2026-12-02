import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/errors/exceptions.dart';
import '../../../../core/services/storage_service.dart';
import '../../data/repositories/auth_repository_impl.dart';
import '../../domain/entities/user_entity.dart';
import '../../domain/repositories/auth_repository.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  final storage = ref.watch(storageServiceProvider);
  return AuthRepositoryImpl(storage);
});

final authStateProvider = StateNotifierProvider<AuthController, AsyncValue<UserEntity?>>((ref) {
  final repository = ref.watch(authRepositoryProvider);
  return AuthController(repository);
});

class AuthController extends StateNotifier<AsyncValue<UserEntity?>> {
  final AuthRepository _repository;

  String? lastErrorMessage;
  String? lastErrorCode;
  String? pendingVerificationEmail;

  AuthController(this._repository) : super(const AsyncValue.loading()) {
    checkCurrentUser();
  }

  UserEntity? get currentUser => state.value;
  bool get isAuthenticated =>
      state.value != null &&
      !(state.value?.isGuest ?? false) &&
      (state.value?.isEmailVerified ?? false) &&
      state.value?.accountStatus == AccountStatus.active;
  bool get isGuest => state.value?.isGuest ?? true;
  bool get isAdmin => state.value?.isAdmin ?? false;
  bool get isSuperAdmin => state.value?.isSuperAdmin ?? false;
  bool get isPartner => state.value?.isPartner ?? false;
  bool get isBackendConfigured {
    final repo = _repository;
    if (repo is AuthRepositoryImpl) return repo.isBackendConfigured;
    return false;
  }

  String? getOfflineSandboxVerificationCode(String email) {
    final repo = _repository;
    if (repo is AuthRepositoryImpl) {
      return repo.getOfflineSandboxCodeIfApplicable(email);
    }
    return null;
  }

  void _clearErrors() {
    lastErrorMessage = null;
    lastErrorCode = null;
  }

  void _captureError(Object e) {
    if (e is AuthException) {
      lastErrorMessage = e.message;
      lastErrorCode = e.code;
      if (e.email != null) pendingVerificationEmail = e.email;
    } else if (e is ValidationException) {
      lastErrorMessage = e.message;
      lastErrorCode = 'VALIDATION_ERROR';
    } else if (e is ServerException) {
      lastErrorMessage = e.message;
      lastErrorCode = e.code ?? 'SERVER_ERROR';
    } else if (e is NetworkException) {
      lastErrorMessage = e.message;
      lastErrorCode = 'NETWORK_ERROR';
    } else {
      lastErrorMessage = e.toString();
      lastErrorCode = 'UNKNOWN_ERROR';
    }
  }

  Future<void> checkCurrentUser() async {
    state = const AsyncValue.loading();
    try {
      final user = await _repository.getCurrentUser();
      state = AsyncValue.data(user);
    } catch (e, st) {
      _captureError(e);
      state = AsyncValue.error(e, st);
    }
  }

  Future<bool> login(String email, String password) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.loginWithEmail(email, password);
      pendingVerificationEmail = null;
      state = AsyncValue.data(user);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  /// Registers a new user in an UNVERIFIED state and sets [pendingVerificationEmail].
  Future<bool> register(
    String name,
    String email,
    String password, {
    UserRole role = UserRole.user,
  }) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.registerWithEmail(name, email, password, role: role);
      pendingVerificationEmail = user.email;
      // User is unverified so authenticated state remains null until verified
      state = const AsyncValue.data(null);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  Future<bool> verifyEmail(String email, String code) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.verifyEmail(email, code);
      pendingVerificationEmail = null;
      state = AsyncValue.data(user);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  Future<bool> resendVerificationEmail(String email) async {
    _clearErrors();
    try {
      await _repository.resendVerificationEmail(email);
      return true;
    } catch (e) {
      _captureError(e);
      return false;
    }
  }

  Future<bool> checkEmailVerificationStatus(String email) async {
    _clearErrors();
    try {
      return await _repository.checkEmailVerificationStatus(email);
    } catch (e) {
      _captureError(e);
      return false;
    }
  }

  Future<bool> loginWithGoogle({String? idToken}) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.signInWithGoogle(idToken: idToken);
      state = AsyncValue.data(user);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  Future<bool> loginWithApple({String? identityToken}) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.signInWithApple(identityToken: identityToken);
      state = AsyncValue.data(user);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  Future<bool> continueAsGuest() async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.continueAsGuest();
      state = AsyncValue.data(user);
      return true;
    } catch (e, st) {
      _captureError(e);
      state = AsyncValue.error(e, st);
      return false;
    }
  }

  Future<bool> sendPhoneOtp(String phoneNumber) async {
    _clearErrors();
    try {
      await _repository.sendPhoneOtp(phoneNumber);
      return true;
    } catch (e) {
      _captureError(e);
      return false;
    }
  }

  Future<bool> verifyPhoneOtp(String phoneNumber, String otpCode) async {
    _clearErrors();
    state = const AsyncValue.loading();
    try {
      final user = await _repository.verifyPhoneOtp(phoneNumber, otpCode);
      state = AsyncValue.data(user);
      return true;
    } catch (e) {
      _captureError(e);
      state = const AsyncValue.data(null);
      return false;
    }
  }

  Future<bool> sendPasswordReset(String email) async {
    _clearErrors();
    try {
      await _repository.sendPasswordResetEmail(email);
      return true;
    } catch (e) {
      _captureError(e);
      return false;
    }
  }

  Future<bool> confirmPasswordReset(String email, String code, String newPassword) async {
    _clearErrors();
    try {
      return await _repository.confirmPasswordReset(email, code, newPassword);
    } catch (e) {
      _captureError(e);
      return false;
    }
  }

  Future<void> updateProfile({
    String? name,
    String? profileImage,
    String? preferredLanguage,
    String? preferredCurrency,
    String? phoneNumber,
  }) async {
    try {
      final updated = await _repository.updateProfile(
        name: name,
        profileImage: profileImage,
        preferredLanguage: preferredLanguage,
        preferredCurrency: preferredCurrency,
        phoneNumber: phoneNumber,
      );
      state = AsyncValue.data(updated);
    } catch (e) {
      _captureError(e);
    }
  }

  Future<void> updateLanguagePreference(String languageCode) async {
    await updateProfile(preferredLanguage: languageCode);
  }

  Future<void> updateCurrencyPreference(String currencyCode) async {
    await updateProfile(preferredCurrency: currencyCode);
  }

  Future<void> logout() async {
    _clearErrors();
    pendingVerificationEmail = null;
    await _repository.logout();
    state = const AsyncValue.data(null);
  }
}
