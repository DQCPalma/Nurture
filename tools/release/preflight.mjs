#!/usr/bin/env node
// Nurture release preflight: checks a built app-v45/dist before it is deployed. Reads files only; sends nothing.
//   node tools/release/preflight.mjs synthetic
//   node tools/release/preflight.mjs production https://<project-ref>.supabase.co
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'app-v45/dist');
const [mode, expectedUrl] = process.argv.slice(2);
const problems = [];
const check = (ok, msg) => { if (!ok) problems.push(msg); };

if (!['synthetic', 'production'].includes(mode)) {
  console.error('usage: preflight.mjs synthetic | production <supabase-url>');
  process.exit(2);
}
const version = /APP_VERSION: '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src/v44/version.js'), 'utf8'))[1];
const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'precache-manifest.json'), 'utf8'));
const sw = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
const js = manifest.assets.filter((a) => a.endsWith('.js')).map((a) => fs.readFileSync(path.join(dist, a), 'utf8')).join('\n');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

check(manifest.version === version, `precache manifest is ${manifest.version}, source is ${version}`);
check(sw.includes(`v${version}\``), `service worker cache name is not v${version}`);
for (const a of manifest.assets) check(fs.existsSync(path.join(dist, a)), `missing asset ${a}`);
check([...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].every((m) => manifest.assets.includes(`./${m[1]}`)), 'index.html references an asset outside the precache manifest');
// A service-role JWT must never ship: its payload contains "role":"service_role".
for (const jwt of js.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []) {
  const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
  check(payload.role !== 'service_role', 'a service-role key is in the bundle');
}
const urls = [...new Set(js.match(/https:\/\/[a-z0-9]{20}\.supabase\.co/g) || [])];
if (mode === 'synthetic') {
  check(urls.length === 0, `synthetic build contains a Supabase URL: ${urls.join(', ')}`);
  check(!/eyJ[A-Za-z0-9_-]+\.eyJ/.test(js), 'synthetic build contains a JWT');
} else {
  check(Boolean(expectedUrl), 'production mode needs the expected Supabase URL');
  check(urls.length === 1 && urls[0] === expectedUrl, `production build should contain exactly ${expectedUrl}, found: ${urls.join(', ') || 'none'}`);
  check(/eyJ[A-Za-z0-9_-]+\.eyJ/.test(js), 'production build has no anon key');
  const headers = fs.readFileSync(path.join(dist, '_headers'), 'utf8');
  check(headers.includes('https://*.supabase.co'), 'CSP does not allow the Supabase origin');
}
if (problems.length) {
  console.error(`PREFLIGHT FAILED (${mode}, ${version}):\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
console.log(`PREFLIGHT OK: ${mode} build of ${version}, ${manifest.assets.length} precached assets`);
