import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@v44': path.resolve(__dirname, '../src/v44'),
      '@www': path.resolve(__dirname, '../www'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
  build: {
    commonjsOptions: {
      include: [/src[\\/]v44/, /www[\\/](intelligence|report|docimport|knowledge|vault42)\.js/, /node_modules/],
    },
  },
});
