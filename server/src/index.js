import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { connectDb } from './config/db.js';
import examRoutes from './routes/exams.js';
import questionRoutes from './routes/questions.js';
import attemptRoutes from './routes/attempts.js';
import analyticsRoutes from './routes/analytics.js';

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

// Paths are resolved against this file, not the working directory, so the
// server behaves the same however it is started.
const serverDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const clientDist = path.resolve(serverDir, '../client/dist');

/*
  CORS is only a question when the page and the API sit on different origins.

  One service serving both (the default): nothing is cross-origin, so no
  headers are needed and none are sent.

  Client hosted separately (Netlify, say): set CLIENT_ORIGIN to that site's
  origin. Several may be listed, separated by commas.
*/
const allowedOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (!allowedOrigins.length && !isProduction) {
  // The Vite dev server proxies /api, so this is only a fallback for when the
  // client is pointed straight at this port instead.
  allowedOrigins.push('http://localhost:5173');
}

/*
  Netlify gives every branch and pull request its own URL, of the form
  https://<prefix>--<site>.netlify.app. Those are allowed too, but only for a
  site that is already named in CLIENT_ORIGIN - otherwise anybody's Netlify
  site would be let in.
*/
const previewPatterns = allowedOrigins
  .map((origin) => /^https:\/\/([a-z0-9-]+)\.netlify\.app$/i.exec(origin))
  .filter(Boolean)
  .map(([, site]) => new RegExp(`^https://[a-z0-9-]+--${site}\\.netlify\\.app$`, 'i'));

const isAllowedOrigin = (origin) =>
  allowedOrigins.includes(origin) || previewPatterns.some((re) => re.test(origin));

if (allowedOrigins.length) {
  app.use(
    cors({
      origin(origin, callback) {
        // No Origin header: a same-origin request, or something that is not a
        // browser (curl, the health check). Nothing to decide.
        if (!origin) return callback(null, true);
        // Refuse by sending no CORS headers rather than by erroring, so the
        // browser reports a plain CORS failure instead of a 500.
        return callback(null, isAllowedOrigin(origin));
      },
    })
  );
  console.log(`CORS allows: ${allowedOrigins.join(', ')}`);
}

app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use('/api/exams', examRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/attempts', attemptRoutes);
app.use('/api/analytics', analyticsRoutes);

/*
  Serve the compiled front end. Asset filenames carry a content hash, so they
  can be cached indefinitely, while index.html must not be - otherwise a
  browser keeps loading an old build after a deploy.
*/
if (fs.existsSync(clientDist)) {
  app.use(
    '/assets',
    express.static(path.join(clientDist, 'assets'), { immutable: true, maxAge: '1y' })
  );
  app.use(express.static(clientDist, { index: false }));

  // Client-side routing: any non-API path returns index.html so that opening
  // /attempt/<id>/result directly, or refreshing it, still works.
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else if (isProduction) {
  console.log('No client build here — running as an API only.');
}

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

// Central error handler: multer and parser failures land here.
app.use((err, _req, res, _next) => {
  const status = err.status || (err.name === 'ValidationError' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Something went wrong.' });
});

const port = process.env.PORT || 5000;

connectDb(process.env.MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    // Bind on every interface: a hosted container is reached from outside it.
    app.listen(port, '0.0.0.0', () => {
      console.log(`Listening on port ${port}${isProduction ? '' : ' — http://localhost:' + port}`);
    });
  })
  .catch((err) => {
    console.error('\nCould not start the server:\n ', err.message, '\n');
    process.exit(1);
  });
