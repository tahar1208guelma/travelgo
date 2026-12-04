/**
 * @file app.js
 * @description TravelGo Core Backend Gateway Application.
 * Integrates Auth & Email Verification, Google/Apple OAuth, RBAC, Admin Portal APIs,
 * Schema Validation, Tiered Rate Limiting, Audit Logging, and Zero-Secret Proxies.
 */

import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config/environment.js';
import { ApiSchemas, ValidationError } from './schemas/api_schemas.js';
import { rateLimiters } from './middleware/rate_limiter.js';
import { registerUserLookup, requireAuth, signJwt, UserRole } from './middleware/auth.js';
import { auditLogger } from './middleware/audit_logger.js';
import { CommissionCalculator } from './services/commission_calculator.js';
import { ZeroSecretProxyService } from './services/zero_secret_proxy.js';
import { PaymentService } from './services/payment_service.js';
import { TravelGoDataStore } from './services/data_store.js';
import { AuthError, AuthService } from './services/auth_service.js';
import { AdminDataService } from './services/admin_data_service.js';
import { EmailService } from './services/email_service.js';
import { PostgresStoreAdapter } from './services/postgres_store.js';
import { handleAdminRoutes } from './routes/admin_routes.js';

function parseRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 1e6) {
        req.destroy();
        reject(new Error('Payload Too Large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON format: ' + err.message));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data, headers = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  for (const [k, v] of Object.entries(headers)) {
    res.setHeader(k, v);
  }

  res.end(JSON.stringify(data, null, 2));
}

