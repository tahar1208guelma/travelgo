import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:travelgo/core/errors/exceptions.dart';
import 'package:travelgo/core/services/storage_service.dart';
import 'package:travelgo/features/authentication/data/datasources/auth_http_client.dart';
import 'package:travelgo/features/authentication/data/repositories/auth_repository_impl.dart';
import 'package:travelgo/features/authentication/domain/entities/user_entity.dart';
import 'package:travelgo/features/bookings/data/booking_repository_impl.dart';
import 'package:travelgo/features/bookings/domain/entities/booking_entity.dart';
import 'package:travelgo/providers_layer/travel_provider.dart';

String _buildUnsignedTestJwt(Map<String, dynamic> claims) {
  final h = base64Url.encode(utf8.encode(jsonEncode({'alg': 'HS256', 'typ': 'JWT'}))).replaceAll('=', '');
  final p = base64Url.encode(utf8.encode(jsonEncode(claims))).replaceAll('=', '');
  return '$h.$p.testsig12345';
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('Part 1 & 5: Email Registration & Verification Workflow Tests', () {
    late StorageService storage;
    late AuthRepositoryImpl repo;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      storage = await StorageService.init();
      repo = AuthRepositoryImpl(storage);
    });

    test('New valid email creates UNVERIFIED user without active session token', () async {
      final user = await repo.registerWithEmail('Alice Traveler', 'alice@example.com', 'StrongPass123');

      expect(user.email, 'alice@example.com');
      expect(user.isEmailVerified, isFalse);
      expect(user.accountStatus, AccountStatus.unverified);
      expect(user.role, UserRole.user);
      expect(storage.getAuthToken(), isNull);
    });

    test('Existing email registration is rejected', () async {
      await repo.registerWithEmail('Alice', 'dup@example.com', 'StrongPass123');
      expect(
        () => repo.registerWithEmail('Alice 2', 'dup@example.com', 'StrongPass123'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'EMAIL_ALREADY_EXISTS')),
      );
    });

    test('Invalid email and weak password are rejected', () async {
      expect(
        () => repo.registerWithEmail('Alice', 'bad-email', 'StrongPass123'),
        throwsA(isA<ValidationException>()),
      );
      expect(
        () => repo.registerWithEmail('Alice', 'valid@example.com', '12345'),
        throwsA(isA<ValidationException>()),
      );
      expect(
        () => repo.registerWithEmail('Alice', 'valid@example.com', 'passwordonly'),
        throwsA(isA<ValidationException>()),
      );
    });

    test('Login before email verification fails; succeeds after verification', () async {
      await repo.registerWithEmail('Bob', 'bob@example.com', 'SecurePass99');

      // Login BEFORE verification blocked
      await expectLater(
        () => repo.loginWithEmail('bob@example.com', 'SecurePass99'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'EMAIL_NOT_VERIFIED')),
      );

      final verifiedBefore = await repo.checkEmailVerificationStatus('bob@example.com');
      expect(verifiedBefore, isFalse);

      // Verify with actual generated code
      final code = repo.getSandboxVerificationCodeForTest('bob@example.com')!;
      final verifiedUser = await repo.verifyEmail('bob@example.com', code);
      expect(verifiedUser.isEmailVerified, isTrue);
      expect(verifiedUser.accountStatus, AccountStatus.active);
      expect(storage.getAuthToken(), isNotNull);

      final verifiedAfter = await repo.checkEmailVerificationStatus('bob@example.com');
      expect(verifiedAfter, isTrue);

      // Login AFTER verification succeeds
      final loggedIn = await repo.loginWithEmail('bob@example.com', 'SecurePass99');
      expect(loggedIn.email, 'bob@example.com');
      expect(loggedIn.isEmailVerified, isTrue);
    });

    test('Expired verification code fails; resending issues valid fresh code', () async {
      await repo.registerWithEmail('Eve', 'eve@example.com', 'SecurePass99');
      final oldCode = repo.getSandboxVerificationCodeForTest('eve@example.com')!;

      await repo.expireSandboxVerificationForTest('eve@example.com');

      await expectLater(
        () => repo.verifyEmail('eve@example.com', oldCode),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'VERIFICATION_EXPIRED')),
      );

      await repo.resendVerificationEmail('eve@example.com');
      final newCode = repo.getSandboxVerificationCodeForTest('eve@example.com')!;
      final verified = await repo.verifyEmail('eve@example.com', newCode);
      expect(verified.isEmailVerified, isTrue);

      // Immediate second resend blocked by rate limit
      await expectLater(
        () => repo.resendVerificationEmail('eve@example.com'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'RESEND_RATE_LIMITED')),
      );
    });

    test('Suspended account cannot log in', () async {
      await repo.registerWithEmail('Sam', 'sam@example.com', 'SecurePass99');
      final code = repo.getSandboxVerificationCodeForTest('sam@example.com')!;
      await repo.verifyEmail('sam@example.com', code);
      await repo.setSandboxAccountStatusForTest('sam@example.com', AccountStatus.suspended);

      await expectLater(
        () => repo.loginWithEmail('sam@example.com', 'SecurePass99'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'ACCOUNT_SUSPENDED')),
      );
    });
  });

  group('Part 2 & 5: Google and Apple OAuth Scenarios', () {
    late StorageService storage;
    late AuthRepositoryImpl repo;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      storage = await StorageService.init();
      repo = AuthRepositoryImpl(storage);
    });

    test('Google first-time and returning login avoids duplicate profiles', () async {
      final token = _buildUnsignedTestJwt({
        'sub': 'google_u1',
        'email': 'sophia@gmail.com',
        'name': 'Sophia Loren',
        'email_verified': true,
      });

      final first = await repo.signInWithGoogle(idToken: token);
      expect(first.email, 'sophia@gmail.com');
      expect(first.isEmailVerified, isTrue);
      expect(first.authProvider, AuthProviderType.google);

      final second = await repo.signInWithGoogle(idToken: token);
      expect(second.id, first.id);
    });

    test('Apple private relay login succeeds immediately without extra email verification', () async {
      final token = _buildUnsignedTestJwt({
        'sub': 'apple_u1',
        'email': 'xyz99@privaterelay.appleid.com',
        'name': 'Apple Private User',
        'email_verified': true,
      });

      final user = await repo.signInWithApple(identityToken: token);
      expect(user.email, 'xyz99@privaterelay.appleid.com');
      expect(user.isEmailVerified, isTrue);
      expect(user.authProvider, AuthProviderType.apple);
    });

    test('Cancelled, invalid/expired, unverified OAuth claims are rejected', () async {
      await expectLater(
        () => repo.signInWithGoogle(idToken: 'CANCELLED'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'OAUTH_CANCELLED')),
      );
      await expectLater(
        () => repo.signInWithApple(identityToken: 'EXPIRED'),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'INVALID_OAUTH_TOKEN')),
      );

      final unverifiedToken = _buildUnsignedTestJwt({
        'sub': 'g_unv',
        'email': 'unverified@gmail.com',
        'email_verified': false,
      });
      await expectLater(
        () => repo.signInWithGoogle(idToken: unverifiedToken),
        throwsA(isA<AuthException>().having((e) => e.code, 'code', 'OAUTH_EMAIL_NOT_VERIFIED')),
      );
    });

    test('Provider unavailable throws NetworkException when backend is configured and unreachable', () async {
      final networkRepo = AuthRepositoryImpl(
        storage,
        backendBaseUrl: 'https://api.travelgo.test/api/v1',
        httpTransport: (_, __, ___, ____) async => null,
      );

      await expectLater(
        () => networkRepo.signInWithGoogle(idToken: 'valid_token'),
        throwsA(isA<NetworkException>()),
      );
    });

    test('Profile updates and session checks sync with backend HTTP transport', () async {
      final calls = <String>[];
      var isSuspended = false;
      final fakeUser = {
        'id': 'usr_sync_1',
        'name': 'Original Name',
        'email': 'sync@example.com',
        'role': 'user',
        'isGuest': false,
        'isEmailVerified': true,
        'accountStatus': 'active',
        'authProvider': 'email',
        'createdAt': DateTime.now().toIso8601String(),
        'updatedAt': DateTime.now().toIso8601String(),
      };

      final syncRepo = AuthRepositoryImpl(
        storage,
        backendBaseUrl: 'https://api.travelgo.test/api/v1',
        httpTransport: (method, uri, body, headers) async {
          calls.add('$method ${uri.path}');
          if (uri.path.endsWith('/auth/login')) {
            return AuthHttpResponse(
              statusCode: 200,
              body: jsonEncode({'accessToken': 'jwt_sync_123', 'user': fakeUser}),
            );
          }
          if (uri.path.endsWith('/auth/profile') && method == 'PATCH') {
            return AuthHttpResponse(
              statusCode: 200,
              body: jsonEncode({
                'user': {...fakeUser, 'name': body!['name'], 'preferredLanguage': body['preferredLanguage']}
              }),
            );
          }
          if (uri.path.endsWith('/auth/me')) {
            if (!isSuspended) {
              return AuthHttpResponse(
                statusCode: 200,
                body: jsonEncode({'user': fakeUser}),
              );
            }
            return AuthHttpResponse(
              statusCode: 403,
              body: jsonEncode({'error': 'AccountSuspended', 'message': 'Suspended'}),
            );
          }
          return null;
        },
      );

      final loggedIn = await syncRepo.loginWithEmail('sync@example.com', 'StrongPass99');
      expect(loggedIn.name, 'Original Name');

      final updated = await syncRepo.updateProfile(name: 'Synced Name', preferredLanguage: 'ar');
      expect(updated.name, 'Synced Name');
      expect(updated.preferredLanguage, 'ar');
      expect(calls, contains('PATCH /api/v1/auth/profile'));

      // If backend /auth/me returns 403 (suspended), local session is cleared
      isSuspended = true;
      final currentAfterSuspend = await syncRepo.getCurrentUser();
      expect(currentAfterSuspend, isNull);
      expect(storage.getAuthToken(), isNull);
    });

    test('Existing email user links cleanly with Google OAuth without duplicate profile', () async {
      final reg = await repo.registerWithEmail('Link User', 'link@gmail.com', 'StrongPass99');
      final token = _buildUnsignedTestJwt({
        'sub': 'g_link_99',
        'email': 'link@gmail.com',
        'email_verified': true,
      });

      final linked = await repo.signInWithGoogle(idToken: token);
      expect(linked.id, reg.id);
      expect(linked.isEmailVerified, isTrue);
      expect(linked.accountStatus, AccountStatus.active);
    });
  });

  group('Role Hierarchy & Super Admin RBAC Checks', () {
    test('Super Admin and Admin permissions enforce least privilege', () {
      final superAdmin = UserEntity(
        id: 'sa_1',
        name: 'Founder',
        email: 'founder@travelgo.com',
        role: UserRole.superAdmin,
        isEmailVerified: true,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      );
      final admin = UserEntity(
        id: 'ad_1',
        name: 'Ops Admin',
        email: 'ops@travelgo.com',
        role: UserRole.admin,
        isEmailVerified: true,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      );

      expect(superAdmin.isSuperAdmin, isTrue);
      expect(superAdmin.canManageAdmins, isTrue);
      expect(superAdmin.canAccessAdminPanel, isTrue);

      expect(admin.isSuperAdmin, isFalse);
      expect(admin.isAdmin, isTrue);
      expect(admin.canManageAdmins, isFalse);
      expect(admin.canAccessAdminPanel, isTrue);
    });

    test('BookingRepositoryImpl syncs direct booking with backend and marks isDemo false', () async {
      final bookingRepo = BookingRepositoryImpl(
        null,
        'https://api.travelgo.test/api/v1',
        (method, uri, body, headers) async {
          if (uri.path.endsWith('/bookings') && method == 'POST') {
            return AuthHttpResponse(
              statusCode: 201,
              body: jsonEncode({
                'success': true,
                'booking': {
                  'id': 'bk_live_99',
                  'bookingReference': 'TG-777111',
                },
              }),
            );
          }
          return null;
        },
      );

      expect(await bookingRepo.getUserBookings('usr_1'), isEmpty);

      final created = await bookingRepo.createDirectBooking(
        DirectBookingRequest(
          userId: 'usr_1',
          itemId: 'ht_1',
          bookingType: BookingType.hotel,
          itemName: 'Live Hotel Oran',
          startDate: DateTime(2027, 6, 1),
          basePriceUSD: 150.0,
          taxesUSD: 15.0,
          serviceFeeUSD: 1.0,
          totalAmountUSD: 166.0,
          passengerOrGuestName: 'Taher Guest',
          contactEmail: 'taher@example.com',
          contactPhone: '+213555112233',
          paymentMethod: 'card',
        ),
      );

      expect(created.bookingId, 'bk_live_99');
      expect(created.bookingReference, 'TG-777111');
      expect(created.status, BookingStatus.pending);
      expect(created.document.isDemo, isFalse);
    });
  });
}
