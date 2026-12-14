import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'worker/auth.test.ts', 'worker/weather.test.ts', 'worker/voice/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                ANTHROPIC_API_KEY: 'fake-anthropic-api-key',
              },
            },
          }),
        ],
        test: {
          name: 'worker',
          include: ['worker/index.test.ts', 'worker/memory/**/*.test.ts', 'worker/concerns/**/*.test.ts', 'worker/plan/**/*.test.ts'],
        },
      },
    ],
  },
});
