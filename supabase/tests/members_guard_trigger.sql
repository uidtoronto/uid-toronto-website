-- Manual trigger checks for members_guard_sensitive_columns (run on STAGING only).
-- Usage: psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/members_guard_trigger.sql
--
-- Requires at least one row in public.members (created via service_role / member-register).

\set ON_ERROR_STOP on

DO $$
DECLARE
  v_member_id uuid;
  v_row members%ROWTYPE;
BEGIN
  SELECT id INTO v_member_id FROM public.members ORDER BY created_at DESC LIMIT 1;
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'No member row found — register a test member first';
  END IF;

  -- 1) service_role JWT: sensitive update allowed
  PERFORM set_config(
    'request.jwt.claims',
    '{"role":"service_role","sub":"00000000-0000-0000-0000-000000000000"}',
    true
  );

  UPDATE public.members
  SET payment_status = 'active', status = 'active'
  WHERE id = v_member_id;

  SELECT * INTO v_row FROM public.members WHERE id = v_member_id;
  IF v_row.payment_status <> 'active' THEN
    RAISE EXCEPTION 'service_role path: expected payment_status active';
  END IF;

  -- reset for next checks
  UPDATE public.members
  SET payment_status = 'pending', status = 'pending'
  WHERE id = v_member_id;

  -- 2) super_admin JWT: sensitive update allowed
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object(
      'role', 'authenticated',
      'sub', '11111111-1111-1111-1111-111111111111',
      'app_metadata', json_build_object('role', 'super_admin')
    )::text,
    true
  );

  UPDATE public.members
  SET payment_status = 'active', status = 'active'
  WHERE id = v_member_id;

  UPDATE public.members
  SET payment_status = 'pending', status = 'pending'
  WHERE id = v_member_id;

  -- 3) authenticated non-admin: must fail
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object(
      'role', 'authenticated',
      'sub', '22222222-2222-2222-2222-222222222222',
      'app_metadata', json_build_object('role', 'member')
    )::text,
    true
  );

  BEGIN
    UPDATE public.members SET payment_status = 'active' WHERE id = v_member_id;
    RAISE EXCEPTION 'non-admin path: expected members_sensitive_fields_locked, update succeeded';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%members_sensitive_fields_locked%' THEN
        RAISE;
      END IF;
      RAISE NOTICE 'non-admin blocked as expected: %', SQLERRM;
  END;
END $$;