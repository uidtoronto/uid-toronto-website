import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4';

/**
 * Replaces an earlier in-memory Map limiter (per Edge isolate, bypassable across instances).
 * Limits are stored in `edge_rate_limit_hits` (service_role only) so all isolates share counts.
 */

const WINDOW_MS = 60_000;
const RETENTION_MS = 2 * 60 * 60 * 1000;

/**
 * Client IP for rate limiting on Supabase Edge Functions.
 *
 * 1. `cf-connecting-ip` — set or validated by Supabase/Cloudflare ingress; client-supplied
 *    values are rejected before the function runs (do not use the leftmost `x-forwarded-for`
 *    entry, which can be attacker-controlled).
 * 2. Otherwise the rightmost `x-forwarded-for` hop (nearest the platform edge on the
 *    appended chain), not the leftmost client-spoofable value.
 */
export function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip')?.trim();
  if (cf) {
    return cf;
  }

  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff.split(',').map((part) => part.trim()).filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1]!;
    }
  }

  return 'unknown';
}

/**
 * Increment a hit in Postgres and return whether the request is within limit.
 * Uses sliding window via rows in `edge_rate_limit_hits` (service_role only).
 */
export async function rateLimitAllow(
  supabase: SupabaseClient,
  bucketKey: string,
  max: number,
  windowMs: number = WINDOW_MS,
): Promise<boolean> {
  const since = new Date(Date.now() - windowMs).toISOString();

  const { count, error: countError } = await supabase
    .from('edge_rate_limit_hits')
    .select('id', { count: 'exact', head: true })
    .eq('bucket_key', bucketKey)
    .gte('created_at', since);

  if (countError) {
    console.error('rate_limit count_failed', { code: countError.code });
    return true;
  }

  if ((count ?? 0) >= max) {
    return false;
  }

  const { error: insertError } = await supabase.from('edge_rate_limit_hits').insert({ bucket_key: bucketKey });

  if (insertError) {
    console.error('rate_limit insert_failed', { code: insertError.code });
    return true;
  }

  const pruneBefore = new Date(Date.now() - RETENTION_MS).toISOString();
  void supabase.from('edge_rate_limit_hits').delete().lt('created_at', pruneBefore);

  return true;
}

export async function rateLimitVerifyPayment(
  supabase: SupabaseClient,
  ip: string,
  memberId: string,
): Promise<boolean> {
  const ipOk = await rateLimitAllow(supabase, `verify-payment:ip:${ip}`, 30);
  if (!ipOk) return false;
  const memberOk = await rateLimitAllow(supabase, `verify-payment:member:${memberId}`, 20);
  return memberOk;
}

export async function rateLimitMemberRegister(supabase: SupabaseClient, ip: string): Promise<boolean> {
  return rateLimitAllow(supabase, `member-register:ip:${ip}`, 15);
}