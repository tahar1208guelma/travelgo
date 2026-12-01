-- =============================================================================
-- Migration: 20261130000001_add_super_admin_and_email_verification.sql
-- Description: Idempotent migration adding super_admin role, email verification,
--              account statuses, OAuth provider tracking, and RBAC policies.
-- Platform: TravelGo Production Database (PostgreSQL / Supabase)
-- =============================================================================

-- 1. Extend user_role enum with 'super_admin' idempotently
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_enum 
        WHERE enumtypid = 'user_role'::regtype AND enumlabel = 'super_admin'
    ) THEN
        ALTER TYPE user_role ADD VALUE 'super_admin';
    END IF;
END $$;

-- 2. Create account_status enum idempotently
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'account_status') THEN
        CREATE TYPE account_status AS ENUM ('unverified', 'active', 'suspended', 'deactivated');
    END IF;
END $$;

-- 3. Create auth_provider enum idempotently
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auth_provider_type') THEN
        CREATE TYPE auth_provider_type AS ENUM ('email', 'google', 'apple', 'phone', 'guest');
    END IF;
END $$;

-- 4. Alter public.profiles table with verification and account status columns
ALTER TABLE public.profiles 
    ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS account_status account_status NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS auth_provider auth_provider_type NOT NULL DEFAULT 'email',
    ADD COLUMN IF NOT EXISTS verification_code VARCHAR(12),
    ADD COLUMN IF NOT EXISTS verification_token TEXT,
    ADD COLUMN IF NOT EXISTS verification_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS password_reset_code VARCHAR(12),
    ADD COLUMN IF NOT EXISTS password_reset_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

-- Indexes for performance & security
CREATE INDEX IF NOT EXISTS idx_profiles_account_status ON public.profiles(account_status);
CREATE INDEX IF NOT EXISTS idx_profiles_verification_token ON public.profiles(verification_token);
CREATE INDEX IF NOT EXISTS idx_profiles_is_email_verified ON public.profiles(is_email_verified);

-- 5. Updated Security Helper Functions
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'super_admin'::user_role
    );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND (role = 'admin'::user_role OR role = 'super_admin'::user_role)
    );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 6. Updated handle_new_user trigger function
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    assigned_role user_role := 'user'::user_role;
    assigned_status account_status := 'unverified'::account_status;
    is_verified BOOLEAN := false;
    prov auth_provider_type := 'email'::auth_provider_type;
BEGIN
    -- Check for OAuth provider (Google / Apple confirm email verification)
    IF (NEW.raw_user_meta_data->>'provider') = 'google' THEN
        prov := 'google'::auth_provider_type;
        is_verified := true;
        assigned_status := 'active'::account_status;
    ELSIF (NEW.raw_user_meta_data->>'provider') = 'apple' THEN
        prov := 'apple'::auth_provider_type;
        is_verified := true;
        assigned_status := 'active'::account_status;
    ELSIF (NEW.raw_user_meta_data->>'provider') = 'phone' THEN
        prov := 'phone'::auth_provider_type;
        is_verified := true;
        assigned_status := 'active'::account_status;
    ELSIF COALESCE((NEW.raw_user_meta_data->>'is_guest')::boolean, false) = true THEN
        prov := 'guest'::auth_provider_type;
        is_verified := true;
        assigned_status := 'active'::account_status;
    END IF;

    -- Strict Security Rule: Public registration can NEVER self-grant 'admin' or 'super_admin'
    IF (NEW.raw_user_meta_data->>'role') = 'partner' OR (NEW.raw_user_meta_data->>'role') = 'hotel_owner' THEN
        assigned_role := 'partner'::user_role;
    END IF;

    INSERT INTO public.profiles (
        id,
        name,
        email,
        role,
        account_status,
        is_email_verified,
        auth_provider,
        is_guest,
        preferred_language,
        preferred_currency,
        phone_number
    ) VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.email, ''),
        assigned_role,
        assigned_status,
        is_verified,
        prov,
        COALESCE((NEW.raw_user_meta_data->>'is_guest')::boolean, false),
        COALESCE(NEW.raw_user_meta_data->>'preferred_language', 'en'),
        COALESCE(NEW.raw_user_meta_data->>'preferred_currency', 'USD'),
        NEW.raw_user_meta_data->>'phone_number'
    )
    ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        email = EXCLUDED.email,
        updated_at = now();

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7. Update RLS Policies
DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
    FOR UPDATE
    USING (
        auth.uid() = id OR public.is_admin()
    )
    WITH CHECK (
        -- Regular users cannot promote themselves or modify roles/status
        (
            role = (SELECT role FROM public.profiles WHERE id = auth.uid()) 
            AND account_status = (SELECT account_status FROM public.profiles WHERE id = auth.uid())
        ) 
        OR public.is_admin()
    );
