-- Super-admin RLS checks require MFA (authenticator assurance level 2).

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin',
    false
  )
  AND COALESCE(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;