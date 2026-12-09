import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
      // As in Next's server bundles: the guard module that throws only in a Client Component bundle.
      'server-only': fileURLToPath(new URL('./node_modules/next/dist/compiled/server-only/empty.js', import.meta.url)),
    },
  },
  // Next keeps JSX as written (tsconfig "preserve"); tests that render a component need it compiled.
  oxc: { jsx: { runtime: 'automatic' } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
