import { Inject, Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.provider';

const FORGOT_PASSWORD_WINDOW_SECONDS = 900; // 15 minutes
const FORGOT_PASSWORD_MAX_REQUESTS = 3;
const RESEND_VERIFY_WINDOW_SECONDS = 900; // 15 minutes
const RESEND_VERIFY_MAX_REQUESTS = 3;
// Failed logins: per account (stops guessing one password) and per IP (stops
// spraying one password across many accounts). Both reset after the window.
const LOGIN_WINDOW_SECONDS = 900; // 15 minutes
const LOGIN_MAX_FAILURES_PER_ACCOUNT = 5;
const LOGIN_MAX_FAILURES_PER_IP = 20;

@Injectable()
export class AuthRateLimitService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async checkForgotPassword(email: string, ip: string): Promise<void> {
    const key = `ratelimit:auth:forgot:${this.hash(email)}:${this.hash(ip)}`;
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, FORGOT_PASSWORD_WINDOW_SECONDS);
    }
    if (count > FORGOT_PASSWORD_MAX_REQUESTS) {
      throw new HttpException(
        { message: 'Too many requests. Please try again later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async checkResendVerification(userId: string): Promise<void> {
    const key = `ratelimit:auth:resend-verify:${this.hash(userId)}`;
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, RESEND_VERIFY_WINDOW_SECONDS);
    }
    if (count > RESEND_VERIFY_MAX_REQUESTS) {
      throw new HttpException(
        { message: 'Too many requests. Please try again later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Throws 429 if this account or IP has too many recent failed logins. */
  async assertLoginAllowed(email: string, ip: string): Promise<void> {
    const accountKey = this.loginAccountKey(email);
    const ipKey = this.loginIpKey(ip);
    const [accountFails, ipFails] = await Promise.all([this.redis.get(accountKey), this.redis.get(ipKey)]);

    const blockedKey =
      Number(accountFails ?? 0) >= LOGIN_MAX_FAILURES_PER_ACCOUNT
        ? accountKey
        : Number(ipFails ?? 0) >= LOGIN_MAX_FAILURES_PER_IP
          ? ipKey
          : null;
    if (!blockedKey) return;

    const ttl = await this.redis.ttl(blockedKey);
    const retryAfterSeconds = ttl > 0 ? ttl : LOGIN_WINDOW_SECONDS;
    throw new HttpException(
      {
        message: `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async recordLoginFailure(email: string, ip: string): Promise<void> {
    for (const key of [this.loginAccountKey(email), this.loginIpKey(ip)]) {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, LOGIN_WINDOW_SECONDS);
      }
    }
  }

  async clearLoginFailures(email: string): Promise<void> {
    await this.redis.del(this.loginAccountKey(email));
  }

  private loginAccountKey(email: string): string {
    return `ratelimit:auth:login:account:${this.hash(email.trim().toLowerCase())}`;
  }

  private loginIpKey(ip: string): string {
    return `ratelimit:auth:login:ip:${this.hash(ip)}`;
  }

  private hash(input: string): string {
    return createHash('sha256').update(input).digest('hex').slice(0, 16);
  }
}