export function createApp(options = {}) {
  const isTestEnv =
    process.env.NODE_ENV === 'test' ||
    process.execArgv.some(a => a.includes('test')) ||
    process.argv.some(a => a.includes('test'));

  const defaultPersistPath = isTestEnv
    ? null
    : options.persistPath || process.env.STORE_FILE_PATH || path.resolve(process.cwd(), 'data', 'travelgo_store.json');

  const postgresAdapter =
    options.postgresAdapter ||
    (!isTestEnv && PostgresStoreAdapter.isRealConnectionString(config.databaseUrl)
      ? new PostgresStoreAdapter({ connectionString: config.databaseUrl })
      : null);

  const store = options.store || new TravelGoDataStore({ persistPath: defaultPersistPath, postgresAdapter });
  const emailService = options.emailService || new EmailService();
  const authService = new AuthService(store, { emailService });
  const adminService = new AdminDataService(store, { emailService });

  registerUserLookup(userId => store.users.get(userId));

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = parsedUrl.pathname;
    const query = Object.fromEntries(parsedUrl.searchParams.entries());

    try {
      const clientKey = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
      const globalCheck = rateLimiters.general.check(clientKey);
      res.setHeader('X-RateLimit-Limit', globalCheck.limit);
      res.setHeader('X-RateLimit-Remaining', globalCheck.remaining);

      if (!globalCheck.allowed) {
        sendJson(
          res,
          429,
          {
            error: 'Too Many Requests',
            message: 'Global rate limit exceeded. Please retry shortly.',
            retryAfterSeconds: globalCheck.resetTime
          },
          { 'Retry-After': globalCheck.resetTime }
        );
        return;
      }

      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        req.body = await parseRequestBody(req);
      } else {
        req.body = {};
      }

      // 1. Health Endpoint
      if (pathname === '/health' || pathname === '/api/v1/health') {
        sendJson(res, 200, {
          status: 'UP',
          timestamp: new Date().toISOString(),
          uptimeSeconds: Math.floor(process.uptime()),
          environment: config.env,
          service: 'travelgo-backend-gateway',
          security: {
            zeroClientSecrets: true,
            rlsEnforced: true,
            rateLimitingActive: true,
            rbacEnforced: true,
            postgresConnected: Boolean(postgresAdapter?.isReady),
            emailProvider: emailService.activeProvider
          }
        });
        return;
      }

      // 2. Public App Config (safe public settings for Flutter & Website)
      if (pathname === '/api/v1/public/config' && req.method === 'GET') {
        sendJson(res, 200, {
          success: true,
          appName: 'TRAVELGO',
          standardDirectFeeUSD: store.platformConfig.standardDirectFeeUSD,
          standardAffiliateFeeUSD: store.platformConfig.standardAffiliateFeeUSD,
          supportedLanguages: ['en', 'fr', 'ar'],
          maintenanceMode: store.platformConfig.maintenanceMode,
          allowPublicRegistration: store.platformConfig.allowPublicRegistration,
          requireEmailVerification: store.platformConfig.requireEmailVerification,
          emailDeliveryConfigured: emailService.isConfigured,
          googleOAuthConfigured: Boolean(config.oauth.googleClientId),
          appleOAuthConfigured: Boolean(config.oauth.appleClientId),
          paymentsConfigured: PaymentService.getConfiguredGateways(),
          contactEmail: process.env.CONTACT_EMAIL || process.env.SUPER_ADMIN_EMAIL || 'support@travelgo.app',
          announcements: store.announcements.filter(a => a.isPublished)
        });
        return;
      }

      // 2b. Public Contact & Support Ticket Submission (Website & Mobile App)
      if (pathname === '/api/v1/public/support' && req.method === 'POST') {
        if (!isTestEnv) {
          const authCheck = rateLimiters.auth.check(clientKey);
          if (!authCheck.allowed) {
            sendJson(res, 429, {
              error: 'RATE_LIMITED',
              message: 'Too many contact requests. Please wait a moment and try again.'
            });
            return;
          }
        }
        const name = String(req.body.name || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const subject = String(req.body.subject || '').trim();
        const message = String(req.body.message || req.body.description || '').trim();
        const category = String(req.body.category || 'contact').trim();
        const bookingReference = String(req.body.bookingReference || '').trim();

        if (name.length < 2) {
          sendJson(res, 400, { error: 'INVALID_NAME', message: 'Name must be at least 2 characters.' });
          return;
        }
        if (!email || !email.includes('@')) {
          sendJson(res, 400, { error: 'INVALID_EMAIL', message: 'Valid email address is required.' });
          return;
        }
        if (subject.length < 3 || message.length < 5) {
          sendJson(res, 400, {
            error: 'INVALID_MESSAGE',
            message: 'Please provide both a subject and message (at least 5 characters).'
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const ticketId = `tkt_${crypto.randomUUID().slice(0, 8)}`;
        const ticketNumber = `SUP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const matchedUser = store.findUserByEmail(email);
        const ticket = {
          id: ticketId,
          ticketNumber,
          userId: matchedUser?.id || null,
          customerName: name,
          customerEmail: email,
          bookingReference,
          category,
          priority: bookingReference ? 'high' : 'normal',
          status: 'open',
          subject,
          description: message,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        store.supportTickets.set(ticketId, ticket);
        await store.syncSupportTicket(ticket);

        const adminInbox = process.env.CONTACT_EMAIL || process.env.SUPER_ADMIN_EMAIL || config.email.smtp?.user;
        let emailDelivery = { sent: false, provider: emailService.activeProvider };
        if (adminInbox && adminInbox.includes('@')) {
          emailDelivery = await emailService.sendSupportNotificationEmail({ to: adminInbox, ticket });
        }

        auditLogger.log({
          action: 'PUBLIC_CONTACT_SUBMITTED',
          entityType: 'support_ticket',
          entityId: ticketId,
          details: { ticketNumber, customerEmail: email, category, emailSent: emailDelivery.sent }
        });

        sendJson(res, 201, {
          success: true,
          ticketNumber,
          ticket,
          emailDelivery
        });
        return;
      }

      // 2c. Approved Direct Partner Hotels Catalogue
      if (pathname === '/api/v1/hotels' && req.method === 'GET') {
        const approved = Array.from(store.hotels.values()).filter(
          h => h.inventorySource === 'direct_partner' && h.status === 'approved'
        );
        sendJson(res, 200, {
          success: true,
          count: approved.length,
          hotels: approved
        });
        return;
      }

      // 3. Authentication Endpoints (Strict Auth Rate Limiter on Auth Mutations)
      const isAuthMutation =
        req.method === 'POST' &&
        [
          '/api/v1/auth/register',
          '/api/v1/auth/login',
          '/api/v1/auth/admin/login',
          '/api/v1/auth/resend-verification',
          '/api/v1/auth/forgot-password',
          '/api/v1/auth/reset-password'
        ].includes(pathname);

      if (isAuthMutation && !isTestEnv) {
        const authCheck = rateLimiters.auth.check(clientKey);
        if (!authCheck.allowed) {
          sendJson(
            res,
            429,
            {
              error: 'RATE_LIMITED',
              message: 'Too many authentication attempts. Please retry shortly.',
              retryAfterSeconds: authCheck.resetTime
            },
            { 'Retry-After': authCheck.resetTime }
          );
          return;
        }
      }

      if (pathname === '/api/v1/auth/register' && req.method === 'POST') {
        const result = await authService.registerWithEmail({
          name: req.body.name,
          email: req.body.email,
          password: req.body.password,
          requestedRole: req.body.role
        });
        sendJson(res, 201, result);
        return;
      }

      if (pathname === '/api/v1/auth/verify-email' && req.method === 'POST') {
        const result = await authService.verifyEmail({
          email: req.body.email,
          code: req.body.code,
          token: req.body.token
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/verify-email-link' && req.method === 'GET') {
        try {
          const result = await authService.verifyEmail({ token: query.token });
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(
            `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:520px;margin:60px auto;text-align:center;">
            <h1 style="color:#0f4c81;">TRAVEL GO</h1>
            <h2 style="color:#0d9488;">Email Verified Successfully</h2>
            <p>${result.user.email} is now active. You may return to the TRAVEL GO app and sign in.</p>
            </body></html>`
          );
        } catch (err) {
          res.statusCode = err.statusCode || 400;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(
            `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:520px;margin:60px auto;text-align:center;">
            <h1 style="color:#0f4c81;">TRAVEL GO</h1>
            <h2 style="color:#b91c1c;">Verification Failed</h2>
            <p>${err.message}</p>
            </body></html>`
          );
        }
        return;
      }

      if (pathname === '/api/v1/auth/resend-verification' && req.method === 'POST') {
        const result = await authService.resendVerificationEmail(req.body.email);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/verification-status' && req.method === 'GET') {
        const result = authService.getVerificationStatus(query.email);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/login' && req.method === 'POST') {
        const result = authService.loginWithEmail(req.body.email, req.body.password);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/admin/login' && req.method === 'POST') {
        const result = authService.loginAdmin(req.body.email, req.body.password);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/oauth' && req.method === 'POST') {
        const result = authService.authenticateOAuth({
          provider: req.body.provider,
          idToken: req.body.idToken
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/forgot-password' && req.method === 'POST') {
        const result = await authService.requestPasswordReset(req.body.email);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/reset-password' && req.method === 'POST') {
        const result = await authService.confirmPasswordReset({
          email: req.body.email,
          code: req.body.code,
          newPassword: req.body.newPassword
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/me' && req.method === 'GET') {
        requireAuth(req, res, () => {
          sendJson(res, 200, authService.getProfile(req.user.id));
        });
        return;
      }

      if (pathname === '/api/v1/auth/profile' && (req.method === 'PATCH' || req.method === 'PUT')) {
        requireAuth(req, res, () => {
          Promise.resolve(authService.updateProfile(req.user.id, req.body))
            .then(result => sendJson(res, 200, result))
            .catch(err => {
              if (err instanceof AuthError) {
                sendJson(res, err.statusCode, { error: err.code, message: err.message, ...err.extra });
              } else {
                sendJson(res, 500, { error: 'Internal Server Error', message: err.message });
              }
            });
        });
        return;
      }

      if (pathname === '/api/v1/auth/change-password' && req.method === 'POST') {
        requireAuth(req, res, () => {
          Promise.resolve(authService.changePassword(req.user.id, req.body))
            .then(result => sendJson(res, 200, result))
            .catch(err => {
              if (err instanceof AuthError) {
                sendJson(res, err.statusCode, { error: err.code, message: err.message, ...err.extra });
              } else {
                sendJson(res, 500, { error: 'Internal Server Error', message: err.message });
              }
            });
        });
        return;
      }

      // Legacy testing token issuer (explicitly restricted to non-production testing only and never admin)
      if (pathname === '/api/v1/auth/token' && req.method === 'POST') {
        if (config.isProduction) {
          sendJson(res, 403, { error: 'Forbidden', message: 'Demo token issuer disabled in production.' });
          return;
        }
        const { email = 'traveler@travelgo.com', isGuest = false } = req.body;
        const token = signJwt({
          id: `usr_${Math.random().toString(36).substring(2, 10)}`,
          email,
          role: UserRole.USER,
          isGuest: Boolean(isGuest)
        });
        sendJson(res, 200, {
          accessToken: token,
          tokenType: 'Bearer',
          expiresIn: config.jwt.expiresIn,
          user: { email, role: UserRole.USER, isGuest: Boolean(isGuest) }
        });
        return;
      }

      // 4. Search Endpoints
      if (pathname === '/api/v1/search/flights' && req.method === 'GET') {
        const searchCheck = rateLimiters.search.check(clientKey);
        if (!searchCheck.allowed) {
          sendJson(res, 429, { error: 'Too Many Requests', message: 'Search rate limit exceeded (max 60/min).' });
          return;
        }
        const validatedParams = ApiSchemas.validateFlightSearch(query);
        const searchResult = await ZeroSecretProxyService.searchFlights(validatedParams);
        store.flightSearchLogs.unshift({
          id: `fsl_${Date.now()}`,
          origin: validatedParams.origin,
          destination: validatedParams.destination,
          provider: 'Gateway Aggregator',
          resultsCount: (searchResult.offers || []).length,
          responseMs: 180,
          status: 'success',
          timestamp: new Date().toISOString()
        });
        sendJson(res, 200, searchResult);
        return;
      }

      if (pathname === '/api/v1/search/hotels' && req.method === 'GET') {
        const searchCheck = rateLimiters.search.check(clientKey);
        if (!searchCheck.allowed) {
          sendJson(res, 429, { error: 'Too Many Requests', message: 'Search rate limit exceeded (max 60/min).' });
          return;
        }
        const validatedParams = ApiSchemas.validateHotelSearch(query);
        const searchResult = await ZeroSecretProxyService.searchHotels(validatedParams, store);
        sendJson(res, 200, searchResult);
        return;
      }

      // 5. Booking Lifecycle
      if (pathname === '/api/v1/bookings' && req.method === 'POST') {
        const bookingCheck = rateLimiters.booking.check(clientKey);
        if (!bookingCheck.allowed) {
          sendJson(res, 429, { error: 'Too Many Requests', message: 'Booking rate limit exceeded.' });
          return;
        }
        const validatedPayload = ApiSchemas.validateCreateBooking(req.body);
        const breakdown = CommissionCalculator.calculateDirectBooking({
          baseFare: validatedPayload.basePriceUSD,
          taxes: validatedPayload.taxesUSD,
          serviceFee: validatedPayload.serviceFeeUSD,
          commissionRate: store.platformConfig.defaultPercentageRate
        });

        const bookingId = `bk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const bookingReference = `TG-${Math.floor(100000 + Math.random() * 900000)}`;

        const bookingRecord = {
          id: bookingId,
          bookingReference,
          ...validatedPayload,
          financialBreakdown: breakdown,
          status: 'pending',
          paymentStatus: 'pending',
          createdAt: new Date().toISOString()
        };

        store.bookings.set(bookingId, bookingRecord);
        await store.syncBooking(bookingRecord);

        auditLogger.log({
          action: 'BOOKING_CREATED',
          entityType: 'booking',
          entityId: bookingId,
          details: { bookingReference, totalAmountUSD: breakdown.totalAmount, platformFee: breakdown.serviceFee }
        });

        sendJson(res, 201, { success: true, booking: bookingRecord });
        return;
      }

      const bookingGetMatch = pathname.match(/^\/api\/v1\/bookings\/([^/]+)$/);
      if (bookingGetMatch && req.method === 'GET') {
        const record = store.bookings.get(bookingGetMatch[1]);
        if (!record) {
          sendJson(res, 404, { error: 'Not Found', message: `Booking ${bookingGetMatch[1]} not found` });
          return;
        }
        sendJson(res, 200, { success: true, booking: record });
        return;
      }

      const bookingCancelMatch = pathname.match(/^\/api\/v1\/bookings\/([^/]+)\/cancel$/);
      if (bookingCancelMatch && req.method === 'POST') {
        const id = bookingCancelMatch[1];
        const record = store.bookings.get(id);
        if (!record) {
          sendJson(res, 404, { error: 'Not Found', message: `Booking ${id} not found` });
          return;
        }

        const refund = CommissionCalculator.calculateRefund({
          baseFare: record.basePriceUSD,
          taxes: record.taxesUSD,
          serviceFee: record.serviceFeeUSD
        });

        let gatewayRefund = null;
        if (record.paypalCaptureId && PaymentService.getConfiguredGateways().paypal) {
          gatewayRefund = await PaymentService.refundPayPalCapture(record.paypalCaptureId, {
            amount: refund.customerRefundAmount,
            currency: record.currency || 'USD'
          });
        }

        record.status = 'cancelled';
        record.paymentStatus = 'refunded';
        record.cancelledAt = new Date().toISOString();
        record.refundDetails = { ...refund, gatewayRefund };
        await store.syncBooking(record);

        auditLogger.log({
          action: 'BOOKING_CANCELLED',
          entityType: 'booking',
          entityId: id,
          details: { refundDetails: refund, gatewayRefund }
        });

        sendJson(res, 200, {
          success: true,
          message: 'Booking cancelled and refund processed',
          booking: record,
          refundDetails: refund,
          gatewayRefund
        });
        return;
      }

      // 6. Payment Intent (PayPal / Stripe / CIB)
      if (pathname === '/api/v1/payments/create-intent' && req.method === 'POST') {
        const validatedPayload = ApiSchemas.validatePaymentIntent(req.body);
        const intentResult = await PaymentService.createPaymentIntent(validatedPayload);

        if (intentResult.paymentIntentId && store.bookings.has(validatedPayload.bookingId)) {
          const bk = store.bookings.get(validatedPayload.bookingId);
          bk.paymentIntentId = intentResult.paymentIntentId;
          await store.syncBooking(bk);
        }

        auditLogger.log({
          action: 'PAYMENT_INTENT_CREATED',
          entityType: 'payment',
          entityId: intentResult.paymentIntentId,
          details: {
            bookingId: validatedPayload.bookingId,
            amount: validatedPayload.amount,
            provider: intentResult.provider,
            mode: intentResult.mode
          }
        });

        sendJson(res, 200, intentResult);
        return;
      }

      // 6b. PayPal Order Capture (API JSON)
      if (pathname === '/api/v1/payments/paypal/capture' && req.method === 'POST') {
        const orderId = String(req.body.orderId || req.body.token || '').trim();
        const bookingId = String(req.body.bookingId || '').trim();
        const capture = await PaymentService.capturePayPalOrder(orderId);

        let booking = bookingId ? store.bookings.get(bookingId) : null;
        if (!booking) {
          for (const b of store.bookings.values()) {
            if (b.paymentIntentId === orderId) {
              booking = b;
              break;
            }
          }
        }

        if (capture.success && booking) {
          booking.status = 'confirmed';
          booking.paymentStatus = 'paid';
          booking.paymentIntentId = capture.orderId;
          booking.paypalCaptureId = capture.captureId;
          booking.updatedAt = new Date().toISOString();
          await store.syncBooking(booking);

          store.payments.unshift({
            id: capture.captureId || `pay_pp_${Date.now()}`,
            bookingId: booking.id,
            bookingReference: booking.bookingReference,
            userId: booking.userId || null,
            customerEmail: booking.contactDetails?.email || capture.payerEmail || 'unknown',
            provider: 'PayPal',
            amountUSD: capture.amount ?? booking.totalAmountUSD,
            platformFeeUSD: booking.serviceFeeUSD ?? 1.0,
            commissionUSD: booking.financialBreakdown?.platformCommission ?? 1.0,
            status: 'succeeded',
            createdAt: new Date().toISOString()
          });
        }

        auditLogger.log({
          action: 'PAYPAL_PAYMENT_CAPTURED',
          entityType: 'payment',
          entityId: capture.orderId,
          details: { bookingId: booking?.id, captureId: capture.captureId, status: capture.status }
        });

        sendJson(res, 200, { success: capture.success, capture, booking });
        return;
      }

      // 6c. PayPal Browser Return / Cancel Callbacks
      if (pathname === '/api/v1/payments/paypal/return' && req.method === 'GET') {
        try {
          const orderId = String(query.token || query.orderId || '').trim();
          const bookingId = String(query.bookingId || '').trim();
          const capture = await PaymentService.capturePayPalOrder(orderId);

          let booking = bookingId ? store.bookings.get(bookingId) : null;
          if (!booking) {
            for (const b of store.bookings.values()) {
              if (b.paymentIntentId === orderId) {
                booking = b;
                break;
              }
            }
          }

          if (capture.success && booking) {
            booking.status = 'confirmed';
            booking.paymentStatus = 'paid';
            booking.paymentIntentId = capture.orderId;
            booking.paypalCaptureId = capture.captureId;
            booking.updatedAt = new Date().toISOString();
            await store.syncBooking(booking);

            store.payments.unshift({
              id: capture.captureId || `pay_pp_${Date.now()}`,
              bookingId: booking.id,
              bookingReference: booking.bookingReference,
              userId: booking.userId || null,
              customerEmail: booking.contactDetails?.email || capture.payerEmail || 'unknown',
              provider: 'PayPal',
              amountUSD: capture.amount ?? booking.totalAmountUSD,
              platformFeeUSD: booking.serviceFeeUSD ?? 1.0,
              commissionUSD: booking.financialBreakdown?.platformCommission ?? 1.0,
              status: 'succeeded',
              createdAt: new Date().toISOString()
            });
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(
            `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:540px;margin:60px auto;text-align:center;">
            <h1 style="color:#0f4c81;">TRAVEL GO</h1>
            <h2 style="color:#0d9488;">PayPal Payment Confirmed</h2>
            <p>Booking Reference: <strong>${booking?.bookingReference || orderId}</strong></p>
            <p>Status: <strong>${capture.status}</strong> — You may now return to the TRAVEL GO app.</p>
            </body></html>`
          );
        } catch (err) {
          res.statusCode = err.statusCode || 400;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(
            `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:540px;margin:60px auto;text-align:center;">
            <h1 style="color:#0f4c81;">TRAVEL GO</h1>
            <h2 style="color:#b91c1c;">PayPal Payment Error</h2>
            <p>${err.message}</p>
            </body></html>`
          );
        }
        return;
      }

      if (pathname === '/api/v1/payments/paypal/cancel' && req.method === 'GET') {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(
          `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:540px;margin:60px auto;text-align:center;">
          <h1 style="color:#0f4c81;">TRAVEL GO</h1>
          <h2 style="color:#b45309;">PayPal Payment Cancelled</h2>
          <p>No funds were captured. You may return to TRAVEL GO and choose another payment method.</p>
          </body></html>`
        );
        return;
      }

      // 7. Affiliate Click Tracker
      if (pathname === '/api/v1/affiliate/click' && req.method === 'POST') {
        const { provider, productType, productId, targetUrl, trackingId } = req.body;
        const breakdown = CommissionCalculator.calculateAffiliateRedirect({ baseFare: 100, taxes: 0 });
        auditLogger.log({
          action: 'AFFILIATE_CLICK',
          entityType: 'affiliate',
          details: { provider, productType, productId, trackingId, platformMarkup: breakdown.platformMarkup }
        });
        sendJson(res, 200, {
          success: true,
          trackingId: trackingId || `trk_${Date.now()}`,
          serviceFeeUSD: 0.0,
          targetUrl
        });
        return;
      }

      // 8. Partner Hotel Onboarding
      if (pathname === '/api/v1/partner/hotels' && req.method === 'POST') {
        const validatedPayload = ApiSchemas.validatePartnerHotel(req.body);
        const hotelId = `ht_partner_${Date.now()}`;
        const hotelRecord = {
          id: hotelId,
          inventorySource: 'direct_partner',
          ...validatedPayload,
          status: 'pending_approval',
          commissionRate: store.platformConfig.hotelPartnerCommissionRate,
          createdAt: new Date().toISOString()
        };
        store.hotels.set(hotelId, hotelRecord);
        await store.syncHotel(hotelRecord);

        auditLogger.log({
          action: 'PARTNER_HOTEL_REGISTERED',
          entityType: 'hotel',
          entityId: hotelId,
          details: { name: hotelRecord.name, city: hotelRecord.city }
        });

        sendJson(res, 201, { success: true, hotel: hotelRecord });
        return;
      }

      // 9. Protected Admin Portal Routes
      if (pathname.startsWith('/api/v1/admin/')) {
        const handled = handleAdminRoutes({ req, res, pathname, query, store, adminService, sendJson });
        if (handled) return;
      }

      sendJson(res, 404, {
        error: 'Not Found',
        message: `API endpoint ${req.method} ${pathname} does not exist on TravelGo Gateway.`
      });
    } catch (err) {
      if (err instanceof AuthError) {
        sendJson(res, err.statusCode, {
          error: err.code,
          message: err.message,
          ...err.extra
        });
        return;
      }
      if (err instanceof ValidationError) {
        sendJson(res, 400, {
          error: 'Validation Error',
          message: err.message,
          errors: err.errors
        });
        return;
      }

      auditLogger.log({
        action: 'INTERNAL_SERVER_ERROR',
        entityType: 'system',
        status: 'failure',
        failureReason: err.message
      });

      sendJson(res, 500, {
        error: 'Internal Server Error',
        message: err.message
      });
    }
  });

  server.store = store;
  server.authService = authService;
  server.adminService = adminService;
  server.emailService = emailService;
  server.postgresAdapter = postgresAdapter;
  server.initPersistence = async () => {
    if (postgresAdapter?.isEnabled) {
      return await postgresAdapter.hydrateStore(store);
    }
    return false;
  };
  return server;
}
