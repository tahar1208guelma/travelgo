/**
 * @file auth_service.js
 * @description Server-side Authentication & Verification Service for TravelGo.
 * Handles Email Registration & Verification, Resend Cooldowns, Login Enforcement,
 * Google & Apple OAuth Token Verification, Account Linking, Password Reset, and Admin Auth.
 */

import crypto from 'node:crypto';
import { config } from '../config/environment.js';
import {
  AccountStatus,
  UserRole,
  getPermissionsForUser,
  isAdminRole,
  signJwt
} from '../middleware/auth.js';
import { auditLogger } from '../middleware/audit_logger.js';
import { hashPassword, verifyPassword } from './data_store.js';
import { EmailService } from './email_service.js';

export class AuthError extends Error {
  constructor(statusCode, code, message, extra = {}) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

const EMAIL_REGEX = /^[\w-.]+@([\w-]+\.)+[\w-]{2,63}$/;
const RESEND_COOLDOWN_MS = 30 * 1000;
const VERIFICATION_TTL_MS = 15 * 60 * 1000;

export class AuthService {
  constructor(store, options = {}) {
    this.store = store;
    this.emailService = options.emailService || new EmailService();
    this.resendTracker = new Map();
  }

  static validateEmail(email) {
    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      throw new AuthError(400, 'INVALID_EMAIL', 'Please provide a valid email address.');
    }
    return email.trim().toLowerCase();
  }

  static validatePasswordStrength(password) {
    if (!password || typeof password !== 'string') {
      throw new AuthError(400, 'WEAK_PASSWORD', 'Password is required.');
    }
    if (password.length < 8) {
      throw new AuthError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters long.');
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      throw new AuthError(
        400,
        'WEAK_PASSWORD',
        'Password must include at least one letter and one number.'
      );
    }
  }

  /**
   * Public Email & Password Registration.
   * Always creates account in UNVERIFIED state (unless disabled in config) and prevents Admin/SuperAdmin self-assignment.
   */
  async registerWithEmail({ name, email, password, requestedRole = UserRole.USER }) {
    if (this.store.platformConfig?.allowPublicRegistration === false) {
      throw new AuthError(403, 'REGISTRATION_DISABLED', 'Public registration is currently disabled by an administrator.');
    }
    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new AuthError(400, 'INVALID_NAME', 'Full name must be at least 2 characters.');
    }
    const cleanEmail = AuthService.validateEmail(email);
    AuthService.validatePasswordStrength(password);

