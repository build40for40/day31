import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/day31/',
  plugins: [react()],
  build: {
    outDir: 'dist/day31',
    emptyOutDir: true,
  },
  server: {
    port: 8787,
    open: '/day31/',
    proxy: {
      '/day31/api': 'http://127.0.0.1:8788',
    },
  },
});
