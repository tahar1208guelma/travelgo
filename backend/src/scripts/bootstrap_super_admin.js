/**
 * @file bootstrap_super_admin.js
 * @description Secure server-side Super Admin initialization procedure.
 * NEVER run or ship Super Admin creation logic inside client code.
 *
 * Usage:
 *   SUPER_ADMIN_EMAIL=founder@yourdomain.com \
 *   SUPER_ADMIN_PASSWORD="StrongPassword123!" \
 *   SUPER_ADMIN_NAME="Platform Founder" \
 *   node src/scripts/bootstrap_super_admin.js
 */

import path from 'node:path';
import crypto from 'node:crypto';
import { AccountStatus, UserRole } from '../middleware/auth.js';
import { TravelGoDataStore, hashPassword } from '../services/data_store.js';
import { AuthService } from '../services/auth_service.js';

function main() {
  const emailRaw = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_PASSWORD;
  const name = process.env.SUPER_ADMIN_NAME || 'TRAVELGO Super Admin';

  if (!emailRaw || !password) {
    console.error(
      'ERROR: SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD environment variables are required.'
    );
    console.error(
      'Example: SUPER_ADMIN_EMAIL=admin@yourdomain.com SUPER_ADMIN_PASSWORD="..." node src/scripts/bootstrap_super_admin.js'
    );
    process.exit(1);
  }

  const email = AuthService.validateEmail(emailRaw);
  AuthService.validatePasswordStrength(password);

  const storePath =
    process.env.STORE_FILE_PATH || path.resolve(process.cwd(), 'data', 'travelgo_store.json');
  const store = new TravelGoDataStore({ persistPath: storePath });

  const existing = store.findUserByEmail(email);
  const now = new Date().toISOString();

  if (existing) {
    existing.role = UserRole.SUPER_ADMIN;
    existing.accountStatus = AccountStatus.ACTIVE;
    existing.isEmailVerified = true;
    existing.passwordHash = hashPassword(password);
    existing.updatedAt = now;
    store.save();
    console.log(`[BOOTSTRAP] Updated existing user '${email}' to SUPER_ADMIN in ${storePath}`);
  } else {
    const id = `usr_super_admin_${crypto.randomUUID().slice(0, 8)}`;
    store.users.set(id, {
      id,
      name,
      email,
      passwordHash: hashPassword(password),
      role: UserRole.SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
      isEmailVerified: true,
      authProvider: 'email',
      linkedProviders: ['email'],
      preferredLanguage: 'en',
      preferredCurrency: 'USD',
      isGuest: false,
      customPermissions: [],
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null
    });
    store.save();
    console.log(`[BOOTSTRAP] Created initial SUPER_ADMIN '${email}' (id=${id}) in ${storePath}`);
  }
}

main();
