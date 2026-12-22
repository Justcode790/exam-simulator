/*
 * Checks the per-paper history: GET /api/exams/:id/history, and the level
 * fields GET /api/exams puts on each card.
 *
 * Usage:  npm run test:history
 *
 * Uploads the sample .txt paper to a throwaway in-memory MongoDB, sits it
 * three times with improving answers, and asserts the marks, the XP, the
 * level-ups and the milestones that come back. Your Atlas database is
 * untouched.
 */
import fs from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server';

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri('mocktest');
process.env.PORT = '5077';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

await import('../src/index.js');

const BASE = 'http://localhost:5077/api';
const j = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { raw: t.slice(0, 300) }; } };

for (let i = 0; i < 60; i++) {
  try { await fetch(`${BASE}/health`); break; } catch { await new Promise((r) => setTimeout(r, 250)); }
}

let fails = 0;
const check = (label, ok, detail = '') => { if (!ok) fails++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`); };

// --- upload the sample text paper -------------------------------------
const file = process.argv[2] || 'test/sample-questions.txt';
const buf = fs.readFileSync(file);
const form = new FormData();
form.append('file', new Blob([buf], { type: 'text/plain' }), 'sample-questions.txt');
form.append('title', 'History check paper');
const up = await j(await fetch(`${BASE}/exams/upload`, { method: 'POST', body: form }));
if (up.error) { console.error('upload failed:', up.error); process.exit(1); }
const examId = up.exams[0].id;
console.log(`\nuploaded: ${up.exams[0].questions} questions`);

const detail = await j(await fetch(`${BASE}/exams/${examId}`));
const keyByNumber = new Map(detail.questions.map((q) => [q.number, q.correctOption]));

// --- three sittings, improving ----------------------------------------
const sit = async (correctShare, attemptShare) => {
  const started = await j(await fetch(`${BASE}/attempts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ examId, config: { totalDurationMin: 30, marksPerQuestion: 2, negativeMark: 0.5 } }),
  }));
  const responses = started.attempt.responses.map((r, i) => {
    const key = keyByNumber.get(r.number);
    const answer = i / started.attempt.responses.length < attemptShare
      ? (i / started.attempt.responses.length < correctShare ? key : (key === 'a' ? 'b' : 'a'))
      : null;
    return { question: r.question, selected: answer, status: answer ? 'answered' : 'not-answered', timeSpentMs: 20000 + i * 500, visits: 1, answerChanges: 0 };
  });
  const done = await j(await fetch(`${BASE}/attempts/${started.attempt._id}/submit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responses }),
  }));
  return done.result.summary;
};

console.log('\n=== three sittings ===');
for (const [c, a] of [[0.4, 0.8], [0.6, 0.9], [0.85, 1.0]]) {
  const s = await sit(c, a);
  console.log(`  score ${s.score}/${s.maxScore} (${s.percentage}%) accuracy ${s.accuracy}% attempted ${s.attemptRate}%`);
  await new Promise((r) => setTimeout(r, 30)); // keep submittedAt ordering distinct
}

// --- one unfinished attempt -------------------------------------------
await j(await fetch(`${BASE}/attempts`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ examId, config: { totalDurationMin: 30 } }),
}));

// --- the list ----------------------------------------------------------
console.log('\n=== GET /api/exams (card fields) ===');
const list = await j(await fetch(`${BASE}/exams`));
const card = list.find((e) => String(e._id) === String(examId));
console.log(JSON.stringify(card.attemptStats, null, 2));
check('card reports 3 attempts', card.attemptStats.attempts === 3, String(card.attemptStats.attempts));
check('card has a level', card.attemptStats.level >= 1);
check('card has xp', card.attemptStats.xp > 0, `${card.attemptStats.xp} XP`);
check('card has best percentage', typeof card.attemptStats.bestPercentage === 'number');
check('improvement is positive', card.attemptStats.improvement > 0, `${card.attemptStats.improvement}%`);
check('progress 0-100', card.attemptStats.progressPct >= 0 && card.attemptStats.progressPct <= 100);

// --- the history -------------------------------------------------------
console.log('\n=== GET /api/exams/:id/history ===');
const h = await j(await fetch(`${BASE}/exams/${examId}/history`));
console.log('level:  ', JSON.stringify(h.level));
console.log('totals: ', JSON.stringify(h.totals));
console.log('levelUps:', JSON.stringify(h.levelUps));
console.log('unfinished:', h.unfinished.length);
console.log('rows:');
for (const r of h.attempts) {
  console.log(`  #${r.index} ${r.percentage}% delta=${r.delta} xp=+${r.xp} (after ${r.xpAfter}, lv ${r.levelAfter}) PB=${r.isPersonalBest} parts=${r.xpParts.map((x) => x.label).join(' | ')}`);
}
console.log('badges earned:', h.badges.filter((b) => b.earned).map((b) => b.name).join(', ') || '(none)');
console.log('badges locked:', h.badges.filter((b) => !b.earned).map((b) => b.name).join(', ') || '(none)');

check('history has 3 rows', h.attempts.length === 3);
check('rows are oldest first', h.attempts[0].index === 1 && h.attempts[2].index === 3);
check('first row has no delta', h.attempts[0].delta === null);
check('later rows have a delta', typeof h.attempts[1].delta === 'number');
check('personal best flagged on the last', h.attempts[2].isPersonalBest === true);
check('xp accumulates', h.attempts[2].xpAfter > h.attempts[0].xpAfter);
check('level xp matches last row', h.level.xp === h.attempts[2].xpAfter, `${h.level.xp} vs ${h.attempts[2].xpAfter}`);
check('one unfinished attempt listed', h.unfinished.length === 1);
check('exam title carried', Boolean(h.exam.title));
check('question count carried', h.exam.totalQuestions > 0, String(h.exam.totalQuestions));
check('badges present', h.badges.length > 0);
check('"First sitting" earned', h.badges.find((b) => b.key === 'first')?.earned === true);
check('xp parts explain each attempt', h.attempts.every((r) => r.xpParts.length > 0));
check('section rows carried', Array.isArray(h.attempts[0].sections));

// --- 404 ---------------------------------------------------------------
const missing = await fetch(`${BASE}/exams/507f1f77bcf86cd799439011/history`);
check('unknown paper gives 404', missing.status === 404, String(missing.status));

// --- deleting an attempt rolls the XP back ------------------------------
await fetch(`${BASE}/attempts/${h.attempts[2].attemptId}`, { method: 'DELETE' });
const after = await j(await fetch(`${BASE}/exams/${examId}/history`));
check('deleting an attempt lowers the XP', after.level.xp < h.level.xp, `${after.level.xp} < ${h.level.xp}`);
check('deleting an attempt leaves 2 rows', after.attempts.length === 2);

console.log(`\n${fails ? `${fails} FAILURE(S)` : 'all checks passed'}`);
await mongo.stop();
process.exit(fails ? 1 : 0);
