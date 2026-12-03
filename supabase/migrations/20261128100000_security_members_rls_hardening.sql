-- Security: lock down members/family_members inserts; guard sensitive member columns; webhook idempotency.

-- ── RLS: no direct client inserts (member-register uses service_role) ──
DROP POLICY IF EXISTS "members_insert" ON public.members;
DROP POLICY IF EXISTS "family_members_insert" ON public.family_members;

-- ── Guard payment / Stripe / auth linkage on members ──
CREATE OR REPLACE FUNCTION public.members_guard_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  jwt_role text;
BEGIN
  jwt_role := coalesce(current_setting('request.jwt.claim.role', true), '');

  IF jwt_role = 'service_role' OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.payment_status, 'pending') IS DISTINCT FROM 'pending'
       OR coalesce(NEW.status, 'pending') IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'members_sensitive_fields_locked' USING ERRCODE = '42501';
    END IF;
    IF NEW.stripe_session_id IS NOT NULL
       OR NEW.stripe_customer_id IS NOT NULL
       OR NEW.auth_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'members_sensitive_fields_locked' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.payment_status IS DISTINCT FROM OLD.payment_status
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.stripe_session_id IS DISTINCT FROM OLD.stripe_session_id
       OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
      RAISE EXCEPTION 'members_sensitive_fields_locked' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS members_guard_sensitive_columns ON public.members;
CREATE TRIGGER members_guard_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.members_guard_sensitive_columns();

-- ── Restore search_path hardening on set_updated_at ──
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ── Stripe webhook idempotency (service_role only via bypass RLS) ──
CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id text PRIMARY KEY,
  event_type text,
  processed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.stripe_webhook_events FROM anon, authenticated;