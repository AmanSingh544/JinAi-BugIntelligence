import { ConfigService } from '@nestjs/config';
import {
  createAiClient,
  DEFAULT_AI_TIMEOUT_MS,
  embeddingDimensionsParam,
} from './ai-client';

const config = (values: Record<string, string | undefined>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('ai-client', () => {
  describe('createAiClient', () => {
    it('uses a 30s timeout and a single retry by default', () => {
      const client = createAiClient(config({ AI_API_KEY: 'k' }));
      expect(client.timeout).toBe(DEFAULT_AI_TIMEOUT_MS);
      expect(client.maxRetries).toBe(1);
    });

    it('honours AI_TIMEOUT_MS and AI_BASE_URL', () => {
      const client = createAiClient(
        config({
          AI_API_KEY: 'k',
          AI_TIMEOUT_MS: '5000',
          AI_BASE_URL: 'https://example.test/v1',
        }),
      );
      expect(client.timeout).toBe(5000);
      expect(client.baseURL).toBe('https://example.test/v1');
    });

    it('ignores an invalid AI_TIMEOUT_MS', () => {
      const client = createAiClient(
        config({ AI_API_KEY: 'k', AI_TIMEOUT_MS: 'soon' }),
      );
      expect(client.timeout).toBe(DEFAULT_AI_TIMEOUT_MS);
    });
  });

  describe('embeddingDimensionsParam', () => {
    it('defaults to 1536', () => {
      expect(embeddingDimensionsParam(config({}))).toBe(1536);
    });

    it('omits the parameter when set to 0', () => {
      expect(
        embeddingDimensionsParam(config({ AI_EMBEDDING_DIMENSIONS: '0' })),
      ).toBeUndefined();
    });

    it('uses a custom value', () => {
      expect(
        embeddingDimensionsParam(config({ AI_EMBEDDING_DIMENSIONS: '768' })),
      ).toBe(768);
    });
  });
});
