import '../entities/user_entity.dart';

abstract class AuthRepository {
  /// Retrieves the currently cached user session, if available.
  Future<UserEntity?> getCurrentUser();

  /// Logs in with email and password credentials.
  /// Enforces server-side password checks, unverified email checks, and suspension checks.
  Future<UserEntity> loginWithEmail(String email, String password);

  /// Registers a new user. The account is created in an 'unverified' state
  /// and a secure verification code/link is dispatched to the user's email.
  Future<UserEntity> registerWithEmail(
    String name,
    String email,
    String password, {
    UserRole role = UserRole.user,
  });

  /// Verifies an unverified account using a 6-digit verification code or token.
  /// Activates the account upon successful verification.
  Future<UserEntity> verifyEmail(String email, String code);

  /// Requests a fresh verification email/code with client-side & server-side rate limiting.
  Future<void> resendVerificationEmail(String email);

  /// Re-checks the actual email verification status with the backend/database.
  Future<bool> checkEmailVerificationStatus(String email);

  /// Authenticates using Google Sign-In with OAuth token exchange and verified email claims.
  Future<UserEntity> signInWithGoogle({String? idToken});

  /// Authenticates using Apple Sign-In with identity token verification and private relay handling.
  Future<UserEntity> signInWithApple({String? identityToken});

  /// Initializes an unauthenticated/guest session.
  Future<UserEntity> continueAsGuest();

  /// Dispatches a password reset email/code to the given address.
  Future<void> sendPasswordResetEmail(String email);

  /// Confirms password reset using the verification code and a new secure password.
  Future<bool> confirmPasswordReset(String email, String code, String newPassword);

  /// Hooks for Phone OTP authentication
  Future<void> sendPhoneOtp(String phoneNumber);
  Future<UserEntity> verifyPhoneOtp(String phoneNumber, String otpCode);

  /// Updates profile information including language, currency, and phone.
  Future<UserEntity> updateProfile({
    String? name,
    String? profileImage,
    String? preferredLanguage,
    String? preferredCurrency,
    String? phoneNumber,
  });

  /// Convenience hook to update language/currency preferences.
  Future<void> updatePreferences({
    String? preferredLanguage,
    String? preferredCurrency,
  });

  /// Retrieves the active cached authentication token.
  Future<String?> getCachedToken();

  /// Terminates the current session and clears cached data and tokens.
  Future<void> logout();
}
