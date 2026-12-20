/*
 * Checks the cross-origin rules that the Netlify + Render split depends on.
 *
 * Usage: npm run test:cors
 */
import { MongoMemoryServer } from 'mongodb-memory-server';

const SITE = 'https://mock-test-studio.netlify.app';
const PREVIEW = 'https://deploy-preview-7--mock-test-studio.netlify.app';
const OTHER = 'https://someone-else.netlify.app';

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('mocktest-cors');
process.env.NODE_ENV = 'production';
process.env.PORT = '5077';
process.env.CLIENT_ORIGIN = SITE;

await import('../src/index.js');

const BASE = 'http://localhost:5077';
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

const allowFor = async (origin) => {
  const res = await fetch(`${BASE}/api/health`, { headers: { Origin: origin } });
  return res.headers.get('access-control-allow-origin');
};

console.log('\n=== cross-origin rules ===');

check('the Netlify site is allowed', (await allowFor(SITE)) === SITE);
check('a deploy preview of that site is allowed', (await allowFor(PREVIEW)) === PREVIEW);
check("someone else's Netlify site is refused", (await allowFor(OTHER)) === null,
  `got ${await allowFor(OTHER)}`);
check('a lookalike domain is refused',
  (await allowFor('https://x--mock-test-studio.netlify.app.evil.com')) === null);

// A JSON POST is not a "simple" request, so the browser sends OPTIONS first.
// If that is not answered, every write from the client fails.
const preflight = await fetch(`${BASE}/api/attempts`, {
  method: 'OPTIONS',
  headers: {
    Origin: SITE,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type',
  },
});
check('preflight for a JSON POST is answered', preflight.status >= 200 && preflight.status < 300,
  `status ${preflight.status}`);
check('preflight names the origin', preflight.headers.get('access-control-allow-origin') === SITE);
check('preflight allows POST',
  (preflight.headers.get('access-control-allow-methods') || '').includes('POST'));

// Health checks and curl send no Origin at all; they must still work.
const plain = await fetch(`${BASE}/api/health`);
check('a request with no Origin still works', plain.ok);

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nCORS RULES OK');
await mongo.stop();
process.exit(failures ? 1 : 0);
