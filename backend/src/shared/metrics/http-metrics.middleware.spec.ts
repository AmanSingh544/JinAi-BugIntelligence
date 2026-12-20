import { EventEmitter } from 'events';
import {
  HttpMetricsMiddleware,
  UNMATCHED_ROUTE,
  getRouteTemplate,
} from './http-metrics.middleware';

function fakeMetrics() {
  const end = jest.fn();
  return {
    end,
    httpRequestDuration: { startTimer: jest.fn(() => end) },
    httpRequestsTotal: { inc: jest.fn() },
  };
}

describe('HttpMetricsMiddleware', () => {
  it('labels by the route template resolved when the response finishes', () => {
    const metrics = fakeMetrics();
    const mw = new HttpMetricsMiddleware(metrics as any);
    const req: any = {
      method: 'GET',
      originalUrl: '/api/v1/projects/abc-123/bugs?page=2',
      baseUrl: '',
    };
    const res: any = Object.assign(new EventEmitter(), { statusCode: 200 });
    const next = jest.fn();

    mw.use(req, res, next);
    expect(next).toHaveBeenCalled();

    // The router sets req.route after the middleware has run.
    req.route = { path: '/api/v1/projects/:projectId/bugs' };
    res.emit('finish');

    const labels = {
      method: 'GET',
      route: '/api/v1/projects/:projectId/bugs',
      status: '200',
    };
    expect(metrics.httpRequestsTotal.inc).toHaveBeenCalledWith(labels);
    expect(metrics.end).toHaveBeenCalledWith(labels);
  });

  it('uses one shared label for unmatched URLs', () => {
    expect(getRouteTemplate({ originalUrl: '/wp-admin/x.php' } as any)).toBe(
      UNMATCHED_ROUTE,
    );
  });

  it('skips the metrics and health endpoints', () => {
    const metrics = fakeMetrics();
    const mw = new HttpMetricsMiddleware(metrics as any);
    for (const url of ['/api/v1/metrics', '/api/v1/healthz?x=1']) {
      const res: any = new EventEmitter();
      mw.use({ method: 'GET', originalUrl: url } as any, res, jest.fn());
      res.emit('finish');
    }
    expect(metrics.httpRequestDuration.startTimer).not.toHaveBeenCalled();
    expect(metrics.httpRequestsTotal.inc).not.toHaveBeenCalled();
  });
});
