import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const dir = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(dir, 'native-www');
const universal = process.env.NURTURE_UNIVERSAL === '1' || process.argv.includes('--universal');

fs.rmSync(out, { recursive: true, force: true });

if (universal) {
  const srcDir = path.join(dir, '../../app-v45/dist');
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Missing React build directory: ${srcDir}. Run "cd app-v45 && npm run build" first.`);
  }
  fs.cpSync(srcDir, out, { recursive: true });
  const vendorSrc = path.join(dir, '../../www/vendor');
  if (fs.existsSync(vendorSrc)) {
    fs.cpSync(vendorSrc, path.join(out, 'vendor'), { recursive: true });
  }
  console.log('Universal React native web assets prepared (single edition, cloud optional); no personal history bundled.');
} else {
  fs.cpSync(path.join(dir, '../../www'), out, { recursive: true });
  await build({
    entryPoints: [path.join(dir, 'native-entry.js')],
    bundle: true,
    format: 'iife',
    outfile: path.join(out, 'native-bundle.js'),
  });
  const p = path.join(out, 'index.html');
  fs.writeFileSync(
    p,
    fs.readFileSync(p, 'utf8')
      .replace('<script src="cloud.js"></script>', '<script src="native-bundle.js"></script><script src="cloud.js"></script>')
      .replace("navigator.serviceWorker?.register('./sw.js').catch(()=>{})", '/* service worker disabled for native bundle */')
      .replace('<head>', process.env.NURTURE_STORE ? '<head><script>window.NURTURE_STORE=true</script>' : '<head>')
  );
  console.log('Legacy native web assets prepared; no personal history bundled.');
}
