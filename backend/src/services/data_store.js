/**
 * @file data_store.js
 * @description Shared, persistent data store for TravelGo Backend Gateway.
 * Synchronizes users, bookings, partner hotels, financial transactions, support tickets,
 * remote configurations, coupons, fraud alerts, and provider health across Flutter & Admin Portal.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config/environment.js';
import { AccountStatus, UserRole } from '../middleware/auth.js';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const keyBuf = Buffer.from(key, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export class TravelGoDataStore {
  constructor(options = {}) {
    this.persistPath = options.persistPath || null;
    this.postgresAdapter = options.postgresAdapter || null;
    this.users = new Map();
    this.bookings = new Map();
    this.hotels = new Map();
    this.flightSearchLogs = [];
    this.payments = [];
    this.providers = new Map();
    this.supportTickets = new Map();
    this.remoteConfigs = new Map();
    this.coupons = new Map();
    this.announcements = [];
    this.fraudAlerts = [];
    this.platformConfig = {
      standardDirectFeeUSD: config.commission.standardDirectFeeUSD, // $1.00 USD
      standardAffiliateFeeUSD: config.commission.standardAffiliateFeeUSD, // $0.00 USD
      defaultPercentageRate: config.commission.defaultPercentageRate, // 0.75%
      hotelPartnerCommissionRate: config.commission.hotelPartnerCommissionRate, // 12%
      taxRatePercentage: 0.05,
      maintenanceMode: false,
      allowPublicRegistration: true,
      requireEmailVerification: true,
      updatedAt: new Date().toISOString()
    };

    if (this.persistPath && fs.existsSync(this.persistPath)) {
      this._loadFromDisk();
    } else {
      this._seedInitialData();
    }
  }

  _seedInitialData() {
    const now = Date.now();
    const iso = (offsetDays = 0) => new Date(now - offsetDays * 86400000).toISOString();
    const shouldSeedDemoFixtures = !config.isProduction && process.env.SEED_DEMO_DATA !== 'false';

    // Seed sample users ONLY in non-production dev/test mode.
    // Production starts strictly with zero fake customers/partners and uses live DB + SUPER_ADMIN env bootstrap.
    const seedUsers = shouldSeedDemoFixtures
      ? [
      {
        id: 'usr_customer_001',
        name: 'Sarah Connor',
        email: 'traveler@travelgo.com',
        passwordHash: hashPassword('Password123!'),
        role: UserRole.USER,
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: true,
        authProvider: 'email',
        linkedProviders: ['email'],
        preferredLanguage: 'en',
        preferredCurrency: 'USD',
        phoneNumber: '+213555123456',
        isGuest: false,
        customPermissions: [],
        createdAt: iso(25),
        updatedAt: iso(2),
        lastLoginAt: iso(1)
      },
      {
        id: 'usr_partner_001',
        name: 'Karim Mansouri',
        email: 'partner@royalpalace.dz',
        passwordHash: hashPassword('Partner123!'),
        role: UserRole.PARTNER,
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: true,
        authProvider: 'email',
        linkedProviders: ['email'],
        preferredLanguage: 'fr',
        preferredCurrency: 'USD',
        phoneNumber: '+213555778899',
        partnerVerificationStatus: 'approved',
        businessName: 'Royal Palace Algiers Group',
        isGuest: false,
        customPermissions: [],
        createdAt: iso(20),
        updatedAt: iso(3),
        lastLoginAt: iso(1)
      },
      {
        id: 'usr_google_001',
        name: 'Amira Benali',
        email: 'amira.benali@gmail.com',
        passwordHash: null,
        role: UserRole.USER,
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: true,
        authProvider: 'google',
        providerSubject: 'google_sub_10928374',
        linkedProviders: ['google'],
        preferredLanguage: 'ar',
        preferredCurrency: 'USD',
        isGuest: false,
        customPermissions: [],
        createdAt: iso(10),
        updatedAt: iso(1),
        lastLoginAt: iso(0)
      },
      {
        id: 'usr_unverified_001',
        name: 'Lucas Moreau',
        email: 'lucas.moreau@example.com',
        passwordHash: hashPassword('LucasPass123'),
        role: UserRole.USER,
        accountStatus: AccountStatus.UNVERIFIED,
        isEmailVerified: false,
        authProvider: 'email',
        linkedProviders: ['email'],
        preferredLanguage: 'fr',
        preferredCurrency: 'EUR',
        isGuest: false,
        customPermissions: [],
        verificationCode: '482910',
        verificationToken: 'ver_seed_lucas',
        verificationExpiresAt: new Date(now + 15 * 60000).toISOString(),
        createdAt: iso(1),
        updatedAt: iso(1),
        lastLoginAt: null
      }
    ]
      : [];

    // If SUPER_ADMIN_EMAIL & SUPER_ADMIN_PASSWORD are supplied via env, bootstrap automatically
    if (process.env.SUPER_ADMIN_EMAIL && process.env.SUPER_ADMIN_PASSWORD) {
      seedUsers.push({
        id: 'usr_super_admin_001',
        name: process.env.SUPER_ADMIN_NAME || 'TRAVELGO Super Admin',
        email: process.env.SUPER_ADMIN_EMAIL.trim().toLowerCase(),
        passwordHash: hashPassword(process.env.SUPER_ADMIN_PASSWORD),
        role: UserRole.SUPER_ADMIN,
        accountStatus: AccountStatus.ACTIVE,
        isEmailVerified: true,
        authProvider: 'email',
        linkedProviders: ['email'],
        preferredLanguage: 'en',
        preferredCurrency: 'USD',
        isGuest: false,
        customPermissions: [],
        createdAt: iso(30),
        updatedAt: iso(0),
        lastLoginAt: iso(0)
      });
    }

    for (const u of seedUsers) {
      this.users.set(u.id, u);
    }

    if (shouldSeedDemoFixtures) {
      // Seed Partner & External Hotels (dev/test only)
      const seedHotels = [
        {
          id: 'ht_direct_001',
          inventorySource: 'direct_partner',
          ownerId: 'usr_partner_001',
          ownerName: 'Karim Mansouri',
          name: 'Royal Palace Algiers Resort & Spa',
          city: 'Algiers',
          country: 'Algeria',
          starRating: 5,
          status: 'approved',
          roomTypesCount: 14,
          baseRateUSD: 185.0,
          commissionRate: 0.12,
          totalBookings: 24,
          createdAt: iso(18)
        },
        {
          id: 'ht_direct_002',
          inventorySource: 'direct_partner',
          ownerId: 'usr_partner_001',
          ownerName: 'Karim Mansouri',
          name: 'Mediterranean Pearl Oran',
          city: 'Oran',
          country: 'Algeria',
          starRating: 4,
          status: 'pending_approval',
          roomTypesCount: 8,
          baseRateUSD: 120.0,
          commissionRate: 0.12,
          totalBookings: 0,
          createdAt: iso(2)
        },
        {
          id: 'ht_ext_001',
          inventorySource: 'external_provider',
          providerName: 'Travelpayouts / Hotellook',
          name: 'Atlantis The Palm Dubai',
          city: 'Dubai',
          country: 'UAE',
          starRating: 5,
          status: 'active_feed',
          roomTypesCount: 40,
          baseRateUSD: 420.0,
          commissionRate: 0.0,
          totalBookings: 12,
          createdAt: iso(60)
        }
      ];
      for (const h of seedHotels) {
        this.hotels.set(h.id, h);
      }

      // Seed Bookings & Payments matching deterministic $1.00 USD fee / 12% partner / $0.00 affiliate
      const seedBookings = [
        {
          id: 'bk_seed_1001',
          bookingReference: 'TG-849201',
          userId: 'usr_customer_001',
          bookingType: 'flight',
          provider: 'Amadeus GDS',
          channel: 'direct',
          itemId: 'fl_ah_1002',
          itemName: 'Air Algerie AH1002 (ALG -> CDG)',
          startDate: new Date(now + 10 * 86400000).toISOString(),
          contactDetails: { name: 'Sarah Connor', email: 'traveler@travelgo.com', phone: '+213555123456' },
          basePriceUSD: 280.00,
          taxesUSD: 45.00,
          serviceFeeUSD: 1.00,
          totalAmountUSD: 326.00,
          financialBreakdown: {
            baseFare: 280.00,
            taxes: 45.00,
            serviceFee: 1.00,
            totalAmount: 326.00,
            platformCommission: 1.00
          },
          status: 'confirmed',
          paymentStatus: 'paid',
          createdAt: iso(5)
        },
        {
          id: 'bk_seed_1002',
          bookingReference: 'TG-849205',
          userId: 'usr_google_001',
          bookingType: 'hotel',
          provider: 'Partner Direct',
          channel: 'direct',
          itemId: 'ht_direct_001',
          itemName: 'Royal Palace Algiers Resort & Spa (3 Nights)',
          startDate: new Date(now + 14 * 86400000).toISOString(),
          contactDetails: { name: 'Amira Benali', email: 'amira.benali@gmail.com', phone: '+213661223344' },
          basePriceUSD: 555.00,
          taxesUSD: 27.75,
          serviceFeeUSD: 1.00,
          totalAmountUSD: 583.75,
          financialBreakdown: {
            baseFare: 555.00,
            taxes: 27.75,
            serviceFee: 1.00,
            totalAmount: 583.75,
            partnerCommission: 66.60,
            netPartnerPayout: 488.40,
            platformCommission: 67.60
          },
          status: 'confirmed',
          paymentStatus: 'paid',
          createdAt: iso(3)
        },
        {
          id: 'bk_seed_1003',
          bookingReference: 'TG-849210',
          userId: 'usr_customer_001',
          bookingType: 'flight',
          provider: 'Duffel',
          channel: 'direct',
          itemId: 'fl_ek_758',
          itemName: 'Emirates EK758 (ALG -> DXB)',
          startDate: new Date(now + 20 * 86400000).toISOString(),
          contactDetails: { name: 'Sarah Connor', email: 'traveler@travelgo.com', phone: '+213555123456' },
          basePriceUSD: 620.00,
          taxesUSD: 85.00,
          serviceFeeUSD: 1.00,
          totalAmountUSD: 706.00,
          financialBreakdown: {
            baseFare: 620.00,
            taxes: 85.00,
            serviceFee: 1.00,
            totalAmount: 706.00,
            platformCommission: 1.00
          },
          status: 'pending',
          paymentStatus: 'pending',
          createdAt: iso(1)
        }
      ];

      for (const b of seedBookings) {
        this.bookings.set(b.id, b);
      }

      this.payments = [
        {
          id: 'pay_1001',
          bookingId: 'bk_seed_1001',
          bookingReference: 'TG-849201',
          userId: 'usr_customer_001',
          customerEmail: 'traveler@travelgo.com',
          provider: 'Stripe',
          amountUSD: 326.00,
          platformFeeUSD: 1.00,
          commissionUSD: 1.00,
          status: 'succeeded',
          createdAt: iso(5)
        },
        {
          id: 'pay_1002',
          bookingId: 'bk_seed_1002',
          bookingReference: 'TG-849205',
          userId: 'usr_google_001',
          customerEmail: 'amira.benali@gmail.com',
          provider: 'CIB Algeria',
          amountUSD: 583.75,
          platformFeeUSD: 1.00,
          commissionUSD: 67.60,
          status: 'succeeded',
          createdAt: iso(3)
        },
        {
          id: 'pay_1003',
          bookingId: 'bk_seed_1003',
          bookingReference: 'TG-849210',
          userId: 'usr_customer_001',
          customerEmail: 'traveler@travelgo.com',
          provider: 'Stripe',
          amountUSD: 706.00,
          platformFeeUSD: 1.00,
          commissionUSD: 0.00,
          status: 'pending',
          createdAt: iso(1)
        }
      ];

      // Seed Flight Search Logs
      this.flightSearchLogs = [
        { id: 'fsl_1', origin: 'ALG', destination: 'CDG', provider: 'Amadeus GDS', resultsCount: 18, responseMs: 310, status: 'success', timestamp: iso(0) },
        { id: 'fsl_2', origin: 'ALG', destination: 'DXB', provider: 'Duffel', resultsCount: 12, responseMs: 420, status: 'success', timestamp: iso(0) },
        { id: 'fsl_3', origin: 'ORN', destination: 'IST', provider: 'Travelpayouts', resultsCount: 9, responseMs: 285, status: 'success', timestamp: iso(1) },
        { id: 'fsl_4', origin: 'ALG', destination: 'JFK', provider: 'Amadeus GDS', resultsCount: 0, responseMs: 2100, status: 'failed', error: 'Upstream credential not configured in sandbox', timestamp: iso(1) }
      ];
    }

    // Seed API Providers Status (NEVER expose secret keys)
    const seedProviders = [
      {
        id: 'amadeus_gds',
        name: 'Amadeus Global Distribution System',
        category: 'Flights & Hotels',
        configured: Boolean(config.providers.amadeus.clientId && config.providers.amadeus.clientSecret),
        mode: config.providers.amadeus.environment,
        status: config.providers.amadeus.clientId ? 'operational' : 'sandbox_fallback',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 310,
        rateLimitRemaining: '95/100 req/min',
        recentErrors: config.providers.amadeus.clientId ? [] : ['AMADEUS_CLIENT_ID not configured — running deterministic sandbox adapter'],
        enabled: true
      },
      {
        id: 'duffel_flights',
        name: 'Duffel Flights API',
        category: 'Flights',
        configured: Boolean(config.providers.duffel.accessToken),
        mode: config.providers.duffel.accessToken ? 'live' : 'sandbox_fallback',
        status: config.providers.duffel.accessToken ? 'operational' : 'sandbox_fallback',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 420,
        rateLimitRemaining: '58/60 req/min',
        recentErrors: config.providers.duffel.accessToken ? [] : ['DUFFEL_ACCESS_TOKEN not configured'],
        enabled: true
      },
      {
        id: 'travelpayouts',
        name: 'Travelpayouts / Hotellook Affiliate',
        category: 'Affiliate Meta-Search',
        configured: Boolean(process.env.TRAVELPAYOUTS_API_TOKEN),
        mode: 'affiliate',
        status: 'operational',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 265,
        rateLimitRemaining: '190/200 req/min',
        recentErrors: [],
        enabled: true
      },
      {
        id: 'paypal_payments',
        name: 'PayPal Checkout Gateway',
        category: 'Payments',
        configured: Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET),
        mode: process.env.PAYPAL_MODE || (config.isProduction ? 'live' : 'sandbox'),
        status:
          process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET
            ? 'operational'
            : 'degraded_missing_key',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 240,
        rateLimitRemaining: '99%',
        recentErrors:
          process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET
            ? []
            : ['PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET not configured on gateway'],
        enabled: true
      },
      {
        id: 'stripe_payments',
        name: 'Stripe Payment Gateway',
        category: 'Payments',
        configured: Boolean(config.providers.stripe.secretKey),
        mode: config.providers.stripe.secretKey ? 'live' : 'test_intent',
        status: config.providers.stripe.secretKey ? 'operational' : 'degraded_missing_key',
        lastSuccessfulRequest: iso(1),
        avgResponseMs: 195,
        rateLimitRemaining: '99%',
        recentErrors: config.providers.stripe.secretKey ? [] : ['STRIPE_SECRET_KEY not configured on gateway'],
        enabled: true
      },
      {
        id: 'google_oauth',
        name: 'Google OAuth 2.0 Identity',
        category: 'Authentication',
        configured: Boolean(process.env.GOOGLE_CLIENT_ID),
        mode: process.env.GOOGLE_CLIENT_ID ? 'oidc_verified' : 'dev_token_verifier',
        status: 'operational',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 140,
        rateLimitRemaining: 'Unlimited',
        recentErrors: process.env.GOOGLE_CLIENT_ID ? [] : ['GOOGLE_CLIENT_ID not set; server using signed token verification mode'],
        enabled: true
      },
      {
        id: 'apple_signin',
        name: 'Apple Sign-In Identity',
        category: 'Authentication',
        configured: Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID),
        mode: process.env.APPLE_CLIENT_ID ? 'oidc_verified' : 'dev_token_verifier',
        status: 'operational',
        lastSuccessfulRequest: iso(0),
        avgResponseMs: 155,
        rateLimitRemaining: 'Unlimited',
        recentErrors: process.env.APPLE_CLIENT_ID ? [] : ['APPLE_CLIENT_ID / APPLE_TEAM_ID not configured; server using signed token verification mode'],
        enabled: true
      }
    ];
    for (const p of seedProviders) {
      this.providers.set(p.id, p);
    }

    // Seed Management Center remote operational configs (always enabled)
    this.remoteConfigs.set('enable_ai_travel_assistant', {
      key: 'enable_ai_travel_assistant',
      value: true,
      previousValue: true,
      description: 'Controls visibility of the AI Travel Assistant across Flutter clients',
      version: 1,
      updatedBy: 'system',
      updatedAt: iso(10)
    });
    this.remoteConfigs.set('require_email_verification', {
      key: 'require_email_verification',
      value: true,
      previousValue: true,
      description: 'Enforces mandatory email verification before granting full session access',
      version: 1,
      updatedBy: 'system',
      updatedAt: iso(10)
    });
    this.remoteConfigs.set('maintenance_mode', {
      key: 'maintenance_mode',
      value: false,
      previousValue: false,
      description: 'Temporarily puts booking checkouts into maintenance read-only mode',
      version: 1,
      updatedBy: 'system',
      updatedAt: iso(10)
    });

    if (shouldSeedDemoFixtures) {
      this.supportTickets.set('tkt_101', {
        id: 'tkt_101',
        ticketNumber: 'SUP-2026-101',
        userId: 'usr_customer_001',
        customerName: 'Sarah Connor',
        customerEmail: 'traveler@travelgo.com',
        bookingReference: 'TG-849201',
        category: 'flight_change',
        priority: 'high',
        status: 'open',
        subject: 'Seat selection inquiry for Air Algerie AH1002',
        description: 'Customer requested window seat assignment for outbound Paris leg.',
        createdAt: iso(2),
        updatedAt: iso(2)
      });

      this.coupons.set('TRAVELGO30', {
        id: 'cpn_001',
        code: 'TRAVELGO30',
        discountType: 'percentage',
        discountValue: 10,
        maxUses: 500,
        currentUses: 42,
        minSpendUSD: 150,
        isActive: true,
        expiresAt: new Date(now + 60 * 86400000).toISOString(),
        createdAt: iso(15)
      });

      this.announcements.push({
        id: 'ann_001',
        title: 'Winter Travel Season & Direct Partner Rates Live',
        body: 'Verified Algerian and Mediterranean hotel partners are now active with $1.00 transparent platform fee.',
        targetAudience: 'all',
        severity: 'info',
        isPublished: true,
        publishedAt: iso(5),
        createdAt: iso(5)
      });

      this.fraudAlerts.push({
        id: 'frd_001',
        userId: 'usr_unverified_001',
        userEmail: 'lucas.moreau@example.com',
        ruleTriggered: 'REPEATED_UNVERIFIED_LOGIN_ATTEMPT',
        riskScore: 45,
        status: 'open',
        details: { attempts: 3, ip: '192.0.2.44' },
        createdAt: iso(0)
      });
    }
  }

  _loadFromDisk() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.persistPath, 'utf8'));
      for (const u of raw.users || []) this.users.set(u.id, u);
      for (const b of raw.bookings || []) this.bookings.set(b.id, b);
      for (const h of raw.hotels || []) this.hotels.set(h.id, h);
      this.flightSearchLogs = raw.flightSearchLogs || [];
      this.payments = raw.payments || [];
      for (const p of raw.providers || []) this.providers.set(p.id, p);
      for (const t of raw.supportTickets || []) this.supportTickets.set(t.id, t);
      for (const c of raw.remoteConfigs || []) this.remoteConfigs.set(c.key, c);
      for (const cp of raw.coupons || []) this.coupons.set(cp.code, cp);
      this.announcements = raw.announcements || [];
      this.fraudAlerts = raw.fraudAlerts || [];
      if (raw.platformConfig) this.platformConfig = raw.platformConfig;
    } catch {
      this._seedInitialData();
    }
  }

  save() {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = {
      users: Array.from(this.users.values()),
      bookings: Array.from(this.bookings.values()),
      hotels: Array.from(this.hotels.values()),
      flightSearchLogs: this.flightSearchLogs,
      payments: this.payments,
      providers: Array.from(this.providers.values()),
      supportTickets: Array.from(this.supportTickets.values()),
      remoteConfigs: Array.from(this.remoteConfigs.values()),
      coupons: Array.from(this.coupons.values()),
      announcements: this.announcements,
      fraudAlerts: this.fraudAlerts,
      platformConfig: this.platformConfig
    };
    fs.writeFileSync(this.persistPath, JSON.stringify(payload, null, 2), 'utf8');
  }

  async syncUser(user) {
    this.save();
    if (this.postgresAdapter?.isEnabled && user) {
      await this.postgresAdapter.upsertUser(user);
    }
  }

  async syncHotel(hotel) {
    this.save();
    if (this.postgresAdapter?.isEnabled && hotel) {
      await this.postgresAdapter.upsertHotel(hotel);
    }
  }

  async syncBooking(booking) {
    this.save();
    if (this.postgresAdapter?.isEnabled && booking) {
      await this.postgresAdapter.upsertBooking(booking);
    }
  }

  async syncSupportTicket(ticket) {
    this.save();
    if (this.postgresAdapter?.isEnabled && ticket) {
      await this.postgresAdapter.upsertSupportTicket(ticket);
    }
  }

  async deleteUserRecord(userId) {
    this.users.delete(userId);
    this.save();
    if (this.postgresAdapter?.isEnabled && userId) {
      await this.postgresAdapter.deleteUser(userId);
    }
  }

  findUserByEmail(email) {
    if (!email) return null;
    const norm = email.trim().toLowerCase();
    for (const user of this.users.values()) {
      if ((user.email || '').trim().toLowerCase() === norm) {
        return user;
      }
    }
    return null;
  }

  findUserByProviderSubject(provider, subject) {
    if (!provider || !subject) return null;
    for (const user of this.users.values()) {
      if (user.authProvider === provider && user.providerSubject === subject) {
        return user;
      }
    }
    return null;
  }

  sanitizeUser(user) {
    if (!user) return null;
    const {
      passwordHash,
      verificationCode,
      verificationToken,
      passwordResetCode,
      ...safe
    } = user;
    return safe;
  }
}