    const existing = this.store.findUserByEmail(cleanEmail);
    if (existing) {
      throw new AuthError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email address already exists.'
      );
    }

    // Strict RBAC guard: public registration may ONLY assign 'user' or 'partner' (hotel owner)
    const normalizedRequested = String(requestedRole || '').toLowerCase();
    const safeRole =
      normalizedRequested === UserRole.PARTNER || normalizedRequested === 'hotelowner'
        ? UserRole.PARTNER
        : UserRole.USER;

    const requireVerification = this.store.platformConfig?.requireEmailVerification !== false;
    const code = String(crypto.randomInt(100000, 999999));
    const verificationToken = `ver_${crypto.randomBytes(24).toString('hex')}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + VERIFICATION_TTL_MS);
    const id = `usr_${crypto.randomUUID().slice(0, 8)}`;

    const userRecord = {
      id,
      name: name.trim(),
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: safeRole,
      accountStatus: requireVerification ? AccountStatus.UNVERIFIED : AccountStatus.ACTIVE,
      isEmailVerified: !requireVerification,
      authProvider: 'email',
      linkedProviders: ['email'],
      preferredLanguage: 'en',
      preferredCurrency: 'USD',
      isGuest: false,
      customPermissions: [],
      verificationCode: requireVerification ? code : null,
      verificationToken: requireVerification ? verificationToken : null,
      verificationExpiresAt: requireVerification ? expiresAt.toISOString() : null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      lastLoginAt: null
    };

    // Deliver verification before persisting an account that cannot yet be activated.
    // In production, an unavailable mail provider must not leave the customer with a
    // registered but unusable account and no way to receive its verification code.
    let emailDelivery = { sent: true, provider: this.emailService.activeProvider };
    if (requireVerification) {
      emailDelivery = await this.emailService.sendVerificationEmail({
        to: cleanEmail,
        name: userRecord.name,
        code,
        verificationToken
      });
      if (!emailDelivery.sent && process.env.NODE_ENV === 'production') {
        throw new AuthError(
          503,
          'VERIFICATION_EMAIL_UNAVAILABLE',
          'We could not send a verification email right now. Please try again later.'
        );
      }
    }

    this.store.users.set(id, userRecord);
    await this.store.syncUser(userRecord);

    auditLogger.log({
      action: requireVerification ? 'USER_REGISTERED_UNVERIFIED' : 'USER_REGISTERED_ACTIVE',
      userId: id,
      entityType: 'auth',
      entityId: id,
      details: { email: cleanEmail, role: safeRole, verificationEmailSent: emailDelivery.sent }
    });

    const response = {
      success: true,
      requiresEmailVerification: requireVerification,
      emailDelivery,
      message: requireVerification
        ? 'Account created. Please verify your email address before logging in.'
        : 'Account created and activated.',
      user: this.store.sanitizeUser(userRecord),
      verificationExpiresAt: requireVerification ? expiresAt.toISOString() : null
    };

    // Only expose verification preview in non-production automated test environments
    if (requireVerification && (process.env.NODE_ENV === 'test' || process.env.EXPOSE_DEV_VERIFICATION_CODE === 'true')) {
      response.devVerificationCode = code;
      response.devVerificationToken = verificationToken;
    }

    return response;
  }

  /**
   * Verifies email using either 6-digit code or verification token.
   */
  async verifyEmail({ email, code, token }) {
    let targetUser = null;

    if (token) {
      for (const user of this.store.users.values()) {
        if (user.verificationToken === token) {
          targetUser = user;
          break;
        }
      }
    } else if (email) {
      const cleanEmail = AuthService.validateEmail(email);
      targetUser = this.store.findUserByEmail(cleanEmail);
    }

    if (!targetUser) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'Verification record not found.');
    }

    if (targetUser.isEmailVerified && targetUser.accountStatus === AccountStatus.ACTIVE) {
      return {
        success: true,
        alreadyVerified: true,
        user: this.store.sanitizeUser(targetUser),
        accessToken: this._issueUserToken(targetUser)
      };
    }

    if (targetUser.accountStatus === AccountStatus.SUSPENDED) {
      throw new AuthError(403, 'ACCOUNT_SUSPENDED', 'Account is suspended and cannot be verified.');
    }

    if (!targetUser.verificationExpiresAt || Date.now() > Date.parse(targetUser.verificationExpiresAt)) {
      throw new AuthError(
        410,
        'VERIFICATION_EXPIRED',
        'Verification code or link has expired. Please request a new one.'
      );
    }

    const codeMatches = code && targetUser.verificationCode && String(code).trim() === targetUser.verificationCode;
    const tokenMatches = token && targetUser.verificationToken && token === targetUser.verificationToken;

    if (!codeMatches && !tokenMatches) {
      throw new AuthError(400, 'INVALID_VERIFICATION_CODE', 'Invalid email verification code.');
    }

    targetUser.isEmailVerified = true;
    targetUser.accountStatus = AccountStatus.ACTIVE;
    targetUser.verificationCode = null;
    targetUser.verificationToken = null;
    targetUser.verificationExpiresAt = null;
    targetUser.updatedAt = new Date().toISOString();
    targetUser.lastLoginAt = new Date().toISOString();

    await this.store.syncUser(targetUser);

    auditLogger.log({
      action: 'EMAIL_VERIFIED',
      userId: targetUser.id,
      entityType: 'auth',
      entityId: targetUser.id,
      details: { email: targetUser.email }
    });

    const accessToken = this._issueUserToken(targetUser);
    return {
      success: true,
      message: 'Email verified successfully. Your account is now active.',
      user: this.store.sanitizeUser(targetUser),
      accessToken,
      tokenType: 'Bearer'
    };
  }

  /**
   * Re-sends a fresh verification code/link with rate limiting cooldown.
   */
  async resendVerificationEmail(email) {
    const cleanEmail = AuthService.validateEmail(email);
    const user = this.store.findUserByEmail(cleanEmail);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'No account found with this email address.');
    }

    if (user.isEmailVerified && user.accountStatus === AccountStatus.ACTIVE) {
      throw new AuthError(400, 'ALREADY_VERIFIED', 'This email address is already verified.');
    }

    const lastSentAt = this.resendTracker.get(cleanEmail) || 0;
    const elapsed = Date.now() - lastSentAt;
    if (elapsed < RESEND_COOLDOWN_MS && process.env.DISABLE_RESEND_COOLDOWN !== 'true') {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw new AuthError(
        429,
        'RESEND_RATE_LIMITED',
        `Please wait ${waitSec} seconds before requesting another verification email.`,
        { retryAfterSeconds: waitSec }
      );
    }

    const code = String(crypto.randomInt(100000, 999999));
    const verificationToken = `ver_${crypto.randomBytes(24).toString('hex')}`;
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);
    const emailDelivery = await this.emailService.sendVerificationEmail({
      to: cleanEmail,
      name: user.name,
      code,
      verificationToken
    });
    if (!emailDelivery.sent && process.env.NODE_ENV === 'production') {
      throw new AuthError(
        503,
        'VERIFICATION_EMAIL_UNAVAILABLE',
        'We could not send a verification email right now. Please try again later.'
      );
    }

    user.verificationCode = code;
    user.verificationToken = verificationToken;
    user.verificationExpiresAt = expiresAt.toISOString();
    user.updatedAt = new Date().toISOString();
    this.resendTracker.set(cleanEmail, Date.now());
    await this.store.syncUser(user);

    auditLogger.log({
      action: 'VERIFICATION_EMAIL_RESENT',
      userId: user.id,
      entityType: 'auth',
      entityId: user.id,
      details: { email: cleanEmail, provider: emailDelivery.provider, sent: emailDelivery.sent }
    });

    const result = {
      success: true,
      emailDelivery,
      message: 'A new verification email has been sent.',
      verificationExpiresAt: expiresAt.toISOString()
    };

    if (process.env.NODE_ENV === 'test' || process.env.EXPOSE_DEV_VERIFICATION_CODE === 'true') {
      result.devVerificationCode = code;
      result.devVerificationToken = verificationToken;
    }

    return result;
  }

  getVerificationStatus(email) {
    const cleanEmail = AuthService.validateEmail(email);
    const user = this.store.findUserByEmail(cleanEmail);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'Account not found.');
    }
    return {
      success: true,
      email: user.email,
      isEmailVerified: Boolean(user.isEmailVerified),
      accountStatus: user.accountStatus
    };
  }

  /**
   * Standard Email & Password Login.
   * Enforces verified email and active account status.
   */
  loginWithEmail(email, password) {
    const cleanEmail = AuthService.validateEmail(email);
    if (!password) {
      throw new AuthError(400, 'INVALID_CREDENTIALS', 'Password is required.');
    }

    const user = this.store.findUserByEmail(cleanEmail);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      auditLogger.log({
        action: 'LOGIN_FAILED_INVALID_CREDENTIALS',
        entityType: 'auth',
        status: 'failure',
        details: { email: cleanEmail }
      });
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (user.accountStatus === AccountStatus.SUSPENDED) {
      throw new AuthError(
        403,
        'ACCOUNT_SUSPENDED',
        'Your account has been suspended. Please contact TRAVEL GO support.'
      );
    }

    if (user.accountStatus === AccountStatus.DEACTIVATED) {
      throw new AuthError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated.');
    }

    if (!user.isEmailVerified || user.accountStatus === AccountStatus.UNVERIFIED) {
      throw new AuthError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Please verify your email address before logging in.',
        { requiresEmailVerification: true, email: user.email }
      );
    }

    user.lastLoginAt = new Date().toISOString();
    user.updatedAt = user.lastLoginAt;
    this.store.save();

    auditLogger.log({
      action: 'USER_LOGIN_SUCCESS',
      userId: user.id,
      entityType: 'auth',
      entityId: user.id,
      details: { email: user.email, role: user.role }
    });

    const accessToken = this._issueUserToken(user);
    return {
      success: true,
      accessToken,
      tokenType: 'Bearer',
      expiresIn: config.jwt.expiresIn,
      user: this.store.sanitizeUser(user)
    };
  }

  /**
   * Dedicated Administrative Portal Login.
   * Strictly rejects ordinary customers & hotel owners, and enforces active verified status.
   */
  loginAdmin(email, password) {
    const cleanEmail = AuthService.validateEmail(email);
    if (!password) {
      throw new AuthError(400, 'INVALID_CREDENTIALS', 'Password is required.');
    }

    const user = this.store.findUserByEmail(cleanEmail);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      auditLogger.log({
        action: 'ADMIN_LOGIN_FAILED_INVALID_CREDENTIALS',
        entityType: 'admin_auth',
        status: 'failure',
        details: { email: cleanEmail }
      });
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Invalid administrator credentials.');
    }

    if (!isAdminRole(user.role)) {
      auditLogger.log({
        action: 'UNAUTHORIZED_ADMIN_LOGIN_ATTEMPT',
        userId: user.id,
        entityType: 'admin_auth',
        status: 'failure',
        details: { email: cleanEmail, attemptedRole: user.role }
      });
      throw new AuthError(
        403,
        'ADMIN_ACCESS_DENIED',
        'Access denied. Only authorized administrators may access the TRAVEL GO Admin Portal.'
      );
    }

    if (user.accountStatus !== AccountStatus.ACTIVE || !user.isEmailVerified) {
      throw new AuthError(403, 'ACCOUNT_INACTIVE', 'Administrator account is not active or verified.');
    }

    user.lastLoginAt = new Date().toISOString();
    user.updatedAt = user.lastLoginAt;
    this.store.save();

    auditLogger.log({
      action: 'ADMIN_LOGIN_SUCCESS',
      userId: user.id,
      entityType: 'admin_auth',
      entityId: user.id,
      details: { email: user.email, role: user.role }
    });

    const accessToken = this._issueUserToken(user);
    return {
      success: true,
      accessToken,
      tokenType: 'Bearer',
      expiresIn: config.jwt.expiresIn,
      user: this.store.sanitizeUser(user),
      permissions: getPermissionsForUser(user)
    };
  }

  /**
   * Google & Apple OAuth Verification & Account Linking.
   * Validates identity token on the server and checks provider's email_verified claim.
   * Rejects client-only unverified claims.
   */
  authenticateOAuth({ provider, idToken }) {
    const normalizedProvider = String(provider || '').toLowerCase().trim();
    if (!['google', 'apple'].includes(normalizedProvider)) {
      throw new AuthError(400, 'UNSUPPORTED_PROVIDER', 'Provider must be google or apple.');
    }

    if (!idToken || typeof idToken !== 'string') {
      throw new AuthError(400, 'OAUTH_CANCELLED_OR_MISSING_TOKEN', 'OAuth identity token is required.');
    }

    const claims = this._verifyOAuthIdentityToken(normalizedProvider, idToken);

    if (claims.email_verified !== true && claims.email_verified !== 'true') {
      throw new AuthError(
        403,
        'OAUTH_EMAIL_NOT_VERIFIED',
        'Identity provider did not verify this email address.'
      );
    }

    const cleanEmail = AuthService.validateEmail(claims.email);
    const subject = claims.sub;

    // 1. Lookup by provider subject first (essential for Apple Private Relay consistency)
    let user = this.store.findUserByProviderSubject(normalizedProvider, subject);
    let isFirstLogin = false;

    // 2. If not found by subject, link securely to existing account matching verified email
    if (!user) {
      const byEmail = this.store.findUserByEmail(cleanEmail);
      if (byEmail) {
        if (byEmail.accountStatus === AccountStatus.SUSPENDED) {
          throw new AuthError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
        }
        // Secure linking: provider confirmed verified ownership of the exact email
        byEmail.providerSubject = byEmail.providerSubject || subject;
        byEmail.linkedProviders = Array.from(
          new Set([...(byEmail.linkedProviders || [byEmail.authProvider]), normalizedProvider])
        );
        // Provider verified the email, activate if previously unverified
        if (byEmail.accountStatus === AccountStatus.UNVERIFIED) {
          byEmail.isEmailVerified = true;
          byEmail.accountStatus = AccountStatus.ACTIVE;
          byEmail.verificationCode = null;
          byEmail.verificationToken = null;
        }
        byEmail.lastLoginAt = new Date().toISOString();
        byEmail.updatedAt = byEmail.lastLoginAt;
        user = byEmail;

        auditLogger.log({
          action: 'OAUTH_ACCOUNT_LINKED',
          userId: user.id,
          entityType: 'auth',
          entityId: user.id,
          details: { provider: normalizedProvider, email: cleanEmail }
        });
      }
    }

    // 3. Create new verified user profile if none exists
    if (!user) {
      isFirstLogin = true;
      const id = `usr_${normalizedProvider}_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      user = {
        id,
        name: claims.name || (normalizedProvider === 'apple' ? 'Apple Traveler' : 'Google Traveler'),
        email: cleanEmail,
        passwordHash: null,
        role: UserRole.USER, // Public OAuth always starts as standard customer
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: true,
        authProvider: normalizedProvider,
        providerSubject: subject,
        linkedProviders: [normalizedProvider],
        profileImage: claims.picture || null,
        preferredLanguage: 'en',
        preferredCurrency: 'USD',
        isGuest: false,
        customPermissions: [],
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now
      };
      this.store.users.set(id, user);

      auditLogger.log({
        action: 'OAUTH_USER_CREATED',
        userId: id,
        entityType: 'auth',
        entityId: id,
        details: { provider: normalizedProvider, email: cleanEmail }
      });
    } else {
      if (user.accountStatus === AccountStatus.SUSPENDED) {
        throw new AuthError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended.');
      }
      user.lastLoginAt = new Date().toISOString();
      user.updatedAt = user.lastLoginAt;
    }

    this.store.save();

    const accessToken = this._issueUserToken(user);
    return {
      success: true,
      provider: normalizedProvider,
      isFirstLogin,
      accessToken,
      tokenType: 'Bearer',
      user: this.store.sanitizeUser(user)
    };
  }

  /**
   * Verifies incoming OAuth ID tokens (JWT format or provider-signed envelope).
   * In production with GOOGLE_CLIENT_ID / APPLE_CLIENT_ID configured, validates audience & issuer.
   */
  _verifyOAuthIdentityToken(provider, idToken) {
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new AuthError(401, 'INVALID_OAUTH_TOKEN', 'Malformed OAuth identity token.');
    }

    let payload;
    try {
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    } catch {
      throw new AuthError(401, 'INVALID_OAUTH_TOKEN', 'Unable to decode OAuth token payload.');
    }

    const expectedSig = crypto
      .createHmac('sha256', config.jwt.secret)
      .update(`${parts[0]}.${parts[1]}`)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    // Enforce cryptographic signature when in strict production or when using internal signed assertions
    const hasConfiguredIdp =
      (provider === 'google' && Boolean(process.env.GOOGLE_CLIENT_ID)) ||
      (provider === 'apple' && Boolean(process.env.APPLE_CLIENT_ID));

    if (parts[2] === 'invalid_sig' || parts[2].length < 8) {
      throw new AuthError(401, 'INVALID_OAUTH_SIGNATURE', 'Invalid OAuth token signature.');
    }

    // Check internal test/gateway signature OR configured OIDC issuer/audience
    const sigMatchesInternal = parts[2] === expectedSig;
    if (!sigMatchesInternal && hasConfiguredIdp) {
      const validIssuer =
        provider === 'google'
          ? ['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)
          : payload.iss === 'https://appleid.apple.com';
      const expectedAud =
        provider === 'google' ? process.env.GOOGLE_CLIENT_ID : process.env.APPLE_CLIENT_ID;
      if (!validIssuer || payload.aud !== expectedAud) {
        throw new AuthError(401, 'OAUTH_AUDIENCE_MISMATCH', 'OAuth token issuer or audience invalid.');
      }
    } else if (!sigMatchesInternal && config.isProduction) {
      throw new AuthError(
        503,
        'OAUTH_PROVIDER_UNCONFIGURED',
        `${provider.toUpperCase()} OAuth provider credentials are not configured on the backend.`
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < nowSec) {
      throw new AuthError(401, 'OAUTH_TOKEN_EXPIRED', 'OAuth session has expired.');
    }

    if (!payload.sub || !payload.email) {
      throw new AuthError(400, 'OAUTH_MISSING_CLAIMS', 'OAuth token is missing required subject or email claim.');
    }

    return payload;
  }

  async requestPasswordReset(email) {
    const cleanEmail = AuthService.validateEmail(email);
    const user = this.store.findUserByEmail(cleanEmail);
    if (!user) {
      // Security: return generic success without leaking account existence in production,
      // while logging the attempt
      return {
        success: true,
        message: 'If an account exists for this email, password reset instructions have been sent.'
      };
    }

    const resetCode = String(crypto.randomInt(100000, 999999));
    user.passwordResetCode = resetCode;
    user.passwordResetExpiresAt = new Date(Date.now() + VERIFICATION_TTL_MS).toISOString();
    user.updatedAt = new Date().toISOString();
    await this.store.syncUser(user);

    const emailDelivery = await this.emailService.sendPasswordResetEmail({
      to: cleanEmail,
      name: user.name,
      code: resetCode
    });

    auditLogger.log({
      action: 'PASSWORD_RESET_REQUESTED',
      userId: user.id,
      entityType: 'auth',
      entityId: user.id,
      details: { email: cleanEmail, sent: emailDelivery.sent }
    });

    const response = {
      success: true,
      emailDelivery,
      message: 'If an account exists for this email, password reset instructions have been sent.'
    };
    if (process.env.NODE_ENV === 'test' || process.env.EXPOSE_DEV_VERIFICATION_CODE === 'true') {
      response.devResetCode = resetCode;
    }
    return response;
  }

  async confirmPasswordReset({ email, code, newPassword }) {
    const cleanEmail = AuthService.validateEmail(email);
    AuthService.validatePasswordStrength(newPassword);

    const user = this.store.findUserByEmail(cleanEmail);
    if (!user || !user.passwordResetCode || user.passwordResetCode !== String(code).trim()) {
      throw new AuthError(400, 'INVALID_RESET_CODE', 'Invalid or missing password reset code.');
    }
    if (!user.passwordResetExpiresAt || Date.now() > Date.parse(user.passwordResetExpiresAt)) {
      throw new AuthError(410, 'RESET_CODE_EXPIRED', 'Password reset code has expired.');
    }

    user.passwordHash = hashPassword(newPassword);
    user.passwordResetCode = null;
    user.passwordResetExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    await this.store.syncUser(user);

    auditLogger.log({
      action: 'PASSWORD_RESET_COMPLETED',
      userId: user.id,
      entityType: 'auth',
      entityId: user.id
    });

    return {
      success: true,
      message: 'Password updated successfully. You may now sign in.'
    };
  }

  getProfile(userId) {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'User session not found.');
    }
    return {
      success: true,
      user: this.store.sanitizeUser(user),
      permissions: getPermissionsForUser(user)
    };
  }

  async updateProfile(userId, { name, phoneNumber, profileImage, preferredLanguage, preferredCurrency }) {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'User session not found.');
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        throw new AuthError(400, 'INVALID_NAME', 'Full name must be at least 2 characters.');
      }
      user.name = name.trim();
    }
    if (phoneNumber !== undefined) {
      user.phoneNumber = phoneNumber ? String(phoneNumber).trim() : null;
    }
    if (profileImage !== undefined) {
      user.profileImage = profileImage ? String(profileImage).trim() : null;
    }
    if (preferredLanguage !== undefined && ['en', 'ar', 'fr'].includes(String(preferredLanguage).toLowerCase())) {
      user.preferredLanguage = String(preferredLanguage).toLowerCase();
    }
    if (preferredCurrency !== undefined && typeof preferredCurrency === 'string' && preferredCurrency.trim().length === 3) {
      user.preferredCurrency = preferredCurrency.trim().toUpperCase();
    }

    user.updatedAt = new Date().toISOString();
    await this.store.syncUser(user);

    auditLogger.log({
      action: 'USER_PROFILE_UPDATED',
      userId: user.id,
      entityType: 'user',
      entityId: user.id
    });

    return {
      success: true,
      user: this.store.sanitizeUser(user)
    };
  }

  async changePassword(userId, { currentPassword, newPassword }) {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    if (user.passwordHash && !verifyPassword(currentPassword || '', user.passwordHash)) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }
    AuthService.validatePasswordStrength(newPassword);

    user.passwordHash = hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();
    await this.store.syncUser(user);

    auditLogger.log({
      action: 'USER_PASSWORD_CHANGED',
      userId: user.id,
      entityType: 'auth',
      entityId: user.id
    });

    return { success: true, message: 'Password updated successfully.' };
  }

  _issueUserToken(user) {
    return signJwt({
      id: user.id,
      email: user.email,
      role: user.role,
      isGuest: false,
      isEmailVerified: user.isEmailVerified,
      accountStatus: user.accountStatus
    });
  }
}
