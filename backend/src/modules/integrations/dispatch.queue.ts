import { Inject, Injectable } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../shared/redis/redis.provider';
import { MetricsService } from '../../shared/metrics/metrics.service';

export const DISPATCH_QUEUE = 'dispatch';
export const DISPATCH_DLQ = 'dispatch-dlq';

export interface DispatchJob {
  bugId: string;
  integrationId: string;
  attempt: number;
  trackingId?: string;
}

@Injectable()
export class DispatchQueue {
  private readonly queue: Queue<DispatchJob>;
  private readonly dlq: Queue<DispatchJob>;

  constructor(
    @Inject(REDIS_CLIENT) redis: Redis,
    private readonly metrics: MetricsService,
  ) {
    this.queue = new Queue<DispatchJob>(DISPATCH_QUEUE, {
      connection: redis,
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });

    this.dlq = new Queue<DispatchJob>(DISPATCH_DLQ, {
      connection: redis,
      defaultJobOptions: { removeOnComplete: false, removeOnFail: false },
    });
    this.metrics.registerQueue(this.queue);
    this.metrics.registerQueue(this.dlq);
  }

  async add(data: DispatchJob, delayMs = 0) {
    await this.queue.add('dispatch', data, { delay: delayMs });
  }

  async addToDlq(data: DispatchJob) {
    await this.dlq.add('dead', data);
  }

  /**
   * Dead-lettered dispatch jobs belonging to the given integrations.
   * The DLQ is one shared queue for every tenant, so callers must pass the
   * integration IDs of the project they are authorised for.
   */
  async getDlqJobs(integrationIds: string[], limit = 50) {
    if (integrationIds.length === 0) return [];
    const allowed = new Set(integrationIds);
    const jobs = await this.dlq.getJobs(['failed', 'delayed', 'waiting'], 0, -1, true);
    return jobs.filter((j) => j && allowed.has(j.data?.integrationId)).slice(0, limit);
  }

  /** Retries a DLQ job only if it belongs to one of the given integrations. */
  async retryDlqJob(jobId: string, integrationIds: string[]): Promise<boolean> {
    const job = await this.dlq.getJob(jobId);
    if (!job || !integrationIds.includes(job.data?.integrationId)) return false;
    await this.queue.add('dispatch', job.data);
    await job.remove();
    return true;
  }
}
