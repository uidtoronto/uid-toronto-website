-- member-photos: private bucket; super-admin read/write only (no public anon listing).

UPDATE storage.buckets
SET public = false
WHERE id = 'member-photos';

DROP POLICY IF EXISTS "cms_public_read_members" ON storage.objects;

DROP POLICY IF EXISTS "cms_admin_write_members" ON storage.objects;

CREATE POLICY "member_photos_admin_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'member-photos' AND public.is_super_admin());

CREATE POLICY "member_photos_admin_write" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'member-photos' AND public.is_super_admin());

CREATE POLICY "member_photos_admin_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'member-photos' AND public.is_super_admin())
  WITH CHECK (bucket_id = 'member-photos' AND public.is_super_admin());

CREATE POLICY "member_photos_admin_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'member-photos' AND public.is_super_admin());