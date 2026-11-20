import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Renderer живе в renderer/, але запускається з кореня desktop/.
// У dev-режимі /api проксіюється на вбудований NestJS API.
export default defineConfig({
  root: 'renderer',
  base: '/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3005',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
