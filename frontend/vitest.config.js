import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{js,jsx}'],
    // vmThreads workers crash on this Windows sandbox; threads is the
    // portable pool that keeps the default isolation behavior.
    pool: 'threads',
  },
});
