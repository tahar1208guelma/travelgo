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
      ALTER TABLE IF EXISTS public.hotels
        ADD COLUMN IF NOT EXISTS base_rate_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS room_types_count INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE IF EXISTS public.support_tickets
        ADD COLUMN IF NOT EXISTS customer_name TEXT,
        ADD COLUMN IF NOT EXISTS customer_email TEXT,
        ADD COLUMN IF NOT EXISTS booking_reference TEXT;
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

      // Hydrate Partner & Approved Hotels
      const hotelsRes = await this.pool.query(`
        SELECT h.*, o.name AS owner_name
        FROM public.hotels h
        LEFT JOIN public.profiles o ON o.id = h.owner_id
        ORDER BY h.created_at DESC
      `).catch(() => ({ rows: [] }));

      for (const row of hotelsRes?.rows || []) {
        store.hotels.set(row.id, {
          id: row.id,
          inventorySource: 'direct_partner',
          ownerId: row.owner_id,
          ownerName: row.owner_name || 'Hotel Partner',
          name: row.name,
          description: row.description || '',
          address: row.address || '',
          city: row.city,
          country: row.country,
          starRating: Number(row.star_rating || 0),
          status: row.status || 'pending_approval',
          commissionRate: Number(row.commission_rate || 0.12),
          baseRateUSD: Number(row.base_rate_usd || 0),
          roomTypesCount: Number(row.room_types_count || 1),
          amenities: Array.isArray(row.amenities) ? row.amenities : [],
          imageUrls: Array.isArray(row.image_urls) ? row.image_urls : [],
          contactEmail: row.contact_email || null,
          contactPhone: row.contact_phone || null,
          reviewNotes: row.verification_notes || '',
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
        });
      }

      // Hydrate Bookings
      const bookingsRes = await this.pool.query(`
        SELECT * FROM public.bookings ORDER BY created_at DESC
      `).catch(() => ({ rows: [] }));

      for (const row of bookingsRes?.rows || []) {
        const meta = row.booking_metadata && typeof row.booking_metadata === 'object' ? row.booking_metadata : {};
        store.bookings.set(row.id, {
          id: row.id,
          bookingReference: row.booking_reference,
          userId: row.user_id || meta.userId || null,
          hotelId: row.hotel_id || null,
          bookingType: row.booking_type,
          provider: row.provider,
          channel: meta.channel || 'direct',
          itemId: row.item_id,
          itemName: row.item_name,
          status: row.status,
          paymentStatus: row.payment_status,
          startDate: row.start_date ? new Date(row.start_date).toISOString() : new Date().toISOString(),
          endDate: row.end_date ? new Date(row.end_date).toISOString() : null,
          guestCount: Number(row.guest_count || 1),
          contactDetails: row.contact_details || {},
          passengers: Array.isArray(row.passengers) ? row.passengers : [],
          basePriceUSD: Number(row.base_price_usd || 0),
          taxesUSD: Number(row.taxes_usd || 0),
          serviceFeeUSD: Number(row.service_fee_usd || 1),
          totalAmountUSD: Number(row.total_amount_usd || 0),
          financialBreakdown: meta.financialBreakdown || {
            baseFare: Number(row.base_price_usd || 0),
            taxes: Number(row.taxes_usd || 0),
            serviceFee: Number(row.service_fee_usd || 1),
            totalAmount: Number(row.total_amount_usd || 0),
            platformCommission: Number(row.commission_amount_usd || row.service_fee_usd || 1)
          },
          paymentIntentId: meta.paymentIntentId || null,
          cancelledAt: meta.cancelledAt || null,
          refundDetails: meta.refundDetails || null,
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
        });
      }

      // Hydrate Support & Contact Tickets
      const ticketsRes = await this.pool.query(`
        SELECT * FROM public.support_tickets ORDER BY created_at DESC
      `).catch(() => ({ rows: [] }));

      for (const row of ticketsRes?.rows || []) {
        store.supportTickets.set(row.id, {
          id: row.id,
          ticketNumber: row.ticket_number,
          userId: row.user_id || null,
          customerName: row.customer_name || 'Guest',
          customerEmail: row.customer_email || '',
          bookingReference: row.booking_reference || '',
          category: row.category || 'general',
          priority: row.priority || 'normal',
          status: row.status || 'open',
          subject: row.subject,
          description: row.description,
          assignedAdminId: row.assigned_admin_id || null,
          resolutionNotes: row.resolution_notes || '',
          createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
          updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
        });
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

  async upsertHotel(hotel) {
    if (!this.pool || !hotel || hotel.inventorySource === 'external_provider') return false;
    const pgId = toDeterministicUuid(hotel.id);
    const ownerPgId = toDeterministicUuid(hotel.ownerId || 'usr_super_admin_001');
    try {
      await this.pool.query(
        `
        INSERT INTO public.hotels (
          id, owner_id, name, description, address, city, country, star_rating,
          status, commission_rate, amenities, image_urls, contact_email, contact_phone,
          verification_notes, base_rate_usd, room_types_count, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::hotel_status, $10, $11::jsonb, $12::jsonb, $13, $14, $15, $16, $17, $18, $19)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          address = EXCLUDED.address,
          city = EXCLUDED.city,
          country = EXCLUDED.country,
          star_rating = EXCLUDED.star_rating,
          status = EXCLUDED.status,
          commission_rate = EXCLUDED.commission_rate,
          amenities = EXCLUDED.amenities,
          image_urls = EXCLUDED.image_urls,
          contact_email = EXCLUDED.contact_email,
          contact_phone = EXCLUDED.contact_phone,
          verification_notes = EXCLUDED.verification_notes,
          base_rate_usd = EXCLUDED.base_rate_usd,
          room_types_count = EXCLUDED.room_types_count,
          updated_at = EXCLUDED.updated_at
        `,
        [
          pgId,
          ownerPgId,
          hotel.name,
          hotel.description || '',
          hotel.address || `${hotel.city || ''}, ${hotel.country || ''}`,
          hotel.city || '',
          hotel.country || '',
          Number(hotel.starRating || 0),
          hotel.status || 'pending_approval',
          Number(hotel.commissionRate ?? 0.12),
          JSON.stringify(hotel.amenities || []),
          JSON.stringify(hotel.imageUrls || (hotel.imageUrl ? [hotel.imageUrl] : [])),
          hotel.contactEmail || null,
          hotel.contactPhone || null,
          hotel.reviewNotes || null,
          Number(hotel.baseRateUSD || 0),
          Number(hotel.roomTypesCount || 1),
          hotel.createdAt || new Date().toISOString(),
          hotel.updatedAt || new Date().toISOString()
        ]
      );
      return true;
    } catch (err) {
      this.lastError = err.message;
      return false;
    }
  }

  async upsertBooking(booking) {
    if (!this.pool || !booking) return false;
    const pgId = toDeterministicUuid(booking.id);
    const hasRegisteredUser = booking.userId && !String(booking.userId).startsWith('guest_');
    const userPgId = hasRegisteredUser ? toDeterministicUuid(booking.userId) : null;
    const hotelPgId = booking.hotelId ? toDeterministicUuid(booking.hotelId) : null;
    const base = Number(booking.basePriceUSD ?? 0);
    const taxes = Number(booking.taxesUSD ?? 0);
    const fee = Number(booking.serviceFeeUSD ?? 1.0);
    const total = Number((base + taxes + fee).toFixed(2));
    try {
      await this.pool.query(
        `
        INSERT INTO public.bookings (
          id, booking_reference, user_id, hotel_id, booking_type, provider, item_id, item_name,
          status, payment_status, start_date, end_date, guest_count, contact_details, passengers,
          booking_metadata, base_price_usd, taxes_usd, service_fee_usd, total_amount_usd,
          commission_rate, commission_amount_usd, currency, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5::booking_type, $6, $7, $8,
          $9::booking_status, $10::payment_status, $11, $12, $13, $14::jsonb, $15::jsonb,
          $16::jsonb, $17, $18, $19, $20, $21, $22, $23, $24, $25
        )
        ON CONFLICT (id) DO UPDATE SET
          status = EXCLUDED.status,
          payment_status = EXCLUDED.payment_status,
          booking_metadata = EXCLUDED.booking_metadata,
          updated_at = EXCLUDED.updated_at
        `,
        [
          pgId,
          booking.bookingReference,
          userPgId,
          hotelPgId,
          booking.bookingType || 'hotel',
          booking.provider || 'Partner Direct',
          booking.itemId || pgId,
          booking.itemName || 'TRAVELGO Reservation',
          booking.status || 'pending',
          booking.paymentStatus || 'pending',
          booking.startDate || new Date().toISOString(),
          booking.endDate || null,
          Number(booking.guestCount || 1),
          JSON.stringify(booking.contactDetails || {}),
          JSON.stringify(booking.passengers || []),
          JSON.stringify({
            userId: booking.userId || null,
            channel: booking.channel || 'direct',
            financialBreakdown: booking.financialBreakdown || null,
            paymentIntentId: booking.paymentIntentId || null,
            cancelledAt: booking.cancelledAt || null,
            refundDetails: booking.refundDetails || null
          }),
          base,
          taxes,
          fee,
          total,
          Number(booking.financialBreakdown?.commissionRate ?? 0.0075),
          Number(booking.financialBreakdown?.platformCommission ?? fee),
          booking.currency || 'USD',
          booking.createdAt || new Date().toISOString(),
          booking.updatedAt || new Date().toISOString()
        ]
      );
      return true;
    } catch (err) {
      this.lastError = err.message;
      return false;
    }
  }

  async upsertSupportTicket(ticket) {
    if (!this.pool || !ticket) return false;
    const pgId = toDeterministicUuid(ticket.id);
    const hasUser = ticket.userId && !String(ticket.userId).startsWith('guest_');
    const userPgId = hasUser ? toDeterministicUuid(ticket.userId) : null;
    try {
      await this.pool.query(
        `
        INSERT INTO public.support_tickets (
          id, ticket_number, user_id, category, priority, status, subject, description,
          assigned_admin_id, resolution_notes, customer_name, customer_email, booking_reference,
          created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        ON CONFLICT (id) DO UPDATE SET
          status = EXCLUDED.status,
          assigned_admin_id = EXCLUDED.assigned_admin_id,
          resolution_notes = EXCLUDED.resolution_notes,
          updated_at = EXCLUDED.updated_at
        `,
        [
          pgId,
          ticket.ticketNumber,
          userPgId,
          ticket.category || 'contact',
          ticket.priority || 'normal',
          ticket.status || 'open',
          ticket.subject,
          ticket.description,
          ticket.assignedAdminId ? toDeterministicUuid(ticket.assignedAdminId) : null,
          ticket.resolutionNotes || null,
          ticket.customerName || 'Guest',
          ticket.customerEmail || '',
          ticket.bookingReference || null,
          ticket.createdAt || new Date().toISOString(),
          ticket.updatedAt || new Date().toISOString()
        ]
      );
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
