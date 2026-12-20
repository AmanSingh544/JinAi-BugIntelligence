import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { isPrivateAddress } from '../../shared/security/ssrf.guard';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Protects the Prometheus endpoint (`GET /api/v1/metrics`).
 *
 * - `METRICS_TOKEN` set: the scraper must send `Authorization: Bearer <token>`.
 * - `METRICS_TOKEN` unset: only direct requests from the same machine or a
 *   private network (e.g. a Prometheus container next to the backend) are
 *   allowed. Requests that came through a reverse proxy or load balancer
 *   (they carry X-Forwarded-For / Forwarded) are refused, so the endpoint is
 *   never public by accident.
 */
@Injectable()
export class MetricsAccessGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token = this.config.get<string>('METRICS_TOKEN')?.trim();

    if (token) {
      const header = req.headers.authorization ?? '';
      const match = /^Bearer\s+(.+)$/i.exec(header);
      if (match && timingSafeEqual(digest(match[1].trim()), digest(token)))
        return true;
      throw new UnauthorizedException('A valid metrics token is required');
    }

    const proxied = Boolean(
      req.headers['x-forwarded-for'] || req.headers.forwarded,
    );
    const peer = req.socket?.remoteAddress ?? '';
    if (!proxied && peer && isPrivateAddress(peer)) return true;

    throw new ForbiddenException(
      'Metrics are only available from a private network. Set METRICS_TOKEN to scrape from elsewhere.',
    );
  }
}
