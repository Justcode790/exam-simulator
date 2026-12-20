/* End-to-end smoke test: real PDF -> upload -> attempt -> submit -> analysis. */
/*
 * Usage:  npm run test:e2e -- "../paper.pdf" "../paper.txt"
 *
 * Give it one or more papers; each is uploaded and taken end to end.
 *
 * Runs the whole stack against a throwaway in-memory MongoDB, so your Atlas
 * database is untouched. The upload it performs lands in server/uploads like
 * any other, and is deleted again when the test finishes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const repoRoot = path.resolve(
  path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  '..'
);

/*
 * Accept a path relative to wherever you are standing, or to the repository
 * root. Run from the root, npm still starts this script inside server/, so
 * "./paper.pdf" would otherwise not be found.
 */
function resolvePaper(given) {
  for (const candidate of [given, path.resolve(repoRoot, given)]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const fileArgs = process.argv.slice(2).map((given) => {
  const found = resolvePaper(given);
  if (!found) {
    console.error(`No such file: ${given}`);
    console.error(`  looked in ${path.resolve(given)}`);
    console.error(`  and in    ${path.resolve(repoRoot, given)}`);
    process.exit(1);
  }
  return found;
});

if (!fileArgs.length) {
  console.error('Pass the papers to test, e.g. npm run test:e2e -- "paper.pdf" "paper.txt"');
  process.exit(1);
}

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
};

// Remember what was in uploads/ so the test can clear up after itself.
const uploadsDir = path.resolve('uploads');
const uploadsBefore = new Set(fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []);

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('mocktest');
process.env.PORT = '5055';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

await import('../src/index.js');

const BASE = 'http://localhost:5055/api';
const j = async (res) => {
  const t = await res.text();
  try { return JSON.parse(t); } catch { return { raw: t }; }
};
const step = (s) => console.log(`\n=== ${s} ===`);

// wait for the server to come up
for (let i = 0; i < 40; i++) {
  try { await fetch(`${BASE}/health`); break; } catch { await new Promise(r => setTimeout(r, 250)); }
}

step('health');
console.log(await j(await fetch(`${BASE}/health`)));

for (const filePath of fileArgs) {
  const name = path.basename(filePath);
  const isText = /\.txt$/i.test(name);

  console.log(`\n\n##################  ${name}  ##################`);

  step('upload');
  const buf = fs.readFileSync(filePath);
  const form = new FormData();
  form.append(
    'file',
    new Blob([buf], { type: isText ? 'text/plain' : 'application/pdf' }),
    name
  );
  form.append('title', name.replace(/\.(pdf|txt)$/i, ''));

  const t0 = Date.now();
  const up = await j(await fetch(`${BASE}/exams/upload`, { method: 'POST', body: form }));
  if (up.error) {
    console.error('UPLOAD FAILED:', up.error);
    failures++;
    continue;
  }
  console.log(`parsed in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${up.exams.length} paper(s)`);
  up.exams.forEach((e) =>
    console.log(`  ${e.title.slice(0, 60)} | q=${e.questions} key=${e.withAnswers} review=${e.needsReview}`)
  );
  check('at least one paper created', up.exams.length >= 1);
  check('questions found', up.exams.every((e) => e.questions > 0));

  step('pick the first paper and read its key from the DB');
  const examId = up.exams[0].id;
  const detail = await j(await fetch(`${BASE}/exams/${examId}`));
  const keyByNumber = new Map(detail.questions.map((q) => [q.number, q.correctOption]));
  const keyed = detail.questions.filter((q) => q.correctOption).length;
  console.log(`  ${detail.questions.length} questions, ${keyed} with an answer key`);
  console.log(`  sections: ${detail.exam.sections.map((x) => `${x.name} (${detail.questions.filter((q) => q.sectionKey === x.key).length})`).join(', ')}`);
  check('most questions have a key', keyed / detail.questions.length > 0.9, `${keyed}/${detail.questions.length}`);

  step('start an attempt (user-chosen clock: 45 min, +2 / -0.5)');
  const started = await j(await fetch(`${BASE}/attempts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      examId,
      candidateName: 'Ankit',
      config: { timerMode: 'global', totalDurationMin: 45, marksPerQuestion: 2, negativeMark: 0.5 },
    }),
  }));
  if (started.error) {
    console.error('START FAILED:', started.error);
    failures++;
    continue;
  }
  const attemptId = started.attempt._id;
  console.log(`  attempt ${attemptId} | ${started.questions.length} questions served`);
  check('clock stored as chosen', started.attempt.config.totalDurationMin === 45);
  const leaked = started.questions.filter((q) => 'correctOption' in q || 'solution' in q);
  check('no answer key sent to the browser', leaked.length === 0, `${leaked.length} leaked`);

  step('answer it: half right, a quarter wrong, the rest blank');
  const responses = started.attempt.responses.map((r, i) => {
    const key = keyByNumber.get(r.number);
    const wrongKey = ['a', 'b', 'c', 'd'].find((k) => k !== key) || 'a';
    const n = started.attempt.responses.length;
    if (i < n * 0.5) return { question: r.question, selected: key, status: 'answered', timeSpentMs: 15000 + (i % 7) * 9000, visits: 1, answerChanges: 0 };
    if (i < n * 0.75) return { question: r.question, selected: wrongKey, status: 'answered', timeSpentMs: i % 3 === 0 ? 7000 : 62000, visits: 1, answerChanges: i % 5 === 0 ? 1 : 0 };
    if (i < n * 0.9) return { question: r.question, selected: null, status: 'not-answered', timeSpentMs: 6000, visits: 1, answerChanges: 0 };
    return { question: r.question, selected: null, status: 'not-visited', timeSpentMs: 0, visits: 0, answerChanges: 0 };
  });
  const saved = await j(await fetch(`${BASE}/attempts/${attemptId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ responses }),
  }));
  check('progress saved', saved.ok === true);

  step('submit and analyse');
  const submitted = await j(await fetch(`${BASE}/attempts/${attemptId}/submit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ responses }),
  }));
  if (submitted.error) {
    console.error('SUBMIT FAILED:', submitted.error);
    failures++;
    continue;
  }
  const R = submitted.result;
  console.log(`  score ${R.summary.score}/${R.summary.maxScore} (${R.summary.percentage}%) | accuracy ${R.summary.accuracy}% | negatives -${R.summary.negativeMarks} | time ${R.summary.totalTimeLabel}`);
  R.sections.forEach((x) =>
    console.log(`    ${x.name.padEnd(34)} ${String(x.score).padStart(6)}/${x.maxScore}  acc=${x.accuracy}%  ${x.timeLabel}`)
  );
  console.log('  quadrants:', R.speed.quadrants.map((q) => `${q.label}=${q.count}`).join('  '));
  console.log('  mistakes :', R.mistakes.map((m) => `${m.name}=${m.count}`).join('  ') || 'none');
  console.log('  advice   :');
  R.recommendations.forEach((x) => console.log(`    - ${x}`));

  check('score computed', typeof R.summary.score === 'number');
  check('every section reported', R.sections.length === detail.exam.sections.length);
  check('a row per question', R.questions.length === detail.questions.length);
  check('recommendations produced', R.recommendations.length > 0);
  check('marks add up', Math.abs(R.sections.reduce((a, x) => a + x.score, 0) - R.summary.score) < 0.01);

  step('result readable again after submit');
  const reread = await j(await fetch(`${BASE}/attempts/${attemptId}`));
  check('attempt marked submitted', reread.attempt.status === 'submitted');
  check('keys visible once finished', reread.questions.filter((q) => q.correctOption).length > 0);
}

step('progress across every attempt');
const prog = await j(await fetch(`${BASE}/analytics/progress`));
console.log(`  ${prog.attempts} attempts | average ${prog.averages.percentage}% | best ${prog.best?.percentage}%`);
check('progress covers each upload', prog.attempts === fileArgs.length);

step('clean up');
let removed = 0;
for (const name of fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []) {
  if (uploadsBefore.has(name)) continue;
  fs.rmSync(path.join(uploadsDir, name), { force: true });
  removed++;
}
console.log(`  removed ${removed} uploaded file(s)`);

console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
await mongo.stop();
process.exit(failures ? 1 : 0);
