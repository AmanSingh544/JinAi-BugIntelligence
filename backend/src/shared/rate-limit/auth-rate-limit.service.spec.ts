import { HttpException, HttpStatus } from '@nestjs/common';
import type Redis from 'ioredis';
import { AuthRateLimitService } from './auth-rate-limit.service';

/** Minimal in-memory stand-in for the Redis commands the limiter uses. */
function fakeRedis() {
  const store = new Map<string, number>();
  const ttls = new Map<string, number>();
  return {
    get: jest.fn(async (k: string) => (store.has(k) ? String(store.get(k)) : null)),
    incr: jest.fn(async (k: string) => {
      const next = (store.get(k) ?? 0) + 1;
      store.set(k, next);
      return next;
    }),
    expire: jest.fn(async (k: string, s: number) => {
      ttls.set(k, s);
      return 1;
    }),
    ttl: jest.fn(async (k: string) => ttls.get(k) ?? -2),
    del: jest.fn(async (k: string) => {
      store.delete(k);
      ttls.delete(k);
      return 1;
    }),
  };
}

async function expect429(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(HttpException);
  await promise.catch((e: HttpException) => expect(e.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS));
}

describe('AuthRateLimitService login limits', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let service: AuthRateLimitService;

  beforeEach(() => {
    redis = fakeRedis();
    service = new AuthRateLimitService(redis as unknown as Redis);
  });

  it('allows logins until an account has 5 failures, then returns 429', async () => {
    for (let i = 0; i < 5; i++) {
      await expect(service.assertLoginAllowed('user@example.com', '1.1.1.1')).resolves.toBeUndefined();
      await service.recordLoginFailure('user@example.com', '1.1.1.1');
    }
    await expect429(service.assertLoginAllowed('user@example.com', '1.1.1.1'));
  });

  it('counts the account across IPs and ignores email case', async () => {
    for (let i = 0; i < 5; i++) {
      await service.recordLoginFailure(i % 2 ? 'User@Example.com' : 'user@example.com', `10.0.0.${i}`);
    }
    await expect429(service.assertLoginAllowed('USER@example.com', '10.0.0.99'));
  });

  it('blocks an IP spraying many accounts after 20 failures', async () => {
    for (let i = 0; i < 20; i++) {
      await service.recordLoginFailure(`user${i}@example.com`, '2.2.2.2');
    }
    await expect429(service.assertLoginAllowed('fresh@example.com', '2.2.2.2'));
    await expect(service.assertLoginAllowed('fresh@example.com', '3.3.3.3')).resolves.toBeUndefined();
  });

  it('clears the account counter after a successful login', async () => {
    for (let i = 0; i < 4; i++) await service.recordLoginFailure('user@example.com', `4.4.4.${i}`);
    await service.clearLoginFailures('user@example.com');
    await service.recordLoginFailure('user@example.com', '4.4.4.9');
    await expect(service.assertLoginAllowed('user@example.com', '5.5.5.5')).resolves.toBeUndefined();
  });

  it('sets a 15 minute window on the first failure', async () => {
    await service.recordLoginFailure('user@example.com', '6.6.6.6');
    expect(redis.expire).toHaveBeenCalledWith(expect.stringContaining('login:account'), 900);
    expect(redis.expire).toHaveBeenCalledWith(expect.stringContaining('login:ip'), 900);
  });
});
