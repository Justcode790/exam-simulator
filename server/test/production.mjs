/*
 * Boots the server exactly as Render will - NODE_ENV=production, no
 * CLIENT_ORIGIN, the built client served by Express - and checks that the app
 * and the API both answer on one origin.
 *
 * Usage: npm run test:prod   (run "npm run build" at the repo root first)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const serverDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const clientDist = path.resolve(serverDir, '../client/dist');

if (!fs.existsSync(path.join(clientDist, 'index.html'))) {
  console.error(`No client build at ${clientDist}. Run "npm run build" at the repo root first.`);
  process.exit(1);
}

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('mocktest');
process.env.NODE_ENV = 'production';
process.env.PORT = '5066';
delete process.env.CLIENT_ORIGIN;

await import('../src/index.js');

const BASE = 'http://localhost:5066';
for (let i = 0; i < 40; i++) {
  try {
    await fetch(`${BASE}/api/health`);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 250));
  }
}

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

console.log('\n=== one origin serves both ===');

const health = await fetch(`${BASE}/api/health`);
check('GET /api/health', health.ok && (await health.clone().json()).ok === true);

const root = await fetch(`${BASE}/`);
const rootHtml = await root.text();
check('GET / returns the app', root.ok && rootHtml.includes('<div id="root">'));
check('index.html is not cached hard', !/max-age=\d{5,}/.test(root.headers.get('cache-control') || ''),
  root.headers.get('cache-control') || 'no cache-control');
check('theme is set before paint', rootHtml.includes("dataset.theme"));

// Deep links must work on reload: the server cannot know the client's routes.
for (const route of ['/progress', '/upload', '/attempt/abc123/result']) {
  const res = await fetch(`${BASE}${route}`);
  const body = await res.text();
  check(`GET ${route} falls back to the app`, res.ok && body.includes('<div id="root">'));
}

// A hashed asset should be cached for a long time.
const assetMatch = rootHtml.match(/\/assets\/([^"]+\.js)/);
if (assetMatch) {
  const asset = await fetch(`${BASE}/assets/${assetMatch[1]}`);
  const cc = asset.headers.get('cache-control') || '';
  check('hashed assets cached long', asset.ok && /max-age=31536000/.test(cc), cc);
} else {
  check('found a hashed asset in index.html', false);
}

const missing = await fetch(`${BASE}/api/does-not-exist`);
check('unknown API path still 404s as JSON', missing.status === 404);

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nPRODUCTION BUILD OK');
await mongo.stop();
process.exit(failures ? 1 : 0);
