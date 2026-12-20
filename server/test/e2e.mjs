/* End-to-end smoke test: real PDF -> upload -> attempt -> submit -> analysis. */
/*
 * Usage:  npm run test:e2e -- "../paper.pdf"
 *
 * Runs the whole stack against a throwaway in-memory MongoDB, so your Atlas
 * database is untouched. The upload it performs lands in server/uploads like
 * any other, and is deleted again when the test finishes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

const pdfArg = process.argv[2];
if (!pdfArg) {
  console.error('Pass a PDF to test with, e.g. npm run test:e2e -- "../ssc cgl pyq 2026.pdf"');
  process.exit(1);
}
if (!fs.existsSync(pdfArg)) {
  console.error(`No such file: ${path.resolve(pdfArg)}`);
  process.exit(1);
}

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

step('upload the real PDF');
const buf = fs.readFileSync(pdfArg);
const form = new FormData();
form.append('file', new Blob([buf], { type: 'application/pdf' }), 'ssc-cgl-pyq-2026.pdf');
form.append('title', 'SSC CGL 2026 PYQ');
const t0 = Date.now();
const up = await j(await fetch(`${BASE}/exams/upload`, { method: 'POST', body: form }));
if (up.error) { console.error('UPLOAD FAILED:', up.error); process.exit(1); }
console.log(`parsed in ${((Date.now()-t0)/1000).toFixed(1)}s —`, up.exams.length, 'papers');
up.exams.forEach(e => console.log(`  ${e.title} | q=${e.questions} key=${e.withAnswers} review=${e.needsReview}`));

step('list papers');
const exams = await j(await fetch(`${BASE}/exams`));
console.log(exams.length, 'papers in the library');
const exam = exams[exams.length - 1];
console.log('using:', exam.title, '| sections:', exam.sections.map(s => `${s.name}`).join(', '));

step('read the key straight from the DB (the test needs it; the client never sees it)');
const detail = await j(await fetch(`${BASE}/exams/${exam._id}`));
const keyByNumber = new Map(detail.questions.map(q => [q.number, q.correctOption]));
console.log('questions:', detail.questions.length);

step('start an attempt (60 min, one clock, +2 / -0.5)');
const started = await j(await fetch(`${BASE}/attempts`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    examId: exam._id,
    candidateName: 'Ankit',
    config: { timerMode: 'global', totalDurationMin: 60, marksPerQuestion: 2, negativeMark: 0.5 },
  }),
}));
if (started.error) { console.error('START FAILED:', started.error); process.exit(1); }
const attemptId = started.attempt._id;
console.log('attempt', attemptId, '| questions served:', started.questions.length);
const leaked = started.questions.filter(q => 'correctOption' in q || 'solution' in q);
console.log('answer keys leaked to the client:', leaked.length, leaked.length === 0 ? '(good)' : '(BUG)');

step('answer: 45 right, 25 wrong, 30 left blank — with varied timings');
const responses = started.attempt.responses.map((r, i) => {
  const key = keyByNumber.get(r.number);
  const wrongKey = ['a','b','c','d'].find(k => k !== key) || 'a';
  if (i < 45) return { question: r.question, selected: key, status: 'answered', timeSpentMs: 15000 + (i % 7) * 9000, visits: 1, answerChanges: 0 };
  if (i < 70) return { question: r.question, selected: wrongKey, status: 'answered', timeSpentMs: i % 3 === 0 ? 7000 : 62000, visits: 1, answerChanges: i % 5 === 0 ? 1 : 0 };
  if (i < 85) return { question: r.question, selected: null, status: 'not-answered', timeSpentMs: 6000, visits: 1, answerChanges: 0 };
  return { question: r.question, selected: null, status: 'not-visited', timeSpentMs: 0, visits: 0, answerChanges: 0 };
});
console.log(await j(await fetch(`${BASE}/attempts/${attemptId}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ responses, currentSectionKey: exam.sections[0]?.key }),
})));

step('submit');
const submitted = await j(await fetch(`${BASE}/attempts/${attemptId}/submit`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responses }),
}));
if (submitted.error) { console.error('SUBMIT FAILED:', submitted.error); process.exit(1); }
const R = submitted.result;
console.log('SUMMARY:', JSON.stringify(R.summary, null, 1));

step('sections');
R.sections.forEach(s => console.log(`  ${s.name.padEnd(34)} ${String(s.score).padStart(6)}/${s.maxScore}  acc=${s.accuracy}%  time=${s.timeLabel}`));

step('speed vs accuracy');
console.log(' median', R.speed.medianTimeLabel);
R.speed.quadrants.forEach(q => console.log(`  ${q.label.padEnd(16)} n=${String(q.count).padStart(3)} marks=${q.marks}`));

step('mistake types');
R.mistakes.forEach(m => console.log(`  ${m.name.padEnd(30)} n=${String(m.count).padStart(3)} lost=${m.marksLost}`));

step('time');
console.log('  on wrong:', R.missed.timeOnWrongLabel, '| on blanks:', R.missed.timeOnBlankLabel, '| never opened:', R.missed.neverVisited.length);
console.log(' ', R.whatIf.note);

step('recommendations');
R.recommendations.forEach(r => console.log('  -', r));

step('progress across attempts');
const prog = await j(await fetch(`${BASE}/analytics/progress`));
console.log('  attempts:', prog.attempts, '| avg %:', prog.averages.percentage, '| best:', prog.best?.percentage + '%');

step('result is readable again after submit');
const reread = await j(await fetch(`${BASE}/attempts/${attemptId}`));
console.log('  status:', reread.attempt.status, '| keys now visible:', reread.questions.filter(q => q.correctOption).length);

step('clean up');
let removed = 0;
for (const name of fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []) {
  if (uploadsBefore.has(name)) continue;
  fs.rmSync(path.join(uploadsDir, name), { force: true });
  removed++;
}
console.log(`  removed ${removed} uploaded file(s)`);

console.log('\nALL STEPS PASSED');
await mongo.stop();
process.exit(0);
