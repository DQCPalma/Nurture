import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

function writePrecacheManifest() {
  return {
    name: 'nurture-precache-manifest',
    writeBundle(options: { dir?: string }, bundle: Record<string, any>) {
      const outDir = options.dir || path.resolve(__dirname, 'dist');
      const assets = Object.keys(bundle)
        .filter((f) => /\.(js|css|html)$/.test(f))
        .map((f) => `./${f.replace(/\\/g, '/')}`);
      fs.writeFileSync(
        path.join(outDir, 'precache-manifest.json'),
        JSON.stringify({ version: '4.8.0', assets }, null, 2)
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), writePrecacheManifest()],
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
