import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { MetricsService } from '../../shared/metrics/metrics.service';
import { MetricsAccessGuard } from './metrics-access.guard';

/** Prometheus scrape endpoint; see MetricsAccessGuard for who may read it. */
@Controller('metrics')
@UseGuards(MetricsAccessGuard)
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get()
  async getMetrics(@Res() res: Response) {
    const metrics = await this.metrics.registry.metrics();
    res.set('Content-Type', this.metrics.registry.contentType);
    res.send(metrics);
  }
}
