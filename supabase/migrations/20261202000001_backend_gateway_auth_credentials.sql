-- =============================================================================
-- Migration: 20261202000001_backend_gateway_auth_credentials.sql
-- Description: Idempotent migration adding server-only auth credentials table
--              for Node.js Backend Gateway + PostgreSQL synchronization.
--              Strict RLS blocks all client/anon access (backend service role only).
-- =============================================================================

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

CREATE INDEX IF NOT EXISTS idx_auth_credentials_provider_subject
    ON public.auth_credentials(provider_subject);

DROP TRIGGER IF EXISTS set_auth_credentials_updated_at ON public.auth_credentials;
CREATE TRIGGER set_auth_credentials_updated_at
    BEFORE UPDATE ON public.auth_credentials
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

ALTER TABLE public.auth_credentials ENABLE ROW LEVEL SECURITY;

-- Strict Zero-Client-Exposure Policy: only admins / service_role may access credentials metadata
DROP POLICY IF EXISTS "auth_credentials_admin_only" ON public.auth_credentials;
CREATE POLICY "auth_credentials_admin_only" ON public.auth_credentials
    FOR ALL
    USING (public.is_admin())
    WITH CHECK (public.is_admin());
