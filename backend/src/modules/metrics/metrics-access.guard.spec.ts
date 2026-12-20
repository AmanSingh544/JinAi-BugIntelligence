import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { MetricsAccessGuard } from './metrics-access.guard';

function ctx(req: {
  headers?: Record<string, string>;
  remoteAddress?: string;
}) {
  const request = {
    headers: req.headers ?? {},
    socket: { remoteAddress: req.remoteAddress },
  };
  return { switchToHttp: () => ({ getRequest: () => request }) } as any;
}

function guard(token?: string) {
  return new MetricsAccessGuard({
    get: (k: string) => (k === 'METRICS_TOKEN' ? token : undefined),
  } as any);
}

describe('MetricsAccessGuard', () => {
  describe('without METRICS_TOKEN', () => {
    it.each([
      '127.0.0.1',
      '::1',
      '::ffff:127.0.0.1',
      '172.18.0.5',
      '::ffff:10.0.0.7',
    ])('allows a direct request from %s', (ip) => {
      expect(guard().canActivate(ctx({ remoteAddress: ip }))).toBe(true);
    });

    it('refuses a public address', () => {
      expect(() =>
        guard().canActivate(ctx({ remoteAddress: '203.0.113.9' })),
      ).toThrow(ForbiddenException);
    });

    it('refuses requests that came through a proxy, even from a private hop', () => {
      expect(() =>
        guard().canActivate(
          ctx({
            remoteAddress: '172.18.0.2',
            headers: { 'x-forwarded-for': '203.0.113.9' },
          }),
        ),
      ).toThrow(ForbiddenException);
      expect(() =>
        guard().canActivate(
          ctx({
            remoteAddress: '10.0.0.2',
            headers: { forwarded: 'for=203.0.113.9' },
          }),
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('with METRICS_TOKEN', () => {
    it('accepts the right bearer token from anywhere', () => {
      expect(
        guard('s3cret').canActivate(
          ctx({
            remoteAddress: '203.0.113.9',
            headers: {
              authorization: 'Bearer s3cret',
              'x-forwarded-for': '1.2.3.4',
            },
          }),
        ),
      ).toBe(true);
    });

    it('rejects a missing or wrong token, even from localhost', () => {
      expect(() =>
        guard('s3cret').canActivate(ctx({ remoteAddress: '127.0.0.1' })),
      ).toThrow(UnauthorizedException);
      expect(() =>
        guard('s3cret').canActivate(
          ctx({
            remoteAddress: '127.0.0.1',
            headers: { authorization: 'Bearer nope' },
          }),
        ),
      ).toThrow(UnauthorizedException);
    });
  });
});
