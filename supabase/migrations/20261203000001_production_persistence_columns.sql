-- =============================================================================
-- Migration: 20261203000001_production_persistence_columns.sql
-- Description: Additive non-destructive columns for partner hotel rates and
--              customer contact/support ticket metadata persistence.
-- =============================================================================

ALTER TABLE IF EXISTS public.hotels
    ADD COLUMN IF NOT EXISTS base_rate_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS room_types_count INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS public.support_tickets
    ADD COLUMN IF NOT EXISTS customer_name TEXT,
    ADD COLUMN IF NOT EXISTS customer_email TEXT,
    ADD COLUMN IF NOT EXISTS booking_reference TEXT;
