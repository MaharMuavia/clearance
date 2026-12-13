import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The issue panel is its own Custom UI bundle, built the same way as the app: relative asset
// URLs, nothing loaded from outside the bundle, nothing inlined as a data: URI.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0 },
});
