/**
 * @file bootstrap_super_admin.js
 * @description Secure server-side Super Admin initialization procedure.
 * NEVER run or ship Super Admin creation logic inside client code.
 *
 * Uses DATABASE_URL when configured so production accounts are written to the
 * same PostgreSQL/Supabase database as the backend. JSON storage is development-only.
 */

import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config/environment.js';
import { AccountStatus, UserRole } from '../middleware/auth.js';
import { TravelGoDataStore, hashPassword } from '../services/data_store.js';
import { AuthService } from '../services/auth_service.js';
import { PostgresStoreAdapter } from '../services/postgres_store.js';

async function main() {
  const emailRaw = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME || 'TRAVELGO Super Admin';

  if (!emailRaw || !password) {
    throw new Error('SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD environment variables are required.');
  }

  const email = AuthService.validateEmail(emailRaw);
  AuthService.validatePasswordStrength(password);

  const useDatabase = Boolean(
    process.env.DATABASE_URL && PostgresStoreAdapter.isRealConnectionString(process.env.DATABASE_URL)
  );
  if (config.isProduction && !useDatabase) {
    throw new Error('Production bootstrap requires a real DATABASE_URL; refusing to write an admin to local JSON storage.');
  }

  const storePath =
    process.env.STORE_FILE_PATH || path.resolve(process.cwd(), 'data', 'travelgo_store.json');
  const store = new TravelGoDataStore({ persistPath: useDatabase ? null : storePath });
  const adapter = useDatabase
    ? new PostgresStoreAdapter({ connectionString: process.env.DATABASE_URL })
    : null;

  if (adapter) {
    const hydrated = await adapter.hydrateStore(store);
    if (!hydrated) {
      throw new Error(`Could not load the production database: ${adapter.lastError || 'connection failed'}`);
    }
  }

  const existing = store.findUserByEmail(email);
  const now = new Date().toISOString();
  const user = existing || {
    id: useDatabase ? crypto.randomUUID() : `usr_super_admin_${crypto.randomUUID().slice(0, 8)}`,
    name,
    email,
    authProvider: 'email',
    linkedProviders: ['email'],
    preferredLanguage: 'en',
    preferredCurrency: 'USD',
    isGuest: false,
    customPermissions: [],
    createdAt: now,
    lastLoginAt: null
  };

  Object.assign(user, {
    name: existing?.name || name,
    email,
    passwordHash: hashPassword(password),
    role: UserRole.SUPER_ADMIN,
    accountStatus: AccountStatus.ACTIVE,
    isEmailVerified: true,
    updatedAt: now
  });
  store.users.set(user.id, user);

  if (adapter) {
    if (!(await adapter.upsertUser(user))) {
      throw new Error('Failed to persist the Super Admin account to the production database.');
    }
    await adapter.pool.end();
    console.log(`[BOOTSTRAP] Super Admin '${email}' saved to the configured PostgreSQL database.`);
    return;
  }

  store.save();
  console.log(`[BOOTSTRAP] Super Admin '${email}' saved to local development store ${storePath}`);
}

main().catch(err => {
  console.error(`[BOOTSTRAP] ${err.message}`);
  process.exitCode = 1;
});
