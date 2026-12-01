/**
 * @file auth_overhaul_and_admin_rbac.test.js
 * @description Comprehensive Integration Tests for:
 *   1. Email Registration, Verification, Expiry, Resend Cooldown, Login Enforcement
 *   2. Google & Apple OAuth (First Login, Returning, Cancelled/Missing, Invalid/Expired, Linking)
 *   3. RBAC, Admin Portal Auth, Unauthorized Access Rejection, Super Admin, User Suspension, Audit Logs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { TravelGoDataStore, hashPassword } from '../src/services/data_store.js';
import { AccountStatus, UserRole } from '../src/middleware/auth.js';
import { config } from '../src/config/environment.js';

function createSignedOAuthToken(claims) {
  const b64 = obj =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

  const headerB64 = b64({ alg: 'HS256', typ: 'JWT' });
  const payloadB64 = b64(claims);
  const sig = crypto
    .createHmac('sha256', config.jwt.secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${headerB64}.${payloadB64}.${sig}`;
}

test('Auth Overhaul & Admin RBAC E2E Suite', async t => {
  process.env.NODE_ENV = 'test';
  const store = new TravelGoDataStore({ persistPath: null });
  const server = createApp({ store });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Seed test Admin & Super Admin explicitly in test store
  store.users.set('adm_test_1', {
    id: 'adm_test_1',
    name: 'Test Operations Admin',
    email: 'ops.admin@travelgo.test',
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

  store.users.set('sadm_test_1', {
    id: 'sadm_test_1',
    name: 'Test Super Admin',
    email: 'super.admin@travelgo.test',
    passwordHash: hashPassword('SuperPass123!'),
    role: UserRole.SUPER_ADMIN,
    accountStatus: AccountStatus.ACTIVE,
    isEmailVerified: true,
    authProvider: 'email',
    linkedProviders: ['email'],
    isGuest: false,
    customPermissions: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  t.after(() => server.close());

  await t.test('Email Registration - rejects invalid email and weak password', async () => {
    const badEmail = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test User', email: 'not-an-email', password: 'Password123' })
    });
    assert.equal(badEmail.status, 400);

    const weakPass = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test User', email: 'weak@example.com', password: '123' })
    });
    assert.equal(weakPass.status, 400);
  });

  await t.test('Email Registration - blocks admin role self-assignment and requires email verification', async () => {
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'New Traveler',
        email: 'new.traveler@example.com',
        password: 'StrongPass123',
        role: 'super_admin' // Malicious role escalation attempt
      })
    });

    assert.equal(regRes.status, 201);
    const regBody = await regRes.json();
    assert.equal(regBody.requiresEmailVerification, true);
    assert.equal(regBody.user.role, 'user'); // Strictly stripped to standard user
    assert.equal(regBody.user.isEmailVerified, false);
    assert.equal(regBody.user.accountStatus, 'unverified');
    assert.ok(regBody.devVerificationCode);

    // Duplicate email rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Duplicate',
        email: 'new.traveler@example.com',
        password: 'StrongPass123'
      })
    });
    assert.equal(dupRes.status, 409);

    // Login BEFORE email verification MUST fail with 403
    const preVerifyLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new.traveler@example.com', password: 'StrongPass123' })
    });
    assert.equal(preVerifyLogin.status, 403);
    const preVerifyBody = await preVerifyLogin.json();
    assert.equal(preVerifyBody.error, 'EMAIL_NOT_VERIFIED');

    // Resend cooldown enforced (30s)
    const fastResend = await fetch(`${baseUrl}/api/v1/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new.traveler@example.com' })
    });
    assert.equal(fastResend.status, 200); // First resend succeeds

    const secondResend = await fetch(`${baseUrl}/api/v1/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new.traveler@example.com' })
    });
    assert.equal(secondResend.status, 429); // Second immediate resend blocked

    // Verify with latest code
    const resendBody = await fastResend.json();
    const verifyRes = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'new.traveler@example.com',
        code: resendBody.devVerificationCode
      })
    });
    assert.equal(verifyRes.status, 200);
    const verifyBody = await verifyRes.json();
    assert.equal(verifyBody.user.isEmailVerified, true);
    assert.equal(verifyBody.user.accountStatus, 'active');

    // Login AFTER verification succeeds
    const postVerifyLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new.traveler@example.com', password: 'StrongPass123' })
    });
    assert.equal(postVerifyLogin.status, 200);
    const loginBody = await postVerifyLogin.json();
    assert.ok(loginBody.accessToken);
  });

  await t.test('Email Verification - rejects expired verification code', async () => {
    const reg = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Expired Test', email: 'expired@example.com', password: 'Password123' })
    });
    const regBody = await reg.json();
    const user = store.findUserByEmail('expired@example.com');
    user.verificationExpiresAt = new Date(Date.now() - 60000).toISOString();

    const verRes = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'expired@example.com', code: regBody.devVerificationCode })
    });
    assert.equal(verRes.status, 410);
  });

  await t.test('Google & Apple OAuth - handles first login, returning, linking, invalid/expired, and cancelled', async () => {
    // Missing/cancelled OAuth
    const cancelledRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', idToken: '' })
    });
    assert.equal(cancelledRes.status, 400);

    // Invalid signature
    const badSigToken = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.invalid_sig';
    const invalidRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', idToken: badSigToken })
    });
    assert.equal(invalidRes.status, 401);

    // Expired token
    const expiredToken = createSignedOAuthToken({
      sub: 'g_exp',
      email: 'exp@gmail.com',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) - 60
    });
    const expRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', idToken: expiredToken })
    });
    assert.equal(expRes.status, 401);

    // Valid Apple Private Relay first-time login (no separate email verification needed)
    const appleToken = createSignedOAuthToken({
      sub: 'apple_sub_9911',
      email: 'relay9911@privaterelay.appleid.com',
      name: 'Apple Traveler',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600
    });
    const appleRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'apple', idToken: appleToken })
    });
    assert.equal(appleRes.status, 200);
    const appleBody = await appleRes.json();
    assert.equal(appleBody.isFirstLogin, true);
    assert.equal(appleBody.user.isEmailVerified, true);
    assert.equal(appleBody.user.accountStatus, 'active');

    // Returning Apple login updates existing account without duplicate
    const returningRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'apple', idToken: appleToken })
    });
    const returningBody = await returningRes.json();
    assert.equal(returningBody.isFirstLogin, false);
    assert.equal(returningBody.user.id, appleBody.user.id);

    // Account linking with existing verified email user
    const linkToken = createSignedOAuthToken({
      sub: 'google_link_1',
      email: 'new.traveler@example.com',
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + 3600
    });
    const linkRes = await fetch(`${baseUrl}/api/v1/auth/oauth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', idToken: linkToken })
    });
    assert.equal(linkRes.status, 200);
    const linkBody = await linkRes.json();
    assert.ok(linkBody.user.linkedProviders.includes('google'));
    assert.ok(linkBody.user.linkedProviders.includes('email'));
  });

  await t.test('Admin Portal Security, RBAC, User Suspension, and Audit Logs', async () => {
    // 1. Ordinary customer attempting admin login is rejected
    const custAdminLogin = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'traveler@travelgo.com', password: 'Password123!' })
    });
    assert.equal(custAdminLogin.status, 403);

    // 2. Customer attempting admin API with customer JWT is rejected
    const custLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'traveler@travelgo.com', password: 'Password123!' })
    });
    const { accessToken: custToken } = await custLogin.json();

    const custOverview = await fetch(`${baseUrl}/api/v1/admin/overview`, {
      headers: { Authorization: `Bearer ${custToken}` }
    });
    assert.equal(custOverview.status, 403);

    // 3. Unauthenticated request to admin API rejected with 401
    const unauthOverview = await fetch(`${baseUrl}/api/v1/admin/overview`);
    assert.equal(unauthOverview.status, 401);

    // 4. Operations Admin login succeeds
    const admLogin = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ops.admin@travelgo.test', password: 'AdminPass123!' })
    });
    assert.equal(admLogin.status, 200);
    const { accessToken: adminToken } = await admLogin.json();

    // Admin can access overview & users
    const overviewRes = await fetch(`${baseUrl}/api/v1/admin/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(overviewRes.status, 200);
    const overviewBody = await overviewRes.json();
    assert.ok(overviewBody.metrics.users.total >= 4);

    // Regular Admin CANNOT create another Admin (Super Admin required)
    const escalateAttempt = await fetch(`${baseUrl}/api/v1/admin/admins`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        name: 'Rogue Admin',
        email: 'rogue@travelgo.test',
        password: 'Password123!',
        role: 'admin'
      })
    });
    assert.equal(escalateAttempt.status, 403);

    // 5. Super Admin login & create admin succeeds
    const superLogin = await fetch(`${baseUrl}/api/v1/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'super.admin@travelgo.test', password: 'SuperPass123!' })
    });
    assert.equal(superLogin.status, 200);
    const { accessToken: superToken } = await superLogin.json();

    const createAdminRes = await fetch(`${baseUrl}/api/v1/admin/admins`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superToken}`
      },
      body: JSON.stringify({
        name: 'Finance Admin',
        email: 'finance.admin@travelgo.test',
        password: 'Password123!',
        role: 'admin'
      })
    });
    assert.equal(createAdminRes.status, 201);

    // 6. Admin suspends customer -> customer login blocked immediately
    const suspendRes = await fetch(`${baseUrl}/api/v1/admin/users/usr_customer_001/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status: 'suspended', reason: 'Security review' })
    });
    assert.equal(suspendRes.status, 200);

    const suspendedLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'traveler@travelgo.com', password: 'Password123!' })
    });
    assert.equal(suspendedLogin.status, 403);

    // Reactivate customer
    await fetch(`${baseUrl}/api/v1/admin/users/usr_customer_001/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status: 'active' })
    });

    // 7. Audit logs contain recorded admin actions
    const logsRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(logsRes.status, 200);
    const logsBody = await logsRes.json();
    assert.ok(logsBody.logs.some(l => l.action === 'ADMIN_USER_STATUS_CHANGED'));
    assert.ok(logsBody.logs.some(l => l.action === 'SUPER_ADMIN_CREATED_ADMIN'));
  });
});
