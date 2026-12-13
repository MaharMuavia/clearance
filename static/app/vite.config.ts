import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Forge serves a Custom UI bundle from a path it chooses, so every asset URL is relative.
// Nothing is loaded from outside the bundle, and nothing is inlined as a data: URI: the
// Custom UI content security policy allows fonts and styles from the bundle only.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true, sourcemap: false, assetsInlineLimit: 0 },
});
