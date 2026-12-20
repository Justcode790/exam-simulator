/**
 * Scores an attempt and builds the full analysis.
 *
 * The scoring half is plain arithmetic. The analysis half exists to answer the
 * question a mock test is actually taken to answer: where did the marks go, and
 * what should change next time.
 */

const round = (n, places = 2) => {
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
};
const pct = (part, whole) => (whole > 0 ? round((part / whole) * 100, 1) : 0);
const ms = (n) => Math.max(0, Math.round(n || 0));

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const fmtDuration = (milliseconds) => {
  const total = Math.round(milliseconds / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
};

/* ------------------------------------------------------------------ *
 * Scoring
 * ------------------------------------------------------------------ */

/**
 * @param {object} attempt - the Attempt document
 * @param {Array} questions - Question documents for the exam
 * @param {object} config - marking scheme chosen for this attempt
 */
export function scoreAttempt(attempt, questions, config) {
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  const marksFor = (sectionKey) =>
    config.sectionMarks?.[sectionKey] ?? { marksPerQuestion: config.marksPerQuestion, negativeMark: config.negativeMark };

  const rows = [];

  for (const r of attempt.responses) {
    const q = byId.get(String(r.question));
    if (!q) continue;

    const scheme = marksFor(q.sectionKey);
    const answered = Boolean(r.selected);
    // A question with no key in the PDF cannot be marked either way.
    const keyed = Boolean(q.correctOption);
    const isCorrect = answered && keyed ? r.selected === q.correctOption : null;

    let marks = 0;
    if (answered && isCorrect === true) marks = scheme.marksPerQuestion;
    else if (answered && isCorrect === false) marks = -scheme.negativeMark;

    rows.push({
      questionId: String(q._id),
      number: q.number,
      sectionKey: q.sectionKey,
      topic: q.topic || '',
      difficulty: q.difficulty || '',
      stem: q.stem,
      options: q.options,
      solution: q.solution,
      correctOption: q.correctOption,
      selected: r.selected || null,
      status: r.status,
      answered,
      keyed,
      isCorrect,
      marks,
      maxMarks: scheme.marksPerQuestion,
      timeSpentMs: ms(r.timeSpentMs),
      visits: r.visits || 0,
      answerChanges: r.answerChanges || 0,
    });
  }

  rows.sort((a, b) => a.number - b.number);
  return rows;
}

/* ------------------------------------------------------------------ *
 * Analysis
 * ------------------------------------------------------------------ */

function sectionBreakdown(rows, sections) {
  const known = sections?.length
    ? sections
    : [...new Set(rows.map((r) => r.sectionKey))].map((key, i) => ({ key, name: key, order: i }));

  return known
    .map((s) => {
      const items = rows.filter((r) => r.sectionKey === s.key);
      if (!items.length) return null;

      const correct = items.filter((r) => r.isCorrect === true);
      const wrong = items.filter((r) => r.isCorrect === false);
      const attempted = items.filter((r) => r.answered);
      const timeMs = items.reduce((n, r) => n + r.timeSpentMs, 0);
      const score = items.reduce((n, r) => n + r.marks, 0);
      const maxScore = items.reduce((n, r) => n + r.maxMarks, 0);

      return {
        key: s.key,
        name: s.name || s.key,
        total: items.length,
        attempted: attempted.length,
        unattempted: items.length - attempted.length,
        correct: correct.length,
        wrong: wrong.length,
        score: round(score),
        maxScore: round(maxScore),
        accuracy: pct(correct.length, attempted.length),
        attemptRate: pct(attempted.length, items.length),
        scoreRate: pct(score, maxScore),
        timeMs,
        timeLabel: fmtDuration(timeMs),
        avgTimePerQuestionMs: items.length ? Math.round(timeMs / items.length) : 0,
        avgTimeCorrectMs: correct.length
          ? Math.round(correct.reduce((n, r) => n + r.timeSpentMs, 0) / correct.length)
          : 0,
        avgTimeWrongMs: wrong.length
          ? Math.round(wrong.reduce((n, r) => n + r.timeSpentMs, 0) / wrong.length)
          : 0,
        negativeMarks: round(Math.abs(wrong.reduce((n, r) => n + Math.min(0, r.marks), 0))),
      };
    })
    .filter(Boolean);
}

/**
 * Sort every attempted question into one of four boxes by speed and outcome.
 * This is the single most useful view in mock analysis: it separates careless
 * errors from knowledge gaps, and shows which correct answers cost too much
 * time to be worth repeating.
 */
function speedAccuracy(rows) {
  const attempted = rows.filter((r) => r.answered && r.isCorrect !== null);
  const cutoff = median(attempted.map((r) => r.timeSpentMs)) || 0;

  const bucket = (fast, correct) =>
    attempted.filter((r) => (r.timeSpentMs <= cutoff) === fast && r.isCorrect === correct);

  const pack = (items, label, meaning) => ({
    label,
    meaning,
    count: items.length,
    share: pct(items.length, attempted.length),
    timeMs: items.reduce((n, r) => n + r.timeSpentMs, 0),
    marks: round(items.reduce((n, r) => n + r.marks, 0)),
    questions: items.map((r) => r.number),
  });

  return {
    medianTimeMs: Math.round(cutoff),
    medianTimeLabel: fmtDuration(cutoff),
    quadrants: [
      pack(bucket(true, true), 'Fast & correct', 'Your strength. Keep attempting these first.'),
      pack(bucket(false, true), 'Slow & correct', 'Marks earned, but at a heavy time cost.'),
      pack(bucket(true, false), 'Fast & wrong', 'Careless errors or guesses. Cheapest marks to recover.'),
      pack(bucket(false, false), 'Slow & wrong', 'Worst case: time spent and marks lost. Learn to skip these.'),
    ],
  };
}

/** Name the kind of mistake behind each wrong answer. */
function mistakeTypes(rows) {
  const attempted = rows.filter((r) => r.answered && r.isCorrect !== null);
  const cutoff = median(attempted.map((r) => r.timeSpentMs)) || 0;
  const wrong = attempted.filter((r) => r.isCorrect === false);

  const silly = wrong.filter((r) => r.timeSpentMs < cutoff * 0.5 && r.answerChanges === 0);
  const guess = wrong.filter((r) => r.timeSpentMs < 12000 && r.visits <= 1);
  const conceptual = wrong.filter((r) => r.timeSpentMs >= cutoff);
  const flipped = wrong.filter((r) => r.answerChanges > 0);
  const overthought = attempted.filter((r) => r.isCorrect === true && r.timeSpentMs > cutoff * 2);

  const entry = (name, items, advice) => ({
    name,
    count: items.length,
    questions: items.map((r) => r.number),
    marksLost: round(Math.abs(items.reduce((n, r) => n + Math.min(0, r.marks), 0))),
    advice,
  });

  return [
    entry('Careless mistakes', silly, 'Answered quickly and got it wrong. Re-read the question stem before marking.'),
    entry('Likely guesses', guess, 'Marked in under 12 seconds on a single visit. Guessing costs more than it returns under negative marking.'),
    entry('Concept gaps', conceptual, 'Time was spent and the answer was still wrong. These are the topics to revise.'),
    entry('Changed to a wrong answer', flipped, 'Your first instinct was changed. Only revise an answer when you have a concrete reason.'),
    entry('Overthought but correct', overthought, 'Right answer, more than double the median time. Practise these for speed.'),
  ].filter((e) => e.count > 0);
}

function groupBy(rows, pick, label) {
  const groups = new Map();
  for (const r of rows) {
    const key = pick(r);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  return [...groups.entries()]
    .map(([key, items]) => {
      const attempted = items.filter((r) => r.answered);
      const correct = items.filter((r) => r.isCorrect === true);
      const timeMs = items.reduce((n, r) => n + r.timeSpentMs, 0);
      return {
        [label]: key,
        total: items.length,
        attempted: attempted.length,
        correct: correct.length,
        wrong: attempted.length - correct.length,
        accuracy: pct(correct.length, attempted.length),
        score: round(items.reduce((n, r) => n + r.marks, 0)),
        timeMs,
        timeLabel: fmtDuration(timeMs),
        questions: items.map((r) => r.number),
      };
    })
    .sort((a, b) => a.accuracy - b.accuracy);
}

/** Marks that were available but missed, ranked by how cheap they were. */
function missedOpportunities(rows) {
  const attempted = rows.filter((r) => r.answered);
  const cutoff = median(attempted.map((r) => r.timeSpentMs)) || 0;

  // Questions opened, left blank, and quickly abandoned: easy marks walked past.
  const skippedAfterReading = rows
    .filter((r) => !r.answered && r.visits > 0)
    .map((r) => ({
      number: r.number,
      sectionKey: r.sectionKey,
      timeSpentMs: r.timeSpentMs,
      timeLabel: fmtDuration(r.timeSpentMs),
      correctOption: r.correctOption,
    }))
    .sort((a, b) => b.timeSpentMs - a.timeSpentMs);

  const timeOnWrongMs = rows
    .filter((r) => r.isCorrect === false)
    .reduce((n, r) => n + r.timeSpentMs, 0);
  const timeOnBlankMs = rows.filter((r) => !r.answered).reduce((n, r) => n + r.timeSpentMs, 0);

  return {
    skippedAfterReading,
    neverVisited: rows.filter((r) => r.visits === 0).map((r) => r.number),
    timeOnWrongMs,
    timeOnWrongLabel: fmtDuration(timeOnWrongMs),
    timeOnBlankMs,
    timeOnBlankLabel: fmtDuration(timeOnBlankMs),
    recoverableTimeMs: timeOnWrongMs + timeOnBlankMs,
    recoverableTimeLabel: fmtDuration(timeOnWrongMs + timeOnBlankMs),
    medianTimeMs: Math.round(cutoff),
  };
}

/** Plain-language next steps, derived from the numbers above. */
function buildRecommendations({ summary, sections, speed, mistakes, missed }) {
  const out = [];

  const weakest = [...sections].sort((a, b) => a.scoreRate - b.scoreRate)[0];
  const strongest = [...sections].sort((a, b) => b.scoreRate - a.scoreRate)[0];
  if (weakest && strongest && weakest.key !== strongest.key) {
    out.push(
      `${weakest.name} is your weakest section at ${weakest.scoreRate}% of its marks, against ${strongest.scoreRate}% in ${strongest.name}. Put your next few study sessions here.`
    );
  }

  if (summary.accuracy < 75 && summary.attempted > 0) {
    out.push(
      `Accuracy is ${summary.accuracy}%. Under this marking scheme you lost ${summary.negativeMarks} marks to wrong answers — attempting fewer, surer questions would have scored more.`
    );
  } else if (summary.accuracy >= 85 && summary.attemptRate < 75) {
    out.push(
      `Accuracy is high (${summary.accuracy}%) but you only attempted ${summary.attemptRate}% of the paper. You can afford to attempt more.`
    );
  }

  const slowWrong = speed.quadrants.find((q) => q.label === 'Slow & wrong');
  if (slowWrong?.count) {
    out.push(
      `${slowWrong.count} question(s) took above-median time and were still wrong, costing ${fmtDuration(slowWrong.timeMs)} and ${Math.abs(slowWrong.marks)} marks. Learning to abandon these is the fastest way to raise your score.`
    );
  }

  const careless = mistakes.find((m) => m.name === 'Careless mistakes');
  if (careless?.count) {
    out.push(
      `${careless.count} careless error(s) cost ${careless.marksLost} marks on questions you answered in under half the median time.`
    );
  }

  if (missed.neverVisited.length) {
    out.push(
      `You never opened ${missed.neverVisited.length} question(s). Keep 2-3 minutes at the end to sweep the paper for anything unseen.`
    );
  }

  const slowSection = [...sections].sort((a, b) => b.avgTimePerQuestionMs - a.avgTimePerQuestionMs)[0];
  if (slowSection && sections.length > 1) {
    out.push(
      `${slowSection.name} ate the most time per question (${fmtDuration(slowSection.avgTimePerQuestionMs)} each). Set a hard cap for it in your next attempt.`
    );
  }

  if (!out.length) out.push('A strong, balanced attempt. Keep the same pacing and push for a harder paper next.');
  return out;
}

/**
 * Build the complete result for a submitted attempt.
 */
export function buildResult({ attempt, questions, exam, config }) {
  const rows = scoreAttempt(attempt, questions, config);

  const attempted = rows.filter((r) => r.answered);
  const correct = rows.filter((r) => r.isCorrect === true);
  const wrong = rows.filter((r) => r.isCorrect === false);
  const unkeyed = rows.filter((r) => r.answered && !r.keyed);

  const score = rows.reduce((n, r) => n + r.marks, 0);
  const maxScore = rows.reduce((n, r) => n + r.maxMarks, 0);
  const totalTimeMs = rows.reduce((n, r) => n + r.timeSpentMs, 0);

  const summary = {
    score: round(score),
    maxScore: round(maxScore),
    percentage: pct(score, maxScore),
    total: rows.length,
    attempted: attempted.length,
    unattempted: rows.length - attempted.length,
    correct: correct.length,
    wrong: wrong.length,
    unkeyed: unkeyed.length,
    accuracy: pct(correct.length, attempted.length),
    attemptRate: pct(attempted.length, rows.length),
    negativeMarks: round(Math.abs(wrong.reduce((n, r) => n + Math.min(0, r.marks), 0))),
    positiveMarks: round(correct.reduce((n, r) => n + r.marks, 0)),
    totalTimeMs,
    totalTimeLabel: fmtDuration(totalTimeMs),
    avgTimePerQuestionMs: rows.length ? Math.round(totalTimeMs / rows.length) : 0,
    avgTimePerAttemptedMs: attempted.length
      ? Math.round(attempted.reduce((n, r) => n + r.timeSpentMs, 0) / attempted.length)
      : 0,
  };

  const sections = sectionBreakdown(rows, exam?.sections);
  const speed = speedAccuracy(rows);
  const mistakes = mistakeTypes(rows);
  const missed = missedOpportunities(rows);

  // What the same paper would have scored with no wrong answers attempted:
  // shows the value of better question selection rather than more knowledge.
  const scoreWithoutWrongAttempts = round(summary.positiveMarks);

  return {
    summary,
    sections,
    speed,
    mistakes,
    missed,
    byDifficulty: groupBy(rows.filter((r) => r.difficulty), (r) => r.difficulty, 'difficulty'),
    byTopic: groupBy(rows.filter((r) => r.topic), (r) => r.topic, 'topic'),
    whatIf: {
      scoreWithoutWrongAttempts,
      marksRecoverable: round(summary.negativeMarks),
      note: `Skipping every question you got wrong would have scored ${scoreWithoutWrongAttempts} instead of ${summary.score}.`,
    },
    slowest: [...rows].sort((a, b) => b.timeSpentMs - a.timeSpentMs).slice(0, 10).map((r) => ({
      number: r.number,
      sectionKey: r.sectionKey,
      timeLabel: fmtDuration(r.timeSpentMs),
      timeSpentMs: r.timeSpentMs,
      isCorrect: r.isCorrect,
    })),
    questions: rows,
    recommendations: buildRecommendations({ summary, sections, speed, mistakes, missed }),
    config,
    generatedAt: new Date().toISOString(),
  };
}

export { fmtDuration, round, pct };
