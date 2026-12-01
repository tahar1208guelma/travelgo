-- =============================================================================
-- Migration: 20261201000001_admin_portal_management_center.sql
-- Description: Idempotent migration for TRAVEL GO Admin Portal & Management
--              Center tables (Support Tickets, Remote Config, Coupons, Fraud
--              Alerts, Announcements, Provider Health Snapshots).
-- =============================================================================

-- 1. Support Tickets & Complaints
CREATE TABLE IF NOT EXISTS public.support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number TEXT UNIQUE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT 'general',
    priority TEXT NOT NULL DEFAULT 'normal',
    status TEXT NOT NULL DEFAULT 'open',
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    assigned_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Remote Configuration & Feature Flags (Auditable with Rollback)
CREATE TABLE IF NOT EXISTS public.remote_configs (
    key TEXT PRIMARY KEY,
    value_json JSONB NOT NULL,
    previous_value_json JSONB,
    description TEXT,
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    version INTEGER NOT NULL DEFAULT 1,
    updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Promotions & Discount Coupons
CREATE TABLE IF NOT EXISTS public.promo_coupons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE NOT NULL,
    discount_type TEXT NOT NULL DEFAULT 'percentage',
    discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value >= 0),
    max_uses INTEGER,
    current_uses INTEGER NOT NULL DEFAULT 0,
    min_spend_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    expires_at TIMESTAMPTZ,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Platform Announcements & Notifications
CREATE TABLE IF NOT EXISTS public.platform_announcements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    target_audience TEXT NOT NULL DEFAULT 'all',
    severity TEXT NOT NULL DEFAULT 'info',
    is_published BOOLEAN NOT NULL DEFAULT false,
    published_at TIMESTAMPTZ,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Fraud & Suspicious Activity Alerts
CREATE TABLE IF NOT EXISTS public.fraud_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    rule_triggered TEXT NOT NULL,
    risk_score INTEGER NOT NULL DEFAULT 50 CHECK (risk_score >= 0 AND risk_score <= 100),
    status TEXT NOT NULL DEFAULT 'open',
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ
);

-- 6. API Provider Health Snapshots
CREATE TABLE IF NOT EXISTS public.provider_health_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'healthy',
    response_time_ms INTEGER,
    error_message TEXT,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable Row Level Security on all new tables
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remote_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fraud_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_health_snapshots ENABLE ROW LEVEL SECURITY;

-- Strict Policies: Admin access only (customers may view their own tickets & published announcements)
DROP POLICY IF EXISTS "support_tickets_user_or_admin" ON public.support_tickets;
CREATE POLICY "support_tickets_user_or_admin" ON public.support_tickets
    FOR ALL USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "remote_configs_admin_only" ON public.remote_configs;
CREATE POLICY "remote_configs_admin_only" ON public.remote_configs
    FOR ALL USING (public.is_admin());

DROP POLICY IF EXISTS "promo_coupons_admin_only" ON public.promo_coupons;
CREATE POLICY "promo_coupons_admin_only" ON public.promo_coupons
    FOR ALL USING (public.is_admin());

DROP POLICY IF EXISTS "announcements_read_published_or_admin" ON public.platform_announcements;
CREATE POLICY "announcements_read_published_or_admin" ON public.platform_announcements
    FOR SELECT USING (is_published = true OR public.is_admin());

DROP POLICY IF EXISTS "announcements_write_admin_only" ON public.platform_announcements;
CREATE POLICY "announcements_write_admin_only" ON public.platform_announcements
    FOR ALL USING (public.is_admin());

DROP POLICY IF EXISTS "fraud_alerts_admin_only" ON public.fraud_alerts;
CREATE POLICY "fraud_alerts_admin_only" ON public.fraud_alerts
    FOR ALL USING (public.is_admin());

DROP POLICY IF EXISTS "provider_health_admin_only" ON public.provider_health_snapshots;
CREATE POLICY "provider_health_admin_only" ON public.provider_health_snapshots
    FOR ALL USING (public.is_admin());
