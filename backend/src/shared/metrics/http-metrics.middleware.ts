import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { MetricsService } from './metrics.service';

/** Label used for requests that matched no route (404s, scanners). */
export const UNMATCHED_ROUTE = 'unmatched';

/**
 * Global HTTP metrics middleware.
 *
 * Records request count and duration with route-template labels
 * (e.g. `/api/v1/projects/:projectId/bugs`) to avoid high cardinality
 * from dynamic IDs in URLs.
 *
 * The matched route is only known after the router has run, so the labels
 * are resolved when the response finishes, not when the request arrives.
 *
 * Excludes:
 * - /metrics and /api/v1/metrics (self-scrape)
 * - /health and /api/v1/healthz (cheap probes)
 */
@Injectable()
export class HttpMetricsMiddleware implements NestMiddleware {
  private readonly excludedPaths = new Set([
    '/metrics',
    '/health',
    '/api/v1/metrics',
    '/api/v1/healthz',
  ]);

  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction) {
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
    if (this.excludedPaths.has(path)) {
      return next();
    }

    const end = this.metrics.httpRequestDuration.startTimer();

    res.on('finish', () => {
      const route = getRouteTemplate(req);
      const status = res.statusCode.toString();
      this.metrics.httpRequestsTotal.inc({ method: req.method, route, status });
      end({ method: req.method, route, status });
    });

    next();
  }
}

/**
 * The route pattern Express matched, e.g. `/api/v1/projects/:projectId/bugs`.
 * Unmatched requests share one label so random URLs can't create new series.
 */
export function getRouteTemplate(req: Request): string {
  const route = (req as unknown as { route?: { path?: unknown } }).route;
  if (route && typeof route.path === 'string') {
    return (req.baseUrl ?? '') + route.path;
  }
  return UNMATCHED_ROUTE;
}
