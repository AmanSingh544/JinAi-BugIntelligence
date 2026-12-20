import { isUrlAllowed, isUrlAllowedResolved } from '../security/ssrf.guard';

export function assertSafeExternalUrl(url: string): void {
  if (!isUrlAllowed(url)) {
    throw new Error(`URL blocked by external URL policy: ${url}`);
  }
}

/** Like assertSafeExternalUrl, but also rejects hosts that resolve to private addresses. */
export async function assertSafeExternalUrlResolved(url: string): Promise<void> {
  if (!(await isUrlAllowedResolved(url))) {
    throw new Error(`URL blocked by external URL policy: ${url}`);
  }
}
