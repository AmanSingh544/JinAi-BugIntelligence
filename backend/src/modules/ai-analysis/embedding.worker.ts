import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Worker, Job } from 'bullmq';
import OpenAI from 'openai';
import {
  createAiClient,
  embeddingDimensionsParam,
  EMBEDDING_DIMENSIONS,
} from './ai-client';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../shared/redis/redis.provider';
import { PrismaService } from '../../shared/prisma/prisma.service';
import { EmbeddingJob, EMBEDDING_QUEUE } from './embedding.queue';
import { MetricsService } from '../../shared/metrics/metrics.service';
import { ClusteringQueue } from '../clustering/clustering.queue';

@Injectable()
export class EmbeddingWorker implements OnModuleInit, OnModuleDestroy {
  private worker: Worker<EmbeddingJob>;
  private readonly logger = new Logger(EmbeddingWorker.name);
  private readonly ai: OpenAI;
  private readonly dimensions: number | undefined;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
    private readonly clusteringQueue: ClusteringQueue,
    config: ConfigService,
  ) {
    this.ai = createAiClient(config);
    this.dimensions = embeddingDimensionsParam(config);
  }

  onModuleInit() {
    this.worker = new Worker<EmbeddingJob>(
      EMBEDDING_QUEUE,
      async (job: Job<EmbeddingJob>) => this.process(job),
      {
        connection: this.redis,
        concurrency: 4,
        limiter: { max: 10, duration: 1000 },
      },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(`Embedding job ${job?.id} failed: ${err.message}`);
      if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
        // Final failure — write to DLQ
        this.writeToDlq(job.data, err, job.attemptsMade).catch(() => {});
      }
    });
  }

  async onModuleDestroy() {
    await this.worker.close();
  }

  protected async process(job: Job<EmbeddingJob>) {
    return this.metrics.wrapJob(EMBEDDING_QUEUE, async () => {
      const { errorId, text } = job.data;
      const start = Date.now();

      const embeddingModel = process.env.AI_EMBEDDING_MODEL;
      if (!embeddingModel) {
        this.logger.debug(
          `No AI_EMBEDDING_MODEL configured — skipping embedding for error=${errorId}`,
        );
        return;
      }

      // Skip jobs with insufficient text
      if (text.length < 10) {
        this.logger.warn(
          `Skipping embedding for error=${errorId}: text too short (${text.length} chars)`,
        );
        return;
      }

      try {
        const response = await this.ai.embeddings.create({
          model: embeddingModel,
          input: text.slice(0, 2048),
          ...(this.dimensions ? { dimensions: this.dimensions } : {}),
        });

        const embedding = response.data[0]?.embedding;
        if (!embedding || embedding.length === 0) {
          this.logger.warn(`Empty embedding returned for error=${errorId}`);
          return;
        }
        if (embedding.length !== EMBEDDING_DIMENSIONS) {
          this.logger.error(
            `Embedding model ${embeddingModel} returned ${embedding.length} dimensions; ` +
              `the database expects ${EMBEDDING_DIMENSIONS}. Skipping error=${errorId}. ` +
              `Use a model that supports ${EMBEDDING_DIMENSIONS} dimensions (see AI_EMBEDDING_DIMENSIONS).`,
          );
          return;
        }

        await this.prisma.$executeRaw`
          UPDATE "Error" SET vector = ${JSON.stringify(embedding)}::vector
          WHERE id = ${errorId}::uuid
        `;

        // Hand off to semantic clustering now that the vector exists
        const error = await this.prisma.error.findUnique({
          where: { id: errorId },
          select: { project_id: true },
        });
        if (error) {
          await this.clusteringQueue.add({
            projectId: error.project_id,
            errorId,
            vector: embedding,
          });
        }

        this.logger.debug(
          `Embedding generated for error=${errorId} dim=${embedding.length} in ${Date.now() - start}ms`,
        );
      } catch (err) {
        this.logger.error(
          `Embedding generation failed for error=${errorId}: ${(err as Error).message}`,
        );
        throw err; // Let BullMQ retry
      }
    });
  }

  protected async writeToDlq(
    data: EmbeddingJob,
    error: Error,
    attempts: number,
  ) {
    try {
      await this.prisma.embeddingFailure.create({
        data: {
          error_id: data.errorId,
          text: data.text.slice(0, 2048),
          error: error.message.slice(0, 500),
          attempts,
        },
      });
    } catch (dbErr) {
      this.logger.error(
        `Failed to write embedding DLQ: ${(dbErr as Error).message}`,
      );
    }
  }
}
