import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Forge serves a Custom UI bundle from a path it chooses, so every asset URL is relative.
// Nothing is loaded from outside the bundle.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true, sourcemap: false },
});
