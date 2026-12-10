import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@v44': path.resolve(__dirname, '../src/v44'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
  build: {
    commonjsOptions: {
      include: [/src[\\/]v44/, /node_modules/],
    },
  },
});
