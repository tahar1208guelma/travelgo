/**
 * @file auth.js
 * @description Authentication and Role-Based Access Control (RBAC) middleware for TravelGo Gateway.
 * Supports UserRole.user, UserRole.partner, UserRole.admin, UserRole.super_admin, and Guest mode.
 */

import crypto from 'node:crypto';
import { config } from '../config/environment.js';

export const UserRole = {
  USER: 'user',
  PARTNER: 'partner',
  ADMIN: 'admin',
  SUPER_ADMIN: 'super_admin'
};

export const AccountStatus = {
  UNVERIFIED: 'unverified',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  DEACTIVATED: 'deactivated'
};

export const AdminPermissions = {
  VIEW_OVERVIEW: 'view_overview',
  MANAGE_USERS: 'manage_users',
  VERIFY_ACCOUNTS: 'verify_accounts',
  MANAGE_HOTELS: 'manage_hotels',
  MANAGE_FLIGHTS: 'manage_flights',
  MANAGE_BOOKINGS: 'manage_bookings',
  VIEW_FINANCIALS: 'view_financials',
  MANAGE_COMMISSIONS: 'manage_commissions',
  MONITOR_PROVIDERS: 'monitor_providers',
  VIEW_REPORTS: 'view_reports',
  MANAGE_SETTINGS: 'manage_settings',
  VIEW_AUDIT_LOGS: 'view_audit_logs',
  MANAGE_ADMINS: 'manage_admins',
  MANAGE_SUPPORT: 'manage_support',
  MANAGE_REMOTE_CONFIG: 'manage_remote_config',
  MANAGE_MARKETING: 'manage_marketing',
  VIEW_SECURITY: 'view_security'
};

export const ROLE_PERMISSIONS = {
  [UserRole.USER]: [],
  [UserRole.PARTNER]: ['manage_own_hotels', 'view_own_bookings'],
  [UserRole.ADMIN]: [
    AdminPermissions.VIEW_OVERVIEW,
    AdminPermissions.MANAGE_USERS,
    AdminPermissions.VERIFY_ACCOUNTS,
    AdminPermissions.MANAGE_HOTELS,
    AdminPermissions.MANAGE_FLIGHTS,
    AdminPermissions.MANAGE_BOOKINGS,
    AdminPermissions.VIEW_FINANCIALS,
    AdminPermissions.MONITOR_PROVIDERS,
    AdminPermissions.VIEW_REPORTS,
    AdminPermissions.VIEW_AUDIT_LOGS,
    AdminPermissions.MANAGE_SUPPORT,
    AdminPermissions.MANAGE_MARKETING,
    AdminPermissions.VIEW_SECURITY
  ],
  [UserRole.SUPER_ADMIN]: Object.values(AdminPermissions)
};

let userStatusLookup = null;

/**
 * Registers a live user lookup callback so suspended/unverified accounts are rejected
 * immediately on every authenticated request even before token expiration.
 */
export function registerUserLookup(lookupFn) {
  userStatusLookup = lookupFn;
}

function base64UrlEncode(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str) {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

export function signJwt(payload, secret = config.jwt.secret, expiresInSeconds = 7 * 24 * 3600) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };

  const headerB64 = base64UrlEncode(JSON.stringify(header));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${headerB64}.${payloadB64}.${signature}`;
}

export function verifyJwt(token, secret = config.jwt.secret) {
  if (!token || typeof token !== 'string') {
    throw new Error('Token is missing or invalid');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const [headerB64, payloadB64, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    throw new Error('Invalid JWT signature');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64));
  const now = Math.floor(Date.now() / 1000);

  if (payload.exp && payload.exp < now) {
    throw new Error('JWT token has expired');
  }

  return payload;
}

export function getPermissionsForUser(user) {
  if (!user) return [];
  if (user.role === UserRole.SUPER_ADMIN) {
    return ROLE_PERMISSIONS[UserRole.SUPER_ADMIN];
  }
  const base = ROLE_PERMISSIONS[user.role] || [];
  if (Array.isArray(user.customPermissions) && user.customPermissions.length > 0) {
    return Array.from(new Set([...base, ...user.customPermissions]));
  }
  return base;
}

export function isAdminRole(role) {
  return role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN;
}

export function authenticateOptional(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    try {
      const decoded = verifyJwt(token);
      req.user = decoded;
    } catch {
      req.user = { isGuest: true, role: UserRole.USER };
    }
  } else {
    req.user = { isGuest: true, role: UserRole.USER };
  }
  next();
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Unauthorized', message: 'Bearer token required' }));
    return;
  }

  const token = authHeader.substring(7);
  try {
    const decoded = verifyJwt(token);
    if (decoded.isGuest) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Forbidden', message: 'Full account registration required for this action' }));
      return;
    }

    // Live user verification against shared store (if registered)
    if (userStatusLookup && decoded.id) {
      const liveUser = userStatusLookup(decoded.id);
      if (liveUser) {
        if (liveUser.accountStatus === AccountStatus.SUSPENDED) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'AccountSuspended', message: 'Your account has been suspended by an administrator.' }));
          return;
        }
        if (liveUser.accountStatus === AccountStatus.DEACTIVATED) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'AccountDeactivated', message: 'This account has been deactivated.' }));
          return;
        }
        if (!liveUser.isEmailVerified && liveUser.authProvider === 'email') {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'EmailNotVerified', message: 'Please verify your email address before accessing protected resources.' }));
          return;
        }
        decoded.role = liveUser.role;
        decoded.customPermissions = liveUser.customPermissions;
      }
    }

    req.user = decoded;
    next();
  } catch (err) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Unauthorized', message: err.message }));
  }
}

export function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (!isAdminRole(req.user?.role)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Forbidden', message: 'Administrator privileges required' }));
      return;
    }
    next();
  });
}

export function requireSuperAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user?.role !== UserRole.SUPER_ADMIN) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Forbidden', message: 'Super Admin privileges required' }));
      return;
    }
    next();
  });
}

export function requirePermission(permission) {
  return (req, res, next) => {
    requireAdmin(req, res, () => {
      const perms = getPermissionsForUser(req.user);
      if (!perms.includes(permission)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Forbidden', message: `Missing required permission: ${permission}` }));
        return;
      }
      next();
    });
  };
}

export function requirePartner(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user?.role !== UserRole.PARTNER && !isAdminRole(req.user?.role)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Forbidden', message: 'Partner or Administrator privileges required' }));
      return;
    }
    next();
  });
}
