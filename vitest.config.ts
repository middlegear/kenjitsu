import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'kenjitsu',
    isolate: true,
    environment: 'node',
    testTimeout: 20000,
  },
});
