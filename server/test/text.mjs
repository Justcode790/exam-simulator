/* Checks the plain-text reader against a file using every supported variation. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestText } from '../src/services/ingest.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const given = process.argv[2] || path.join(here, 'sample-questions.txt');
const file = [given, path.resolve(repoRoot, given)].find((c) => fs.existsSync(c));
if (!file) {
  console.error(`No such file: ${given}`);
  process.exit(1);
}
const content = fs.readFileSync(file, 'utf8');
const { papers, report } = await ingestText(content);

console.log('papers:', papers.length, '| questions:', report.detectedQuestions, '| answers:', report.answersFound);
if (report.notes.length) console.log('notes:', report.notes);

let failures = 0;
const expect = (label, actual, wanted) => {
  const ok = actual === wanted;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}: got ${JSON.stringify(actual)}${ok ? '' : ` want ${JSON.stringify(wanted)}`}`);
};

for (const p of papers) {
  console.log(`\npaper "${p.title || '(untitled)'}" — sections: ${p.sections.map(s => `${s.name}[${s.key}]`).join(', ')}`);
  for (const q of p.questions) {
    console.log(`\n  Q${q.number} [${q.sectionKey}] key=${q.correctOption} opts=${q.options.length}${q.warnings.length ? ' WARN: ' + q.warnings.join('; ') : ''}`);
    console.log(`    stem: ${q.stem.slice(0, 90)}`);
    q.options.forEach(o => console.log(`     (${o.key}) ${o.text.slice(0, 64)}`));
  }
}

const all = papers.flatMap(p => p.questions);
const byNum = new Map(all.map(q => [q.number, q]));

console.log('\n--- assertions ---');
expect('questions found', all.length, 8);
expect('Q1 answer from "Ans: B"', byNum.get(1)?.correctOption, 'b');
expect('Q1 solution captured', (byNum.get(1)?.solution || '').startsWith('320 x 15/100'), true);
expect('Q2 "A)" style options', byNum.get(2)?.options.length, 4);
expect('Q2 answer from "Answer: B"', byNum.get(2)?.correctOption, 'b');
expect('Q3 "A." style answer from "Ans - C"', byNum.get(3)?.correctOption, 'c');
expect('Q4 numeric options map to a-d', byNum.get(4)?.options.map(o => o.key).join(''), 'abcd');
expect('Q4 answer "2" maps to b', byNum.get(4)?.correctOption, 'b');
expect('Q5 answer from leading *', byNum.get(5)?.correctOption, 'c');
expect('Q5 star stripped from option text', byNum.get(5)?.options.find(o => o.key === 'c')?.text, 'Acommodate');
expect('Q6 wrapped option text joined', byNum.get(6)?.options.find(o => o.key === 'a')?.text, 'The committee have decided to postpone the meeting');
expect('Q7 answer from key block', byNum.get(7)?.correctOption, 'b');
expect('Q8 answer from key block', byNum.get(8)?.correctOption, 'b');
expect('three sections detected', papers[0].sections.length, 3);
expect('custom section key for English', papers[0].sections.some(s => s.key === 'english'), true);
expect('every question has 4 options', all.every(q => q.options.length === 4), true);
expect('every question has an answer', all.every(q => q.correctOption), true);

console.log(failures ? `\n${failures} ASSERTION(S) FAILED` : '\nALL TEXT ASSERTIONS PASSED');
process.exit(failures ? 1 : 0);
