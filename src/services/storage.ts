import { supabase } from '../lib/supabase';

export type StorageBucket = 'news-images' | 'event-images' | 'member-photos' | 'board-photos' | 'project-images';

const SIGNED_URL_TTL_SEC = 3600;

/** Stored value may be a raw object path or legacy public/signed URL. */
export function extractStorageObjectPath(bucket: StorageBucket, stored: string): string {
  const trimmed = stored.trim();
  if (!trimmed.includes('://')) {
    return trimmed.replace(/^\/+/, '');
  }

  try {
    const { pathname } = new URL(trimmed);
    const patterns = [
      `/storage/v1/object/public/${bucket}/`,
      `/storage/v1/object/sign/${bucket}/`,
      `/storage/v1/object/authenticated/${bucket}/`,
    ];
    for (const marker of patterns) {
      const idx = pathname.indexOf(marker);
      if (idx !== -1) {
        const raw = pathname.slice(idx + marker.length);
        return decodeURIComponent(raw.split('/').map(decodeURIComponent).join('/'));
      }
    }
  } catch {
    /* fall through */
  }

  return trimmed.replace(/^\/+/, '');
}

export async function uploadCmsImage(
  bucket: StorageBucket,
  file: File,
  folderId: string,
): Promise<{ url?: string; error?: string }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const path = `${folderId}/${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(path, file, { upsert: true, contentType: file.type });

  if (uploadError) return { error: uploadError.message };

  if (bucket === 'member-photos') {
    return { url: path };
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl };
}

export async function resolveCmsImageDisplayUrl(
  bucket: StorageBucket,
  stored: string | null,
  expiresIn = SIGNED_URL_TTL_SEC,
): Promise<string | null> {
  if (!stored) return null;

  if (bucket === 'member-photos') {
    const path = extractStorageObjectPath(bucket, stored);
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  if (stored.includes('://')) return stored;
  const path = extractStorageObjectPath(bucket, stored);
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

export async function removeCmsImage(
  bucket: StorageBucket,
  stored: string,
): Promise<{ error?: string }> {
  const path = extractStorageObjectPath(bucket, stored);
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) return { error: error.message };
  return {};
}