/** Placeholder returned in place of a stored secret. */
export const SECRET_MASK = '********';

/** Config keys (at any depth) that hold credentials. */
const SECRET_KEYS = new Set(
  [
    'token',
    'apitoken',
    'accesstoken',
    'password',
    'smtp_pass',
    'apikey',
    'api_key',
    'secret',
    'clientsecret',
    'privatekey',
  ].map((k) => k.toLowerCase()),
);
/** Webhook URLs carry their credential in the path, so only the origin is shown. */
const URL_SECRET_KEYS = new Set(['webhook_url', 'webhookurl']);

const isSecretKey = (k: string) => SECRET_KEYS.has(k.toLowerCase());
const isUrlSecretKey = (k: string) => URL_SECRET_KEYS.has(k.toLowerCase());

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function maskUrl(value: string): string {
  try {
    return `${new URL(value).origin}/${SECRET_MASK}`;
  } catch {
    return SECRET_MASK;
  }
}

/**
 * Deep copy of an integration or notification config with every credential
 * replaced by a mask, so it is safe to return to any project member.
 */
export function redactConfig(config: unknown): Record<string, unknown> {
  if (!isPlainObject(config)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (
      isSecretKey(key) &&
      value !== undefined &&
      value !== null &&
      value !== ''
    ) {
      out[key] = SECRET_MASK;
    } else if (isUrlSecretKey(key) && typeof value === 'string' && value) {
      out[key] = maskUrl(value);
    } else if (isPlainObject(value)) {
      out[key] = redactConfig(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function isMaskedValue(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    (value === SECRET_MASK || value.endsWith(`/${SECRET_MASK}`))
  );
}

/**
 * Returns the new config to store for an update. The update replaces the
 * stored config as before, except that a secret sent back in its masked form
 * keeps its stored value, so clients that round-trip a redacted config don't
 * overwrite real credentials with the mask.
 */
export function mergeConfig(
  stored: unknown,
  update: Record<string, unknown>,
): Record<string, unknown> {
  const prev: Record<string, unknown> = isPlainObject(stored) ? stored : {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(update)) {
    if (isMaskedValue(value) && (isSecretKey(key) || isUrlSecretKey(key))) {
      if (key in prev) out[key] = prev[key];
      continue;
    }
    out[key] = isPlainObject(value) ? mergeConfig(prev[key], value) : value;
  }
  return out;
}

export function redactConfigOf<T extends { config: unknown }>(row: T): T {
  return { ...row, config: redactConfig(row.config) };
}
