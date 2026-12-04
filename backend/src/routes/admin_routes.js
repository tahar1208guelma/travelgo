/**
 * @file admin_routes.js
 * @description Protected HTTP route handlers for the TRAVEL GO Web Admin Portal.
 * Enforces RBAC (Admin / Super Admin + granular permissions) on every endpoint.
 */

import {
  AdminPermissions,
  ROLE_PERMISSIONS,
  UserRole,
  getPermissionsForUser,
  requireAdmin,
  requirePermission,
  requireSuperAdmin
} from '../middleware/auth.js';
import { auditLogger } from '../middleware/audit_logger.js';
import { ApiSchemas } from '../schemas/api_schemas.js';

import { AuthError } from '../services/auth_service.js';

function runAsync(res, sendJson, fn) {
  Promise.resolve()
    .then(fn)
    .catch(err => {
      if (err instanceof AuthError) {
        sendJson(res, err.statusCode, {
          error: err.code,
          message: err.message,
          ...err.extra
        });
        return;
      }
      sendJson(res, 500, {
        error: 'Internal Server Error',
        message: err.message
      });
    });
}

export function handleAdminRoutes({ req, res, pathname, query, store, adminService, sendJson }) {
  // 1. Admin Session Profile
  if (pathname === '/api/v1/admin/me' && req.method === 'GET') {
    requireAdmin(req, res, () => {
      const liveUser = store.users.get(req.user.id);
      const userObj = liveUser ? store.sanitizeUser(liveUser) : req.user;
      sendJson(res, 200, {
        success: true,
        user: userObj,
        permissions: getPermissionsForUser(userObj)
      });
    });
    return true;
  }

  // 2. Dashboard Overview
  if (pathname === '/api/v1/admin/overview' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_OVERVIEW)(req, res, () => {
      sendJson(res, 200, adminService.getOverview());
    });
    return true;
  }

  // 3. User Management
  if (pathname === '/api/v1/admin/users' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      sendJson(res, 200, adminService.listUsers(query));
    });
    return true;
  }

  if (pathname === '/api/v1/admin/users' && req.method === 'POST') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 201, await adminService.createUser(req.user, req.body));
      });
    });
    return true;
  }

  const userDetailMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)$/);
  if (userDetailMatch && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      sendJson(res, 200, adminService.getUserDetail(userDetailMatch[1]));
    });
    return true;
  }

  if (userDetailMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.updateUser(req.user, userDetailMatch[1], req.body));
      });
    });
    return true;
  }

  if (userDetailMatch && req.method === 'DELETE') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        const permanent = query.permanent === 'true' || req.body?.permanent === true;
        sendJson(res, 200, await adminService.deleteUser(req.user, userDetailMatch[1], { permanent }));
      });
    });
    return true;
  }

  const userStatusMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/status$/);
  if (userStatusMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        const { status, reason } = req.body;
        sendJson(res, 200, await adminService.updateUserStatus(req.user, userStatusMatch[1], status, reason));
      });
    });
    return true;
  }

  const userRoleMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/role$/);
  if (userRoleMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        const { role } = req.body;
        sendJson(res, 200, await adminService.updateUserRole(req.user, userRoleMatch[1], role));
      });
    });
    return true;
  }

  const userVerifyEmailMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/verify-email$/);
  if (userVerifyEmailMatch && req.method === 'POST') {
    requirePermission(AdminPermissions.VERIFY_ACCOUNTS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.verifyUserEmail(req.user, userVerifyEmailMatch[1]));
      });
    });
    return true;
  }

  const userResendVerificationMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/resend-verification$/);
  if (userResendVerificationMatch && req.method === 'POST') {
    requirePermission(AdminPermissions.VERIFY_ACCOUNTS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.resendUserVerification(req.user, userResendVerificationMatch[1]));
      });
    });
    return true;
  }

  const userResetPasswordMatch = pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/reset-password$/);
  if (userResetPasswordMatch && req.method === 'POST') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.triggerUserPasswordReset(req.user, userResetPasswordMatch[1]));
      });
    });
    return true;
  }

  // 4. Account Verification Queue
  if (pathname === '/api/v1/admin/verifications' && req.method === 'GET') {
    requirePermission(AdminPermissions.VERIFY_ACCOUNTS)(req, res, () => {
      sendJson(res, 200, adminService.listVerifications());
    });
    return true;
  }

  // 5. Customers & Hotel Owners
  if (pathname === '/api/v1/admin/customers' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_USERS)(req, res, () => {
      sendJson(res, 200, adminService.listUsers({ ...query, role: UserRole.USER }));
    });
    return true;
  }

  if (pathname === '/api/v1/admin/hotel-owners' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_HOTELS)(req, res, () => {
      sendJson(res, 200, adminService.listHotelOwners());
    });
    return true;
  }

  const ownerVerifyMatch = pathname.match(/^\/api\/v1\/admin\/hotel-owners\/([^/]+)\/verify$/);
  if (ownerVerifyMatch && (req.method === 'PATCH' || req.method === 'POST')) {
    requirePermission(AdminPermissions.MANAGE_HOTELS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.verifyHotelOwner(req.user, ownerVerifyMatch[1], req.body.status));
      });
    });
    return true;
  }

  // 6. Hotel Management
  if (pathname === '/api/v1/admin/hotels' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_HOTELS)(req, res, () => {
      sendJson(res, 200, adminService.listHotels());
    });
    return true;
  }

  const hotelStatusMatch = pathname.match(/^\/api\/v1\/admin\/hotels\/([^/]+)\/status$/);
  if (hotelStatusMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    requirePermission(AdminPermissions.MANAGE_HOTELS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.updateHotelStatus(req.user, hotelStatusMatch[1], req.body.status, req.body.notes));
      });
    });
    return true;
  }

  // 7. Flight Management
  if (pathname === '/api/v1/admin/flights' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_FLIGHTS)(req, res, () => {
      sendJson(res, 200, adminService.getFlightManagementData());
    });
    return true;
  }

  // 8. Booking Management
  if (pathname === '/api/v1/admin/bookings' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_BOOKINGS)(req, res, () => {
      sendJson(res, 200, adminService.listBookings(query));
    });
    return true;
  }

  const adminCancelMatch = pathname.match(/^\/api\/v1\/admin\/bookings\/([^/]+)\/cancel$/);
  if (adminCancelMatch && req.method === 'POST') {
    requirePermission(AdminPermissions.MANAGE_BOOKINGS)(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 200, await adminService.cancelBookingAsAdmin(req.user, adminCancelMatch[1], req.body.waiveFee));
      });
    });
    return true;
  }

  // 9. Payments & Commissions
  if (pathname === '/api/v1/admin/payments' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_FINANCIALS)(req, res, () => {
      sendJson(res, 200, adminService.getPaymentsAndCommissions());
    });
    return true;
  }

  if (pathname === '/api/v1/admin/commission-config') {
    if (req.method === 'GET') {
      sendJson(res, 200, { success: true, config: store.platformConfig });
      return true;
    }
    if (req.method === 'PUT') {
      requirePermission(AdminPermissions.MANAGE_COMMISSIONS)(req, res, () => {
        const validated = ApiSchemas.validateCommissionConfig(req.body);
        store.platformConfig = {
          ...store.platformConfig,
          ...validated,
          updatedAt: new Date().toISOString()
        };
        store.save();
        auditLogger.log({
          action: 'COMMISSION_CONFIG_UPDATED',
          userId: req.user.id,
          entityType: 'config',
          details: store.platformConfig
        });
        sendJson(res, 200, {
          success: true,
          message: 'Commission configuration updated successfully',
          config: store.platformConfig
        });
      });
      return true;
    }
  }

  // 10. API Providers Health & Settings
  if (pathname === '/api/v1/admin/providers' && req.method === 'GET') {
    requirePermission(AdminPermissions.MONITOR_PROVIDERS)(req, res, () => {
      sendJson(res, 200, adminService.getProvidersHealth());
    });
    return true;
  }

  const providerPatchMatch = pathname.match(/^\/api\/v1\/admin\/providers\/([^/]+)$/);
  if (providerPatchMatch && req.method === 'PATCH') {
    requirePermission(AdminPermissions.MANAGE_SETTINGS)(req, res, () => {
      sendJson(res, 200, adminService.updateProviderSettings(req.user, providerPatchMatch[1], req.body));
    });
    return true;
  }

  // 11. Reports & Analytics
  if (pathname === '/api/v1/admin/reports' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_REPORTS)(req, res, () => {
      sendJson(res, 200, adminService.getReports());
    });
    return true;
  }

  // 12. Application Settings
  if (pathname === '/api/v1/admin/settings') {
    if (req.method === 'GET') {
      requirePermission(AdminPermissions.VIEW_OVERVIEW)(req, res, () => {
        sendJson(res, 200, { success: true, settings: store.platformConfig });
      });
      return true;
    }
    if (req.method === 'PUT') {
      requirePermission(AdminPermissions.MANAGE_SETTINGS)(req, res, () => {
        const allowedKeys = ['maintenanceMode', 'allowPublicRegistration', 'requireEmailVerification'];
        for (const k of allowedKeys) {
          if (typeof req.body[k] === 'boolean') {
            store.platformConfig[k] = req.body[k];
          }
        }
        store.platformConfig.updatedAt = new Date().toISOString();
        store.save();
        auditLogger.log({
          action: 'APPLICATION_SETTINGS_UPDATED',
          userId: req.user.id,
          entityType: 'settings',
          details: store.platformConfig
        });
        sendJson(res, 200, { success: true, settings: store.platformConfig });
      });
      return true;
    }
  }

  // 13. Admin Roles & Permissions + Multi-Admin Management
  if (pathname === '/api/v1/admin/roles' && req.method === 'GET') {
    requireAdmin(req, res, () => {
      const admins = Array.from(store.users.values())
        .filter(u => u.role === UserRole.ADMIN || u.role === UserRole.SUPER_ADMIN)
        .map(u => store.sanitizeUser(u));
      sendJson(res, 200, {
        success: true,
        rolePermissions: ROLE_PERMISSIONS,
        administrators: admins
      });
    });
    return true;
  }

  if (pathname === '/api/v1/admin/admins' && req.method === 'POST') {
    requireSuperAdmin(req, res, () => {
      runAsync(res, sendJson, async () => {
        sendJson(res, 201, await adminService.createAdminAccount(req.user, req.body));
      });
    });
    return true;
  }

  // 14. Audit Logs
  if (pathname === '/api/v1/admin/audit-logs' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_AUDIT_LOGS)(req, res, () => {
      const logs = auditLogger.getLogs({ limit: parseInt(query.limit || '100', 10) });
      sendJson(res, 200, { success: true, count: logs.length, logs });
    });
    return true;
  }

  // 15. Extended Management Center Endpoints (Phased Architecture)
  if (pathname === '/api/v1/admin/support' && req.method === 'GET') {
    requirePermission(AdminPermissions.MANAGE_SUPPORT)(req, res, () => {
      sendJson(res, 200, { success: true, tickets: Array.from(store.supportTickets.values()) });
    });
    return true;
  }

  const supportPatchMatch = pathname.match(/^\/api\/v1\/admin\/support\/([^/]+)$/);
  if (supportPatchMatch && req.method === 'PATCH') {
    requirePermission(AdminPermissions.MANAGE_SUPPORT)(req, res, () => {
      runAsync(res, sendJson, async () => {
        const ticket = store.supportTickets.get(supportPatchMatch[1]);
        if (!ticket) {
          sendJson(res, 404, { error: 'NotFound', message: 'Support ticket not found.' });
          return;
        }
        if (req.body.status) ticket.status = req.body.status;
        if (req.body.resolutionNotes !== undefined) ticket.resolutionNotes = req.body.resolutionNotes;
        ticket.assignedAdminId = req.user.id;
        ticket.updatedAt = new Date().toISOString();
        await store.syncSupportTicket(ticket);
        auditLogger.log({
          action: 'SUPPORT_TICKET_UPDATED',
          userId: req.user.id,
          entityType: 'support_ticket',
          entityId: ticket.id,
          details: { status: ticket.status }
        });
        sendJson(res, 200, { success: true, ticket });
      });
    });
    return true;
  }

  if (pathname === '/api/v1/admin/remote-config') {
    if (req.method === 'GET') {
      requirePermission(AdminPermissions.VIEW_OVERVIEW)(req, res, () => {
        sendJson(res, 200, { success: true, configs: Array.from(store.remoteConfigs.values()) });
      });
      return true;
    }
    if (req.method === 'PUT') {
      requirePermission(AdminPermissions.MANAGE_REMOTE_CONFIG)(req, res, () => {
        const { key, value } = req.body;
        const existing = store.remoteConfigs.get(key);
        if (!existing) {
          sendJson(res, 404, { error: 'NotFound', message: `Remote config key '${key}' not found.` });
          return;
        }
        existing.previousValue = existing.value;
        existing.value = value;
        existing.version += 1;
        existing.updatedBy = req.user.email || req.user.id;
        existing.updatedAt = new Date().toISOString();
        store.save();
        auditLogger.log({
          action: 'REMOTE_CONFIG_UPDATED',
          userId: req.user.id,
          entityType: 'remote_config',
          entityId: key,
          details: { previousValue: existing.previousValue, newValue: value, version: existing.version }
        });
        sendJson(res, 200, { success: true, config: existing });
      });
      return true;
    }
  }

  if (pathname === '/api/v1/admin/remote-config/rollback' && req.method === 'POST') {
    requirePermission(AdminPermissions.MANAGE_REMOTE_CONFIG)(req, res, () => {
      const { key } = req.body;
      const existing = store.remoteConfigs.get(key);
      if (!existing) {
        sendJson(res, 404, { error: 'NotFound', message: `Remote config key '${key}' not found.` });
        return;
      }
      const current = existing.value;
      existing.value = existing.previousValue;
      existing.previousValue = current;
      existing.version += 1;
      existing.updatedBy = req.user.email || req.user.id;
      existing.updatedAt = new Date().toISOString();
      store.save();
      auditLogger.log({
        action: 'REMOTE_CONFIG_ROLLED_BACK',
        userId: req.user.id,
        entityType: 'remote_config',
        entityId: key,
        details: { restoredValue: existing.value, version: existing.version }
      });
      sendJson(res, 200, { success: true, config: existing });
    });
    return true;
  }

  if (pathname === '/api/v1/admin/coupons') {
    if (req.method === 'GET') {
      requirePermission(AdminPermissions.MANAGE_MARKETING)(req, res, () => {
        sendJson(res, 200, { success: true, coupons: Array.from(store.coupons.values()) });
      });
      return true;
    }
    if (req.method === 'POST') {
      requirePermission(AdminPermissions.MANAGE_MARKETING)(req, res, () => {
        const code = String(req.body.code || '').trim().toUpperCase();
        if (!code || code.length < 3) {
          sendJson(res, 400, { error: 'ValidationError', message: 'Coupon code must be at least 3 chars.' });
          return;
        }
        const coupon = {
          id: `cpn_${Date.now()}`,
          code,
          discountType: req.body.discountType || 'percentage',
          discountValue: Number(req.body.discountValue || 10),
          maxUses: Number(req.body.maxUses || 100),
          currentUses: 0,
          minSpendUSD: Number(req.body.minSpendUSD || 0),
          isActive: true,
          expiresAt: req.body.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
          createdAt: new Date().toISOString()
        };
        store.coupons.set(code, coupon);
        store.save();
        auditLogger.log({
          action: 'PROMO_COUPON_CREATED',
          userId: req.user.id,
          entityType: 'coupon',
          entityId: code,
          details: coupon
        });
        sendJson(res, 201, { success: true, coupon });
      });
      return true;
    }
  }

  if (pathname === '/api/v1/admin/announcements') {
    if (req.method === 'GET') {
      requirePermission(AdminPermissions.MANAGE_MARKETING)(req, res, () => {
        sendJson(res, 200, { success: true, announcements: store.announcements });
      });
      return true;
    }
    if (req.method === 'POST') {
      requirePermission(AdminPermissions.MANAGE_MARKETING)(req, res, () => {
        const ann = {
          id: `ann_${Date.now()}`,
          title: String(req.body.title || '').trim(),
          body: String(req.body.body || '').trim(),
          targetAudience: req.body.targetAudience || 'all',
          severity: req.body.severity || 'info',
          isPublished: Boolean(req.body.isPublished ?? true),
          publishedAt: new Date().toISOString(),
          createdAt: new Date().toISOString()
        };
        store.announcements.unshift(ann);
        store.save();
        auditLogger.log({
          action: 'ANNOUNCEMENT_PUBLISHED',
          userId: req.user.id,
          entityType: 'announcement',
          entityId: ann.id,
          details: { title: ann.title }
        });
        sendJson(res, 201, { success: true, announcement: ann });
      });
      return true;
    }
  }

  if (pathname === '/api/v1/admin/fraud-alerts' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_SECURITY)(req, res, () => {
      sendJson(res, 200, { success: true, alerts: store.fraudAlerts });
    });
    return true;
  }

  if (pathname === '/api/v1/admin/ai-insights' && req.method === 'GET') {
    requirePermission(AdminPermissions.VIEW_REPORTS)(req, res, () => {
      sendJson(res, 200, adminService.getAiBusinessInsights());
    });
    return true;
  }

  return false;
}
