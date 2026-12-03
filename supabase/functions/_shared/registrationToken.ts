const REGISTRATION_TOKEN_TTL_SEC = 60 * 60;

function getSecret(): string | null {
  const secret = Deno.env.get('REGISTRATION_CHECKOUT_SECRET');
  return secret && secret.length >= 16 ? secret : null;
}

async function hmacSign(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Issue token valid ~1 hour for guest checkout binding. */
export async function createRegistrationToken(memberId: string): Promise<{ token: string; expires_at: string } | null> {
  const secret = getSecret();
  if (!secret) {
    console.error('registration_token: REGISTRATION_CHECKOUT_SECRET not configured');
    return null;
  }

  const exp = Math.floor(Date.now() / 1000) + REGISTRATION_TOKEN_TTL_SEC;
  const message = `${memberId}.${exp}`;
  const sig = await hmacSign(message, secret);
  const token = `${exp}.${sig}`;
  return { token, expires_at: new Date(exp * 1000).toISOString() };
}

export async function verifyRegistrationToken(memberId: string, token: string): Promise<boolean> {
  const secret = getSecret();
  if (!secret || typeof token !== 'string') return false;

  const dot = token.indexOf('.');
  if (dot < 1) return false;

  const exp = Number.parseInt(token.slice(0, dot), 10);
  const sig = token.slice(dot + 1);
  if (!Number.isFinite(exp) || !sig) return false;

  if (exp < Math.floor(Date.now() / 1000)) return false;

  const message = `${memberId}.${exp}`;
  const expected = await hmacSign(message, secret);
  return sig === expected;
}