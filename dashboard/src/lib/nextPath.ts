export const NEXT_PATH_KEY = 'post-login-next';

/**
 * Returns the path to continue to after signing in, or null. Only paths on this
 * site are allowed ("/invite?token=..."), never "//evil.com" or "https://...",
 * so the parameter can't be used to send people to another website.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  // No backslashes or control characters (browsers treat some as "/" or strip them).
  if ([...raw].some((c) => c === '\\' || c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  if (raw.startsWith('/login')) return null;
  return raw;
}
