-- Fix role detection in members_guard_sensitive_columns (PostgREST + service_role use auth.role()).

CREATE OR REPLACE FUNCTION public.members_guard_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.role() = 'service_role' OR public.is_super_admin() THEN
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