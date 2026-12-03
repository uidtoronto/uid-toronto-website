import { assertEquals } from 'jsr:@std/assert@1';
import { isAllowedReturnUrlHostname, validateReturnUrl } from './returnUrl.ts';

const SITE = 'uidtoronto';

Deno.test('rejects uid-evil.netlify.app', () => {
  assertEquals(isAllowedReturnUrlHostname('uid-evil.netlify.app', SITE), false);
  assertEquals(validateReturnUrlWithSite('https://uid-evil.netlify.app/ok', SITE), 'return_url host not allowed');
});

Deno.test('rejects x--evil.netlify.app', () => {
  assertEquals(isAllowedReturnUrlHostname('x--evil.netlify.app', SITE), false);
  assertEquals(
    validateReturnUrlWithSite('https://deploy-preview-99--evil.netlify.app/', SITE),
    'return_url host not allowed',
  );
});

Deno.test('rejects uidtoronto.ca.evil.com', () => {
  assertEquals(isAllowedReturnUrlHostname('uidtoronto.ca.evil.com', SITE), false);
  assertEquals(
    validateReturnUrlWithSite('https://uidtoronto.ca.evil.com/callback', SITE),
    'return_url host not allowed',
  );
});

Deno.test('rejects http (non-https)', () => {
  assertEquals(validateReturnUrlWithSite('http://uidtoronto.ca/callback', SITE), 'return_url must use https');
});

Deno.test('rejects javascript:', () => {
  assertEquals(validateReturnUrlWithSite('javascript:alert(1)', SITE), 'return_url must use https');
});

Deno.test('allows production hosts', () => {
  assertEquals(validateReturnUrlWithSite('https://uidtoronto.ca/membership/payment', SITE), null);
  assertEquals(validateReturnUrlWithSite('https://www.uidtoronto.ca/donate', SITE), null);
});

Deno.test('allows exact Netlify site and deploy preview', () => {
  assertEquals(validateReturnUrlWithSite(`https://${SITE}.netlify.app/`, SITE), null);
  assertEquals(
    validateReturnUrlWithSite(`https://deploy-preview-42--${SITE}.netlify.app/`, SITE),
    null,
  );
});

/** Exercise full parse path without relying on Deno.env in unit tests. */
function validateReturnUrlWithSite(returnUrl: string, netlifySite: string): string | null {
  if (typeof returnUrl !== 'string' || returnUrl.length > 2048) {
    return 'return_url invalid';
  }
  let parsed: URL;
  try {
    parsed = new URL(returnUrl);
  } catch {
    return 'return_url invalid';
  }
  if (parsed.protocol !== 'https:') {
    return 'return_url must use https';
  }
  if (!isAllowedReturnUrlHostname(parsed.hostname, netlifySite)) {
    return 'return_url host not allowed';
  }
  return null;
}