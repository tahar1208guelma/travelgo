/**
 * @file account_management_and_email.test.js
 * @description Integration tests for Email Delivery (Resend/SMTP), Verification Links,
 *   User Profile Sync, Admin Account CRUD, and PostgreSQL Persistence Adapter.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { TravelGoDataStore, hashPassword } from '../src/services/data_store.js';
import { EmailService } from '../src/services/email_service.js';
import { PostgresStoreAdapter } from '../src/services/postgres_store.js';
import { runMigrations, splitMigrationSql } from '../src/scripts/run_migrations.js';
import { AccountStatus, UserRole } from '../src/middleware/auth.js';
import { config } from '../src/config/environment.js';
import { PaymentService } from '../src/services/payment_service.js';
import { ZeroSecretProxyService } from '../src/services/zero_secret_proxy.js';

test('Email Delivery, Verification Links, Profile Sync & Admin User Management', async t => {
  process.env.NODE_ENV = 'test';
  const sentResendPayloads = [];
  const emailService = new EmailService({
    resendApiKey: 're_test_mock_key',
    from: 'TRAVELGO <no-reply@travelgo.app>',
    fetchImpl: async (url, init) => {
      sentResendPayloads.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'email_resend_123' })
      };
    }
  });

  const store = new TravelGoDataStore({ persistPath: null });
  store.users.set('adm_mgr_1', {
    id: 'adm_mgr_1',
    name: 'Manager Admin',
    email: 'mgr.admin@travelgo.test',
    passwordHash: hashPassword('AdminPass123!'),
    role: UserRole.ADMIN,
    accountStatus: AccountStatus.ACTIVE,
    isEmailVerified: true,
    authProvider: 'email',
    linkedProviders: ['email'],
    isGuest: false,
    customPermissions: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  const server = createApp({ store, emailService });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());

  let userToken = '';
  let createdUserId = '';

  await t.test('Registration sends verification email via Resend and verification link activates account', async () => {
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Yasmine Khelifi',
        email: 'yasmine@example.com',
        password: 'TravelPass123',
        role: 'partner'
      })
    });
    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.emailDelivery.sent, true);
    assert.equal(regBody.emailDelivery.provider, 'resend');
    assert.equal(sentResendPayloads.length, 1);
    assert.equal(sentResendPayloads[0].body.to[0], 'yasmine@example.com');
    assert.ok(regBody.devVerificationToken);

    // Clicking the email verification link activates the account
    const linkRes = await fetch(
      `${baseUrl}/api/v1/auth/verify-email-link?token=${encodeURIComponent(regBody.devVerificationToken)}`
    );
    assert.equal(linkRes.status, 200);
    const html = await linkRes.text();
    assert.ok(html.includes('Email Verified Successfully'));

    // Now login works
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'yasmine@example.com', password: 'TravelPass123' })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    userToken = loginBody.accessToken;
    assert.equal(loginBody.user.role, 'partner');
  });

  await t.test('Authenticated user can read and update their profile via /auth/me and /auth/profile', async () => {
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${userToken}` }
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.email, 'yasmine@example.com');

    const patchRes = await fetch(`${baseUrl}/api/v1/auth/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`
      },
      body: JSON.stringify({
        name: 'Yasmine Updated',
        phoneNumber: '+213555000111',
        preferredLanguage: 'ar',
        preferredCurrency: 'EUR'
      })
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.user.name, 'Yasmine Updated');
    assert.equal(patchBody.user.preferredLanguage, 'ar');
    assert.equal(patchBody.user.preferredCurrency, 'EUR');
  });

  await t.test('Admin can create, edit, verify email, trigger reset, deactivate and delete users', async () => {
    const admLogin = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mgr.admin@travelgo.test', password: 'AdminPass123!' })
    });
    assert.equal(admLogin.status, 200);
    const { accessToken: adminToken } = await admLogin.json();

    // 1. Admin creates an unverified customer
    const createRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        name: 'Karim AdminCreated',
        email: 'karim.created@example.com',
        password: 'Password123',
        role: 'user',
        markVerified: false
      })
    });
    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    createdUserId = createBody.user.id;
    assert.equal(createBody.user.isEmailVerified, false);

    // 2. Admin manually verifies email
    const verifyRes = await fetch(`${baseUrl}/api/v1/admin/users/${createdUserId}/verify-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(verifyRes.status, 200);
    const verifyBody = await verifyRes.json();
    assert.equal(verifyBody.user.isEmailVerified, true);
    assert.equal(verifyBody.user.accountStatus, 'active');

    // 3. Admin edits user details
    const editRes = await fetch(`${baseUrl}/api/v1/admin/users/${createdUserId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        name: 'Karim Edited',
        phoneNumber: '+213777112233'
      })
    });
    assert.equal(editRes.status, 200);
    const editBody = await editRes.json();
    assert.equal(editBody.user.name, 'Karim Edited');
    assert.equal(editBody.user.phoneNumber, '+213777112233');

    // 4. Admin triggers password reset email
    const resetRes = await fetch(`${baseUrl}/api/v1/admin/users/${createdUserId}/reset-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(resetRes.status, 200);
    const resetBody = await resetRes.json();
    assert.equal(resetBody.emailDelivery.sent, true);

    // 5. Admin soft-deactivates then permanently deletes user
    const deactRes = await fetch(`${baseUrl}/api/v1/admin/users/${createdUserId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(deactRes.status, 200);
    const deactBody = await deactRes.json();
    assert.equal(deactBody.user.accountStatus, 'deactivated');

    const delRes = await fetch(`${baseUrl}/api/v1/admin/users/${createdUserId}?permanent=true`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.deleted, true);
  });

  await t.test('PostgresStoreAdapter executes schema, hydration, upsert and delete against Pool', async () => {
    const executedQueries = [];
    const mockPool = {
      query: async (sql, params) => {
        executedQueries.push({ sql: sql.trim(), params });
        if (sql.includes('FROM public.profiles p')) {
          return {
            rows: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                name: 'PG Hydrated User',
                email: 'pg.user@example.com',
                role: 'user',
                account_status: 'active',
                is_email_verified: true,
                auth_provider: 'email',
                linked_providers: ['email'],
                preferred_language: 'fr',
                preferred_currency: 'EUR',
                is_guest: false,
                custom_permissions: []
              }
            ]
          };
        }
        return { rows: [] };
      },
      end: async () => {}
    };

    const adapter = new PostgresStoreAdapter({ pool: mockPool });
    const pgStore = new TravelGoDataStore({ persistPath: null, postgresAdapter: adapter });
    const ok = await adapter.hydrateStore(pgStore);
    assert.equal(ok, true);
    assert.ok(pgStore.findUserByEmail('pg.user@example.com'));

    await pgStore.deleteUserRecord('11111111-1111-4111-8111-111111111111');
    assert.equal(pgStore.findUserByEmail('pg.user@example.com'), null);
    assert.ok(executedQueries.some(q => q.sql.startsWith('DELETE FROM public.profiles')));
  });

  await t.test('runMigrations runs all SQL migration files sequentially and splits enum ADD VALUE', async () => {
    const queries = [];
    const mockPool = {
      query: async sql => {
        queries.push(sql);
        return { rows: [] };
      }
    };
    const silentLogger = { log: () => {} };
    const result = await runMigrations({ pool: mockPool, logger: silentLogger });
    assert.equal(result.appliedCount, 10);
    // File 7 (20261130000001) has ADD VALUE 'super_admin', so splitMigrationSql splits it into 2 batches => 11 total queries
    assert.equal(queries.length, 11);
    assert.equal(splitMigrationSql('SELECT 1;').length, 1);
  });

  await t.test('Public Contact submission saves ticket, emails admin, and exposes approved hotels', async () => {
    process.env.SUPER_ADMIN_EMAIL = 'owner@travelgo.test';
    const beforeCount = sentResendPayloads.length;

    const contactRes = await fetch(`${baseUrl}/api/v1/public/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Amina Visitor',
        email: 'amina.visitor@example.com',
        subject: 'Question about Algiers hotel',
        message: 'Can I book 2 nights for July without card?'
      })
    });
    assert.equal(contactRes.status, 201);
    const contactBody = await contactRes.json();
    assert.equal(contactBody.success, true);
    assert.ok(contactBody.ticket.id);
    assert.equal(sentResendPayloads.length, beforeCount + 1);

    const adminLoginRes = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'mgr.admin@travelgo.test', password: 'AdminPass123!' })
    });
    const { accessToken: adminToken } = await adminLoginRes.json();

    const listRes = await fetch(`${baseUrl}/api/v1/admin/support`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.ok(listBody.tickets.some(tk => tk.id === contactBody.ticket.id));

    const patchRes = await fetch(`${baseUrl}/api/v1/admin/support/${contactBody.ticket.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status: 'resolved', resolutionNotes: 'Replied by email.' })
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.ticket.status, 'resolved');

    const hotelsRes = await fetch(`${baseUrl}/api/v1/hotels`);
    assert.equal(hotelsRes.status, 200);
    const hotelsBody = await hotelsRes.json();
    assert.ok(hotelsBody.hotels.every(h => h.status === 'approved'));
  });

  await t.test('Production mode avoids fake seed users, fake flights, and fake payments', async () => {
    const prevProd = config.isProduction;
    const prevEnv = process.env.NODE_ENV;
    const prevStripe = config.providers.stripe.secretKey;
    try {
      config.isProduction = true;
      process.env.NODE_ENV = 'production';
      config.providers.stripe.secretKey = '';

      const prodStore = new TravelGoDataStore({ persistPath: null });
      assert.equal(prodStore.findUserByEmail('traveler@travelgo.com'), null);
      assert.equal(prodStore.hotels.size, 0);

      const flightRes = await ZeroSecretProxyService.searchFlights({
        origin: 'ALG',
        destination: 'CDG',
        departureDate: '2027-06-15',
        adults: 1,
        cabinClass: 'economy'
      });
      assert.equal(flightRes.offers.length, 0);
      assert.equal(flightRes.providerStatus, 'not_configured');

      await assert.rejects(
        () => PaymentService.createPaymentIntent({ bookingId: 'bk_1', amount: 120, currency: 'USD' }),
        err => err.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED' && err.statusCode === 503
      );

      config.providers.stripe.secretKey = 'sk_test_unit_test_stripe_key_12345';
      const stripeRes = await PaymentService.createPaymentIntent(
        { bookingId: 'bk_1', amount: 120, currency: 'USD', paymentMethod: 'card' },
        {
          fetchImpl: async () => ({
            ok: true,
            status: 200,
            json: async () => ({ id: 'pi_stripe_real_1', client_secret: 'cs_real_1' })
          })
        }
      );
      assert.equal(stripeRes.provider, 'stripe');
      assert.equal(stripeRes.paymentIntentId, 'pi_stripe_real_1');
    } finally {
      config.isProduction = prevProd;
      process.env.NODE_ENV = prevEnv;
      config.providers.stripe.secretKey = prevStripe;
    }
  });

  await t.test('PayPal Orders v2 creates order, captures via API/return URL, and refunds on cancel', async () => {
    const prevClientId = process.env.PAYPAL_CLIENT_ID;
    const prevSecret = process.env.PAYPAL_CLIENT_SECRET;
    const prevMode = process.env.PAYPAL_MODE;
    const origFetch = globalThis.fetch;

    try {
      process.env.PAYPAL_CLIENT_ID = 'paypal_client_test_id_12345';
      process.env.PAYPAL_CLIENT_SECRET = 'paypal_secret_test_key_12345';
      process.env.PAYPAL_MODE = 'sandbox';

      const paypalCalls = [];
      const mockPayPalFetch = async (url, init = {}) => {
        const strUrl = String(url);
        if (strUrl.startsWith(baseUrl)) {
          return origFetch(url, init);
        }
        paypalCalls.push(strUrl);
        if (strUrl.endsWith('/v1/oauth2/token')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ access_token: 'pp_tok_123' })
          };
        }
        if (strUrl.endsWith('/v2/checkout/orders')) {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              id: 'ORDER_PP_999',
              status: 'CREATED',
              links: [{ rel: 'approve', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER_PP_999' }]
            })
          };
        }
        if (strUrl.includes('/v2/checkout/orders/ORDER_PP_999/capture')) {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              id: 'ORDER_PP_999',
              status: 'COMPLETED',
              payer: { email_address: 'buyer@example.com' },
              purchase_units: [
                {
                  payments: {
                    captures: [{ id: 'CAP_PP_777', status: 'COMPLETED', amount: { value: '166.00', currency_code: 'USD' } }]
                  }
                }
              ]
            })
          };
        }
        if (strUrl.includes('/v2/payments/captures/CAP_PP_777/refund')) {
          return {
            ok: true,
            status: 201,
            json: async () => ({ id: 'REF_PP_555', status: 'COMPLETED' })
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      };

      globalThis.fetch = mockPayPalFetch;

      // 1. Create booking on gateway
      const bkRes = await origFetch(`${baseUrl}/api/v1/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingType: 'hotel',
          provider: 'Partner Direct',
          itemId: 'ht_1',
          itemName: 'Oran Sea Hotel',
          startDate: '2027-07-01T14:00:00Z',
          contactDetails: { name: 'Taher Client', email: 'buyer@example.com', phone: '+213555000111' },
          basePriceUSD: 150,
          taxesUSD: 15,
          serviceFeeUSD: 1,
          totalAmountUSD: 166
        })
      });
      const bkBody = await bkRes.json();
      assert.equal(bkRes.status, 201);
      const bkId = bkBody.booking.id;

      // 2. Create PayPal checkout order intent
      const intentRes = await origFetch(`${baseUrl}/api/v1/payments/create-intent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: bkId, amount: 166, currency: 'USD', paymentMethod: 'paypal' })
      });
      const intentBody = await intentRes.json();
      assert.equal(intentRes.status, 200);
      assert.equal(intentBody.provider, 'paypal');
      assert.equal(intentBody.orderId, 'ORDER_PP_999');
      assert.ok(intentBody.approvalUrl.includes('ORDER_PP_999'));

      // 3. Capture via PayPal return URL callback
      const returnRes = await origFetch(`${baseUrl}/api/v1/payments/paypal/return?token=ORDER_PP_999&bookingId=${bkId}`);
      assert.equal(returnRes.status, 200);
      const html = await returnRes.text();
      assert.ok(html.includes('PayPal Payment Confirmed'));
      assert.equal(store.bookings.get(bkId).status, 'confirmed');
      assert.equal(store.bookings.get(bkId).paymentStatus, 'paid');
      assert.equal(store.bookings.get(bkId).paypalCaptureId, 'CAP_PP_777');

      // 4. Cancel triggers PayPal refund
      const cancelRes = await origFetch(`${baseUrl}/api/v1/bookings/${bkId}/cancel`, { method: 'POST' });
      const cancelBody = await cancelRes.json();
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelBody.gatewayRefund.refunded, true);
      assert.equal(cancelBody.gatewayRefund.refundId, 'REF_PP_555');
      assert.ok(paypalCalls.some(u => u.includes('/refund')));
    } finally {
      globalThis.fetch = origFetch;
      process.env.PAYPAL_CLIENT_ID = prevClientId;
      process.env.PAYPAL_CLIENT_SECRET = prevSecret;
      process.env.PAYPAL_MODE = prevMode;
    }
  });
});
