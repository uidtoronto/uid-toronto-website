/**
 * Allowed return_url hosts:
 * - uidtoronto.ca / www.uidtoronto.ca
 * - {NETLIFY_SITE_NAME}.netlify.app
 * - deploy-preview-{n}--{NETLIFY_SITE_NAME}.netlify.app
 *
 * Hostname is compared exactly (lowercased) after `new URL()` parsing.
 */

function netlifySiteFromEnv(): string | null {
  const raw = Deno.env.get('NETLIFY_SITE_NAME')?.trim().toLowerCase();
  if (!raw || !/^[a-z0-9-]+$/.test(raw)) return null;
  return raw;
}

export function isAllowedReturnUrlHostname(host: string, netlifySite: string | null): boolean {
  const hostname = host.toLowerCase();

  if (hostname === 'uidtoronto.ca' || hostname === 'www.uidtoronto.ca') {
    return true;
  }

  if (!netlifySite) {
    return false;
  }

  if (hostname === `${netlifySite}.netlify.app`) {
    return true;
  }

  const escaped = netlifySite.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const deployPreview = new RegExp(`^deploy-preview-[0-9]+--${escaped}\\.netlify\\.app$`, 'i');
  if (deployPreview.test(hostname)) {
    return true;
  }

  return false;
}

export function validateReturnUrl(returnUrl: string): string | null {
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

  if (!isAllowedReturnUrlHostname(parsed.hostname, netlifySiteFromEnv())) {
    return 'return_url host not allowed';
  }

  return null;
}