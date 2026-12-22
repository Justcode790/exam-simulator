/**
 * Levelling: turns a run of attempts on one paper into XP, a level and badges.
 *
 * The point is not the points. A single score says little on its own - 48% on
 * a paper could be a first sitting or a slide backwards. XP rewards the things
 * that actually move a score up over a few weeks: accuracy, finishing the
 * paper, not bleeding marks to negative marking, and beating your own best.
 * That gives a learner a reason to re-sit a paper they have already seen.
 *
 * All of it is derived from attempts already in the database, so nothing extra
 * is stored and the numbers can be recomputed at any time.
 */

const round = (n, places = 1) => {
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/**
 * Cumulative XP needed to reach each level. Past the last one, levels keep
 * coming every STEP_XP so there is always a next rung.
 */
const LEVELS = [
  { level: 1, name: 'Beginner', at: 0 },
  { level: 2, name: 'Learner', at: 100 },
  { level: 3, name: 'Apprentice', at: 250 },
  { level: 4, name: 'Steady', at: 450 },
  { level: 5, name: 'Sharp', at: 700 },
  { level: 6, name: 'Skilled', at: 1000 },
  { level: 7, name: 'Strong', at: 1400 },
  { level: 8, name: 'Expert', at: 1900 },
  { level: 9, name: 'Master', at: 2500 },
  { level: 10, name: 'Topper', at: 3200 },
];
const STEP_XP = 900;

/** Where a cumulative XP total sits: level, name and progress to the next. */
export function levelFromXp(xp) {
  const total = Math.max(0, Math.round(xp || 0));

  let current = LEVELS[0];
  for (const rung of LEVELS) if (total >= rung.at) current = rung;

  let next;
  if (current.level < LEVELS[LEVELS.length - 1].level) {
    next = LEVELS[current.level]; // zero-indexed: the rung after `current`
  } else {
    // Past the named levels, keep going in equal steps.
    const last = LEVELS[LEVELS.length - 1];
    const extra = Math.floor((total - last.at) / STEP_XP);
    current = {
      level: last.level + extra,
      name: extra > 0 ? `Topper ${'★'.repeat(Math.min(extra, 5))}` : last.name,
      at: last.at + extra * STEP_XP,
    };
    next = { level: current.level + 1, name: 'Topper', at: current.at + STEP_XP };
  }

  const span = next.at - current.at;
  const into = total - current.at;

  return {
    xp: total,
    level: current.level,
    name: current.name,
    levelStartXp: current.at,
    nextLevel: next.level,
    nextName: next.name,
    nextLevelXp: next.at,
    xpIntoLevel: into,
    xpForNext: Math.max(0, next.at - total),
    progressPct: span > 0 ? round((into / span) * 100) : 0,
  };
}

/**
 * XP for one submitted attempt, with the reasons spelled out so the history
 * screen can show where the points came from rather than just a total.
 *
 * @param {object} summary - result.summary of the attempt
 * @param {object} context - { isPersonalBest, improvedOnPrevious }
 */
export function xpForAttempt(summary, context = {}) {
  if (!summary) return { total: 0, parts: [] };

  const parts = [];
  const add = (label, amount) => {
    if (amount > 0) parts.push({ label, xp: amount });
  };

  const scoreXp = Math.max(0, Math.round(summary.percentage || 0));
  add(`Scored ${round(summary.percentage || 0)}%`, scoreXp);

  // Accuracy is weighted on its own: answering 20 questions with 90% accuracy
  // is better practice than answering 60 with 50%.
  add('Accuracy bonus', Math.round((summary.accuracy || 0) / 5));

  if ((summary.attemptRate || 0) >= 90) add('Attempted almost the whole paper', 10);
  if ((summary.negativeMarks || 0) === 0 && (summary.attempted || 0) > 0) {
    add('No marks lost to wrong answers', 15);
  }
  if (context.isPersonalBest) add('New personal best', 25);
  else if (context.improvedOnPrevious) add('Beat your last attempt', 10);

  return { total: parts.reduce((n, p) => n + p.xp, 0), parts };
}

/**
 * Walk a paper's submitted attempts oldest-first and build the whole history:
 * per-attempt rows with XP, the running totals, the level and the badges.
 *
 * @param {Array} attempts - submitted Attempt documents, any order
 */
export function buildHistory(attempts) {
  const submitted = attempts
    .filter((a) => a.status === 'submitted' && a.result?.summary)
    .sort((a, b) => new Date(a.submittedAt || a.createdAt) - new Date(b.submittedAt || b.createdAt));

  let bestSoFar = -Infinity;
  let previous = null;
  let totalXp = 0;
  let streak = 0;
  let bestStreak = 0;

  const rows = submitted.map((a, i) => {
    const s = a.result.summary;
    const pct = s.percentage || 0;

    const isPersonalBest = i > 0 && pct > bestSoFar;
    const improvedOnPrevious = previous !== null && pct > previous;
    const xp = xpForAttempt(s, { isPersonalBest, improvedOnPrevious });

    if (improvedOnPrevious) {
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
    } else if (previous !== null) {
      streak = 0;
    }

    totalXp += xp.total;
    const delta = previous === null ? null : round(pct - previous);
    bestSoFar = Math.max(bestSoFar, pct);
    previous = pct;

    return {
      attemptId: a._id,
      index: i + 1,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      durationUsedMs: a.durationUsedMs || 0,
      config: {
        totalDurationMin: a.config?.totalDurationMin,
        marksPerQuestion: a.config?.marksPerQuestion,
        negativeMark: a.config?.negativeMark,
        timerMode: a.config?.timerMode,
      },
      score: s.score ?? 0,
      maxScore: s.maxScore ?? 0,
      percentage: pct,
      accuracy: s.accuracy ?? 0,
      attemptRate: s.attemptRate ?? 0,
      correct: s.correct ?? 0,
      wrong: s.wrong ?? 0,
      unattempted: s.unattempted ?? 0,
      total: s.total ?? 0,
      negativeMarks: s.negativeMarks ?? 0,
      timeMs: s.totalTimeMs ?? 0,
      timeLabel: s.totalTimeLabel || '',
      sections: (a.result.sections || []).map((x) => ({
        key: x.key,
        name: x.name,
        scoreRate: x.scoreRate,
        accuracy: x.accuracy,
      })),
      xp: xp.total,
      xpParts: xp.parts,
      xpAfter: totalXp,
      levelAfter: levelFromXp(totalXp).level,
      isPersonalBest,
      delta,
    };
  });

  const percentages = rows.map((r) => r.percentage);
  const level = levelFromXp(totalXp);

  // A level earned mid-run is worth calling out on the timeline.
  const levelUps = [];
  let seen = 1;
  for (const r of rows) {
    if (r.levelAfter > seen) {
      levelUps.push({ atAttempt: r.index, level: r.levelAfter, name: levelFromXp(r.xpAfter).name });
      seen = r.levelAfter;
    }
  }

  const totals = {
    attempts: rows.length,
    bestPercentage: percentages.length ? Math.max(...percentages) : null,
    worstPercentage: percentages.length ? Math.min(...percentages) : null,
    latestPercentage: percentages.length ? percentages[percentages.length - 1] : null,
    firstPercentage: percentages.length ? percentages[0] : null,
    averagePercentage: percentages.length
      ? round(percentages.reduce((n, p) => n + p, 0) / percentages.length)
      : null,
    bestScore: rows.length ? Math.max(...rows.map((r) => r.score)) : null,
    averageAccuracy: rows.length
      ? round(rows.reduce((n, r) => n + r.accuracy, 0) / rows.length)
      : null,
    totalTimeMs: rows.reduce((n, r) => n + r.timeMs, 0),
    totalMarksLost: round(rows.reduce((n, r) => n + r.negativeMarks, 0)),
    improvement: percentages.length >= 2
      ? round(percentages[percentages.length - 1] - percentages[0])
      : 0,
    improvingStreak: streak,
    bestStreak,
  };

  return { rows, totals, level, levelUps, badges: buildBadges(rows, totals, level) };
}

/** Milestones, both the ones already earned and the next ones to aim at. */
function buildBadges(rows, totals, level) {
  const any = (fn) => rows.some(fn);

  const defs = [
    { key: 'first', name: 'First sitting', hint: 'Finish this paper once', earned: rows.length >= 1 },
    { key: 'three', name: 'Three times round', hint: 'Finish it three times', earned: rows.length >= 3 },
    { key: 'ten', name: 'Ten attempts', hint: 'Finish it ten times', earned: rows.length >= 10 },
    { key: 'half', name: 'Half marks', hint: 'Score 50% or more', earned: (totals.bestPercentage ?? 0) >= 50 },
    { key: 'threequarters', name: 'Three quarters', hint: 'Score 75% or more', earned: (totals.bestPercentage ?? 0) >= 75 },
    { key: 'ninety', name: '90 club', hint: 'Score 90% or more', earned: (totals.bestPercentage ?? 0) >= 90 },
    { key: 'clean', name: 'Clean sheet', hint: 'Finish with no marks lost to wrong answers', earned: any((r) => r.negativeMarks === 0 && r.correct + r.wrong > 0) },
    { key: 'sweep', name: 'Full sweep', hint: 'Attempt every question in the paper', earned: any((r) => r.attemptRate >= 100) },
    { key: 'sniper', name: 'Sniper', hint: 'Finish an attempt at 90% accuracy or better', earned: any((r) => r.accuracy >= 90) },
    { key: 'climbing', name: 'Climbing', hint: 'Improve on two attempts in a row', earned: totals.bestStreak >= 2 },
    { key: 'comeback', name: 'Up 20 points', hint: 'Beat your first attempt by 20% or more', earned: totals.improvement >= 20 },
    { key: 'levelfive', name: 'Level 5', hint: 'Reach level 5 on this paper', earned: level.level >= 5 },
  ];

  return defs.map((d) => ({ ...d, earned: Boolean(d.earned) }));
}

export { LEVELS, round };
