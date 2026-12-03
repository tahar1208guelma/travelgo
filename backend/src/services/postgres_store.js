/**
 * @file postgres_store.js
 * @description PostgreSQL / Supabase synchronization adapter for TravelGoDataStore.
 * When DATABASE_URL is configured (outside test mode), hydrates users and credentials
 * from PostgreSQL and persists every user/profile/credential mutation to PostgreSQL.
 */

import pg from 'pg';
import crypto from 'node:crypto';
import { AccountStatus, UserRole } from '../middleware/auth.js';

const { Pool } = pg;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toDeterministicUuid(rawId) {
  if (rawId && UUID_REGEX.test(rawId)) return rawId;
  const hash = crypto.createHash('sha256').update(String(rawId || crypto.randomUUID())).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0') + hash.slice(18, 20),
    hash.slice(20, 32)
  ].join('-');
}

export class PostgresStoreAdapter {
  constructor(options = {}) {
    this.connectionString = options.connectionString || process.env.DATABASE_URL || '';
    this.pool =
      options.pool ||
      (PostgresStoreAdapter.isRealConnectionString(this.connectionString)
        ? new Pool({
            connectionString: this.connectionString,
            ssl: this.connectionString.includes('localhost') || this.connectionString.includes('127.0.0.1')
              ? false
              : { rejectUnauthorized: false }
          })
        : null);
    this.isReady = false;
    this.lastError = null;
  }

  static isRealConnectionString(url) {
    if (!url || typeof url !== 'string') return false;
    if (!url.startsWith('postgres://') && !url.startsWith('postgresql://')) return false;
    if (url.includes('your_password') || url.includes('mock')) return false;
    return true;
  }

  get isEnabled() {
    return Boolean(this.pool);
  }

