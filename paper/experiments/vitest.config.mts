import { defineConfig } from 'vitest/config';

// Run from the repository root: npx vitest run --config paper/experiments/vitest.config.mts
export default defineConfig({
  test: {
    include: ['paper/experiments/e*.test.ts'],
    environment: 'node',
    testTimeout: 900_000,
    fileParallelism: false,
  },
});
