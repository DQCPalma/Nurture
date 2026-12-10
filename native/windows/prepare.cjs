const fs = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, 'www');
const universal = process.env.NURTURE_UNIVERSAL === '1' || process.argv.includes('--universal');
const srcDir = universal ? path.join(__dirname, '../../app-v45/dist') : path.join(__dirname, '../../www');

if (!fs.existsSync(srcDir)) {
  throw new Error(`Missing build directory: ${srcDir}. Run "cd app-v45 && npm run build" first.`);
}

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(srcDir, out, { recursive: true });

if (universal) {
  // Copy lazy-loaded PDF/OCR vendor assets without bundling them into the core JS shell
  const vendorSrc = path.join(__dirname, '../../www/vendor');
  if (fs.existsSync(vendorSrc)) {
    fs.cpSync(vendorSrc, path.join(out, 'vendor'), { recursive: true });
  }
}

console.log(`Web assets copied (${universal ? 'V4.7 Universal React' : 'V4.3 Legacy'}); no private backup included.`);