  async ensureSchema() {
    if (!this.pool) return false;
    await this.pool.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'auth') THEN
          CREATE SCHEMA auth;
        END IF;
        IF to_regclass('auth.users') IS NULL THEN
          CREATE TABLE auth.users (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            email TEXT UNIQUE,
            raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
            created_at TIMESTAMPTZ DEFAULT now()
          );
        END IF;
      END $$;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
          CREATE TYPE user_role AS ENUM ('user', 'partner', 'admin', 'super_admin');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'account_status') THEN
          CREATE TYPE account_status AS ENUM ('unverified', 'active', 'suspended', 'deactivated');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auth_provider_type') THEN
          CREATE TYPE auth_provider_type AS ENUM ('email', 'google', 'apple', 'phone', 'guest');
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS public.profiles (
        id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        role user_role NOT NULL DEFAULT 'user',
        is_guest BOOLEAN NOT NULL DEFAULT false,
        preferred_language VARCHAR(5) NOT NULL DEFAULT 'en',
        preferred_currency VARCHAR(5) NOT NULL DEFAULT 'USD',
        phone_number TEXT,
        avatar_url TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        is_email_verified BOOLEAN NOT NULL DEFAULT false,
        account_status account_status NOT NULL DEFAULT 'unverified',
        auth_provider auth_provider_type NOT NULL DEFAULT 'email',
        verification_code VARCHAR(12),
        verification_token TEXT,
        verification_expires_at TIMESTAMPTZ,
        password_reset_code VARCHAR(12),
        password_reset_expires_at TIMESTAMPTZ,
        last_login_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS public.auth_credentials (
        user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
        password_hash TEXT,
        provider_subject TEXT,
        linked_providers TEXT[] NOT NULL DEFAULT ARRAY['email']::TEXT[],
        custom_permissions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        business_name TEXT,
        partner_verification_status TEXT DEFAULT 'pending_review',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);
    return true;
  }

  async hydrateStore(store) {
    if (!this.pool) return false;
    try {
      await this.ensureSchema();
      const res = await this.pool.query(`
        SELECT
          p.*,
          c.password_hash,
          c.provider_subject,
          c.linked_providers,
          c.custom_permissions,
          c.business_name,
          c.partner_verification_status
        FROM public.profiles p
        LEFT JOIN public.auth_credentials c ON c.user_id = p.id
        ORDER BY p.created_at DESC
      `);

      for (const row of res.rows) {
        const userObj = {
          id: row.id,
          name: row.name,
          email: row.email,
          passwordHash: row.password_hash || null,
          role: row.role || UserRole.USER,
          accountStatus: row.account_status || AccountStatus.ACTIVE,
          isEmailVerified: Boolean(row.is_email_verified),
          authProvider: row.auth_provider || 'email',
          providerSubject: row.provider_subject || null,
          linkedProviders: row.linked_providers || [row.auth_provider || 'email'],
          preferredLanguage: row.preferred_language || 'en',
          preferredCurrency: row.preferred_currency || 'USD',
          phoneNumber: row.phone_number || null,
          profileImage: row.avatar_url || null,
          isGuest: Boolean(row.is_guest),
          customPermissions: row.custom_permissions || [],
          businessName: row.business_name || null,
          partnerVerificationStatus: row.partner_verification_status || undefined,
          verificationCode: row.verification_code || null,
          verificationToken: row.verification_token || null,
          verificationExpiresAt: row.verification_expires_at ? new Date(row.verification_expires_at).toISOString() : null,
          passwordResetCode: row.password_reset_code || null,
          passwordResetExpiresAt: row.password_reset_expires_at
            ? new Date(row.password_reset_expires_at).toISOString()
            : null,
          lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
        };
        store.users.set(userObj.id, userObj);
      }

      // Persist any seeded accounts (such as env-bootstrapped Super Admin) back to Postgres
      for (const u of store.users.values()) {
        await this.upsertUser(u);
      }

      this.isReady = true;
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = err.message;
      this.isReady = false;
      return false;
    }
  }

  async upsertUser(user) {
    if (!this.pool || !user) return false;
    const pgId = toDeterministicUuid(user.id);
    try {
      await this.pool.query(
        `
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES ($1, $2, $3::jsonb)
        ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email
        `,
        [
          pgId,
          user.email,
          JSON.stringify({
            name: user.name,
            role: user.role,
            provider: user.authProvider
          })
        ]
      );

      await this.pool.query(
        `
        INSERT INTO public.profiles (
          id, name, email, role, is_guest, preferred_language, preferred_currency,
          phone_number, avatar_url, is_email_verified, account_status, auth_provider,
          verification_code, verification_token, verification_expires_at,
          password_reset_code, password_reset_expires_at, last_login_at, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4::user_role, $5, $6, $7,
          $8, $9, $10, $11::account_status, $12::auth_provider_type,
          $13, $14, $15,
          $16, $17, $18, $19, $20
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          email = EXCLUDED.email,
          role = EXCLUDED.role,
          preferred_language = EXCLUDED.preferred_language,
          preferred_currency = EXCLUDED.preferred_currency,
          phone_number = EXCLUDED.phone_number,
          avatar_url = EXCLUDED.avatar_url,
          is_email_verified = EXCLUDED.is_email_verified,
          account_status = EXCLUDED.account_status,
          verification_code = EXCLUDED.verification_code,
          verification_token = EXCLUDED.verification_token,
          verification_expires_at = EXCLUDED.verification_expires_at,
          password_reset_code = EXCLUDED.password_reset_code,
          password_reset_expires_at = EXCLUDED.password_reset_expires_at,
          last_login_at = EXCLUDED.last_login_at,
          updated_at = EXCLUDED.updated_at
        `,
        [
          pgId,
          user.name,
          user.email,
          user.role || UserRole.USER,
          Boolean(user.isGuest),
          user.preferredLanguage || 'en',
          user.preferredCurrency || 'USD',
          user.phoneNumber || null,
          user.profileImage || null,
          Boolean(user.isEmailVerified),
          user.accountStatus || AccountStatus.UNVERIFIED,
          user.authProvider || 'email',
          user.verificationCode || null,
          user.verificationToken || null,
          user.verificationExpiresAt || null,
          user.passwordResetCode || null,
          user.passwordResetExpiresAt || null,
          user.lastLoginAt || null,
          user.createdAt || new Date().toISOString(),
          user.updatedAt || new Date().toISOString()
        ]
      );

      await this.pool.query(
        `
        INSERT INTO public.auth_credentials (
          user_id, password_hash, provider_subject, linked_providers,
          custom_permissions, business_name, partner_verification_status, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, now())
        ON CONFLICT (user_id) DO UPDATE SET
          password_hash = COALESCE(EXCLUDED.password_hash, public.auth_credentials.password_hash),
          provider_subject = COALESCE(EXCLUDED.provider_subject, public.auth_credentials.provider_subject),
          linked_providers = EXCLUDED.linked_providers,
          custom_permissions = EXCLUDED.custom_permissions,
          business_name = EXCLUDED.business_name,
          partner_verification_status = EXCLUDED.partner_verification_status,
          updated_at = now()
        `,
        [
          pgId,
          user.passwordHash || null,
          user.providerSubject || null,
          user.linkedProviders || [user.authProvider || 'email'],
          user.customPermissions || [],
          user.businessName || null,
          user.partnerVerificationStatus || null
        ]
      );

      return true;
    } catch (err) {
      this.lastError = err.message;
      return false;
    }
  }

  async deleteUser(userId) {
    if (!this.pool || !userId) return false;
    const pgId = toDeterministicUuid(userId);
    try {
      await this.pool.query('DELETE FROM public.profiles WHERE id = $1', [pgId]);
      await this.pool.query('DELETE FROM auth.users WHERE id = $1', [pgId]);
      return true;
    } catch (err) {
      this.lastError = err.message;
      return false;
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
    }
  }
}
