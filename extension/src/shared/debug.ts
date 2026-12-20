// Verbose extension logging, off by default.
//
// Content scripts run inside the customer's page, so anything they log shows
// up in that page's DevTools (and is recorded by our own console tracker).
// Build with BI_DEBUG=1 (`BI_DEBUG=1 npm run build`) to turn these logs on.

declare const __BI_DEBUG__: boolean | undefined;

export const DEBUG: boolean = typeof __BI_DEBUG__ !== 'undefined' && __BI_DEBUG__ === true;

export function debugLog(...args: unknown[]): void {
  if (DEBUG) console.log(...args);
}
