import { promises as dns } from 'dns';

/** Resolves every address for a hostname. Split out so tests can mock DNS. */
export async function lookupAllAddresses(hostname: string): Promise<string[]> {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => r.address);
}
