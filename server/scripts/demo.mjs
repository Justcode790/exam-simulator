/*
 * Runs the whole app against a throwaway in-memory database, so you can look
 * around before setting up MongoDB Atlas. Nothing is kept when you stop it.
 *
 *   npm run demo                     (empty, upload something yourself)
 *   npm run demo -- "../paper.txt"   (starts with that paper already loaded)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const serverDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const clientDist = path.resolve(serverDir, '../client/dist');
const port = process.env.PORT || '5050';

if (!fs.existsSync(path.join(clientDist, 'index.html'))) {
  console.error(`\nNo client build found at ${clientDist}.`);
  console.error('Run "npm run build" at the repository root first.\n');
  process.exit(1);
}

console.log('Starting a temporary database (nothing is saved)...');
const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('mocktest-demo');
process.env.NODE_ENV = 'production';
process.env.PORT = port;
// Keep CLIENT_ORIGIN if it was given, so this can stand in for the Render API
// while the client is served from somewhere else.
if (!process.env.CLIENT_ORIGIN) delete process.env.CLIENT_ORIGIN;

await import('../src/index.js');

const BASE = `http://localhost:${port}`;
for (let i = 0; i < 60; i++) {
  try {
    await fetch(`${BASE}/api/health`);
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 250));
  }
}

const seed = process.argv[2];
if (seed) {
  if (!fs.existsSync(seed)) {
    console.error(`No such file: ${path.resolve(seed)}`);
  } else {
    const name = path.basename(seed);
    console.log(`Loading ${name}...`);
    const form = new FormData();
    form.append(
      'file',
      new Blob([fs.readFileSync(seed)], {
        type: /\.txt$/i.test(name) ? 'text/plain' : 'application/pdf',
      }),
      name
    );
    form.append('title', name.replace(/\.(pdf|txt)$/i, ''));
    const res = await fetch(`${BASE}/api/exams/upload`, { method: 'POST', body: form });
    const data = await res.json();
    if (data.error) console.error('Could not read it:', data.error);
    else console.log(`Loaded ${data.exams.length} paper(s), ${data.report.detectedQuestions} questions.`);
  }
}

console.log(`\n  Open ${BASE}\n  Press Ctrl+C to stop. Nothing is saved.\n`);

const shutdown = async () => {
  await mongo.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
