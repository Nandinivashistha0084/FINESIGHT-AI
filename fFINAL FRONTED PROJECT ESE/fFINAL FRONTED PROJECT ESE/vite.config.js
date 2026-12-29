import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

function chunkFor(id) {
  const file = id.replace(/\\/g, '/');
  if (!file.includes('/node_modules/')) return undefined;
  if (
    file.includes('/node_modules/recharts/')
    || file.includes('/node_modules/recharts-scale/')
    || file.includes('/node_modules/victory-vendor/')
    || /\/node_modules\/d3-[^/]+\//.test(file)
  ) return 'charts';
  if (file.includes('/node_modules/lucide-react/')) return 'icons';
  if (
    file.includes('/node_modules/react/')
    || file.includes('/node_modules/react-dom/')
    || file.includes('/node_modules/scheduler/')
  ) return 'react-vendor';
  return 'vendor';
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': projectRoot,
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: chunkFor,
      },
    },
  },
});
