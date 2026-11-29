export type SafeUrlOptions = {
  allowMailto?: boolean;
  allowTel?: boolean;
};

/** Allow only https URLs, plus optional mailto:/tel: schemes. */
export function safeUrl(value: string | null | undefined, options: SafeUrlOptions = {}): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol === 'https:') {
    return parsed.href;
  }

  if (options.allowMailto && parsed.protocol === 'mailto:') {
    return parsed.href;
  }

  if (options.allowTel && parsed.protocol === 'tel:') {
    return parsed.href;
  }

  return null;
}

export function safeHttpsUrl(value: string | null | undefined): string | null {
  return safeUrl(value);
}

/** Sanitize nullable https URL fields on CMS payloads before save. */
export function sanitizeHttpsFields<T extends Record<string, unknown>>(
  payload: T,
  keys: (keyof T)[],
): T {
  const next = { ...payload };
  for (const key of keys) {
    const raw = next[key];
    if (typeof raw === 'string') {
      (next as Record<string, unknown>)[key as string] = safeHttpsUrl(raw);
    } else if (raw === '' || raw === undefined) {
      (next as Record<string, unknown>)[key as string] = null;
    }
  }
  return next;
}

export function safeExternalLinkProps(href: string | null): { href: string; target: '_blank'; rel: 'noopener noreferrer' } | null {
  const url = safeHttpsUrl(href);
  if (!url) return null;
  return { href: url, target: '_blank', rel: 'noopener noreferrer' };
}