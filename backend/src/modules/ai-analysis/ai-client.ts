import OpenAI from 'openai';
import { ConfigService } from '@nestjs/config';

/** Default per-request timeout for AI calls (ms). Override with AI_TIMEOUT_MS. */
export const DEFAULT_AI_TIMEOUT_MS = 30_000;

/** Vector size of the pgvector columns (Error.vector, ErrorCluster.centroid). */
export const EMBEDDING_DIMENSIONS = 1536;

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

/**
 * OpenAI-compatible client shared by the AI workers.
 *
 * A short timeout and a single SDK retry keep a slow or hanging model from
 * stalling the queue: the caller's fallback chain moves on to the next model
 * instead of waiting for the SDK's 10-minute default with 2 retries.
 */
export function createAiClient(config: ConfigService): OpenAI {
  return new OpenAI({
    apiKey: config.get<string>('AI_API_KEY') ?? '',
    baseURL: config.get<string>('AI_BASE_URL'),
    timeout: positiveInt(
      config.get<string>('AI_TIMEOUT_MS'),
      DEFAULT_AI_TIMEOUT_MS,
    ),
    maxRetries: 1,
    defaultHeaders: {
      'HTTP-Referer': 'https://bug-intelligence.local',
      'X-Title': 'Bug Intelligence',
    },
  });
}

/**
 * The `dimensions` value to send with embedding requests, or undefined to
 * omit it. Defaults to 1536 so models with a larger native size (e.g. Gemini's
 * gemini-embedding-001 at 3072) return vectors that fit the database. Set
 * AI_EMBEDDING_DIMENSIONS=0 for models that reject the parameter
 * (e.g. text-embedding-ada-002, which is natively 1536).
 */
export function embeddingDimensionsParam(
  config: ConfigService,
): number | undefined {
  const n = positiveInt(
    config.get<string>('AI_EMBEDDING_DIMENSIONS'),
    EMBEDDING_DIMENSIONS,
  );
  return n === 0 ? undefined : n;
}
