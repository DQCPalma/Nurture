import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

// Single source of truth for the release version.
const APP_VERSION = /APP_VERSION: '([^']+)'/.exec(fs.readFileSync(path.resolve(__dirname, '../src/v44/version.js'), 'utf8'))![1];

function writePrecacheManifest() {
  return {
    name: 'nurture-precache-manifest',
    writeBundle(options: { dir?: string }, bundle: Record<string, any>) {
      const outDir = options.dir || path.resolve(__dirname, 'dist');
      const assets = Object.keys(bundle)
        .filter((f) => /\.(js|css)$/.test(f))
        .map((f) => `./${f.replace(/\\/g, '/')}`);
      fs.writeFileSync(
        path.join(outDir, 'precache-manifest.json'),
        JSON.stringify({ version: APP_VERSION, assets }, null, 2)
      );
      // Copy lazy-loaded PDF/DOCX/OCR vendor libraries into dist/vendor for Cloudflare Pages & native builds
      const vendorSrc = path.resolve(__dirname, '../www/vendor');
      if (fs.existsSync(vendorSrc)) {
        fs.cpSync(vendorSrc, path.join(outDir, 'vendor'), { recursive: true });
      }
    },
  };
}

const isSyntheticPreviewBuild =
  process.env.VITE_SYNTHETIC_PREVIEW === '1' || process.env.VITE_SYNTHETIC_PREVIEW === 'true';

// NURTURE_RELEASE=production refuses to build unless the live settings are present and the synthetic flag is off,
// so a production deployment can never silently fall back to local-only or synthetic mode.
if (process.env.NURTURE_RELEASE === 'production') {
  const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].filter((k) => !process.env[k]);
  if (missing.length || isSyntheticPreviewBuild) {
    throw new Error(`Production build refused: ${missing.length ? `missing ${missing.join(', ')}` : 'VITE_SYNTHETIC_PREVIEW is set'}`);
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), writePrecacheManifest()],
  define: isSyntheticPreviewBuild
    ? {
        'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(''),
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(''),
        'import.meta.env.VITE_VAPID_PUBLIC_KEY': JSON.stringify(''),
        'import.meta.env.VITE_SYNTHETIC_PREVIEW': JSON.stringify('1'),
      }
    : undefined,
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
      include: [/src[\\/]v44/, /www[\\/](intelligence|extended|report|docimport|knowledge|vault42)\.js/, /node_modules/],
    },
  },
});
