/**
 * SSRF protection for integration outbound requests.
 * Blocks localhost, private IP ranges, link-local, and cloud metadata endpoints.
 *
 * Env override: ALLOW_INTERNAL_INTEGRATION_URLS=true
 */

import { Logger } from '@nestjs/common';
import { isIP } from 'net';
import { lookupAllAddresses } from './dns-lookup';

const logger = new Logger('SsrfGuard');

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '0.0.0.0',
  '[::]',
  '[::1]',
]);

const METADATA_IPS = new Set([
  '169.254.169.254', // AWS/GCP/Azure metadata
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b, c, d] = parts;

  // 10.0.0.0/8
  if (a === 10) return true;
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true;
  // 127.0.0.0/8
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local)
  if (a === 169 && b === 254) return true;
  // 0.0.0.0/8
  if (a === 0) return true;
  // 100.64.0.0/10 (carrier-grade NAT, also used by some cloud internals)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved (incl. broadcast)
  if (a >= 224) return true;

  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  // IPv4-mapped (::ffff:127.0.0.1) — judge by the embedded IPv4 address
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPrivateIPv4(mapped[1]);
  // loopback
  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
  // fe80::/10 link-local
  if (lower.startsWith('fe')) {
    const hex = parseInt(lower.slice(2, 4), 16);
    if ((hex & 0b11000000) === 0b10000000) return true;
  }
  // fc00::/7 unique local
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // ::/128 unspecified
  if (lower === '::' || lower === '0:0:0:0:0:0:0:0') return true;

  return false;
}

export function isUrlAllowed(url: string): boolean {
  if (process.env.ALLOW_INTERNAL_INTEGRATION_URLS === 'true') {
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    logger.warn(`SSRF blocked non-HTTP(S) protocol: ${protocol}`);
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();

  if (BLOCKED_HOSTNAMES.has(hostname)) {
    logger.warn(`SSRF blocked hostname: ${hostname}`);
    return false;
  }

  if (METADATA_IPS.has(hostname)) {
    logger.warn(`SSRF blocked metadata IP: ${hostname}`);
    return false;
  }

  if (isPrivateIPv4(hostname) || isPrivateIPv6(hostname)) {
    logger.warn(`SSRF blocked private IP: ${hostname}`);
    return false;
  }

  return true;
}

/** True for loopback, private, link-local, CGNAT, multicast/reserved and metadata addresses. */
export function isPrivateAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, '');
  if (METADATA_IPS.has(bare)) return true;
  const family = isIP(bare);
  if (family === 4) return isPrivateIPv4(bare);
  if (family === 6) return isPrivateIPv6(bare);
  return false;
}

/**
 * Checks that a hostname (or IP literal) only resolves to public addresses.
 * Catches names that point inside the network — Docker service names such as
 * `redis` or `postgres`, internal DNS, or public names aliased to 127.0.0.1 —
 * which the string-only check in isUrlAllowed cannot see. Fails closed when
 * the name does not resolve.
 */
export async function isHostAllowed(hostname: string): Promise<boolean> {
  if (process.env.ALLOW_INTERNAL_INTEGRATION_URLS === 'true') {
    return true;
  }
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    logger.warn(`SSRF blocked hostname: ${host}`);
    return false;
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) {
      logger.warn(`SSRF blocked private IP: ${host}`);
      return false;
    }
    return true;
  }
  let addresses: string[];
  try {
    addresses = await lookupAllAddresses(host);
  } catch {
    logger.warn(`SSRF blocked unresolvable hostname: ${host}`);
    return false;
  }
  const blocked = addresses.find((a) => isPrivateAddress(a));
  if (addresses.length === 0 || blocked) {
    logger.warn(
      `SSRF blocked hostname ${host} resolving to ${blocked ?? 'nothing'}`,
    );
    return false;
  }
  return true;
}

/** isUrlAllowed plus a DNS check that the host resolves only to public addresses. */
export async function isUrlAllowedResolved(url: string): Promise<boolean> {
  if (!isUrlAllowed(url)) return false;
  if (process.env.ALLOW_INTERNAL_INTEGRATION_URLS === 'true') return true;
  return isHostAllowed(new URL(url).hostname);
}
