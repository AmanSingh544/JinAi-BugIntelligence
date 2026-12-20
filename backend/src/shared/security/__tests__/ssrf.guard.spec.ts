import { isUrlAllowed } from '../ssrf.guard';

describe('isUrlAllowed', () => {
  it('allows public HTTPS URLs', () => {
    expect(isUrlAllowed('https://example.com/api')).toBe(true);
    expect(isUrlAllowed('https://api.github.com')).toBe(true);
  });

  it('blocks localhost', () => {
    expect(isUrlAllowed('http://localhost:3000')).toBe(false);
    expect(isUrlAllowed('http://127.0.0.1')).toBe(false);
  });

  it('blocks private IPv4', () => {
    expect(isUrlAllowed('http://10.0.0.1')).toBe(false);
    expect(isUrlAllowed('http://192.168.1.1')).toBe(false);
    expect(isUrlAllowed('http://172.16.0.1')).toBe(false);
  });

  it('blocks metadata IP', () => {
    expect(isUrlAllowed('http://169.254.169.254/latest/meta-data')).toBe(false);
  });

  it('blocks non-HTTP protocols', () => {
    expect(isUrlAllowed('ftp://example.com')).toBe(false);
    expect(isUrlAllowed('file:///etc/passwd')).toBe(false);
  });
});

jest.mock('../dns-lookup', () => ({ lookupAllAddresses: jest.fn() }));
import { lookupAllAddresses } from '../dns-lookup';
import { isHostAllowed, isPrivateAddress, isUrlAllowedResolved } from '../ssrf.guard';

const lookup = lookupAllAddresses as jest.Mock;

describe('isPrivateAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', '::ffff:127.0.0.1', '224.0.0.1'])(
    'treats %s as private',
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(['8.8.8.8', '198.51.100.7', '2606:4700::1111'])('treats %s as public', (ip) =>
    expect(isPrivateAddress(ip)).toBe(false),
  );
});

describe('isHostAllowed / isUrlAllowedResolved', () => {
  beforeEach(() => lookup.mockReset());

  it('blocks a Docker service name that resolves inside the network', async () => {
    lookup.mockResolvedValue(['172.18.0.3']);
    expect(await isHostAllowed('redis')).toBe(false);
    expect(await isUrlAllowedResolved('http://postgres:5432/')).toBe(false);
  });

  it('blocks a public-looking name aliased to loopback', async () => {
    lookup.mockResolvedValue(['127.0.0.1']);
    expect(await isUrlAllowedResolved('https://evil.example.com/hook')).toBe(false);
  });

  it('blocks when any resolved address is private', async () => {
    lookup.mockResolvedValue(['93.184.216.34', '10.0.0.8']);
    expect(await isHostAllowed('mixed.example.com')).toBe(false);
  });

  it('blocks unresolvable names (fail closed)', async () => {
    lookup.mockRejectedValue(Object.assign(new Error('nope'), { code: 'ENOTFOUND' }));
    expect(await isHostAllowed('does-not-exist.invalid')).toBe(false);
  });

  it('allows hosts that resolve only to public addresses', async () => {
    lookup.mockResolvedValue(['52.1.2.3']);
    expect(await isUrlAllowedResolved('https://hooks.slack.com/services/x')).toBe(true);
  });

  it('checks IP literals without DNS', async () => {
    expect(await isHostAllowed('10.0.0.1')).toBe(false);
    expect(await isHostAllowed('8.8.8.8')).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
  });
});
