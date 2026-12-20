import express from 'express';
import Attempt from '../models/Attempt.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = express.Router();

const round = (n, p = 1) => {
  const f = 10 ** p;
  return Math.round((n + Number.EPSILON) * f) / f;
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * GET /api/analytics/progress
 *
 * How the scores move across every submitted attempt: the view that shows
 * whether the practice is working.
 */
router.get(
  '/progress',
  asyncHandler(async (_req, res) => {
    const attempts = await Attempt.find({ status: 'submitted' })
      .sort({ submittedAt: 1 })
      .populate('exam', 'title')
      .lean();

    const timeline = attempts.map((a, i) => ({
      index: i + 1,
      attemptId: a._id,
      examTitle: a.exam?.title || 'Untitled paper',
      submittedAt: a.submittedAt,
      score: a.result?.summary?.score ?? 0,
      maxScore: a.result?.summary?.maxScore ?? 0,
      percentage: a.result?.summary?.percentage ?? 0,
      accuracy: a.result?.summary?.accuracy ?? 0,
      attemptRate: a.result?.summary?.attemptRate ?? 0,
      negativeMarks: a.result?.summary?.negativeMarks ?? 0,
      timeMs: a.result?.summary?.totalTimeMs ?? 0,
      sections: (a.result?.sections || []).map((s) => ({
        key: s.key,
        name: s.name,
        scoreRate: s.scoreRate,
        accuracy: s.accuracy,
      })),
    }));

    // Rolling view of each section across all attempts.
    const sectionTotals = new Map();
    for (const a of attempts) {
      for (const s of a.result?.sections || []) {
        if (!sectionTotals.has(s.key)) {
          sectionTotals.set(s.key, { key: s.key, name: s.name, scoreRates: [], accuracies: [], marksLost: 0 });
        }
        const bucket = sectionTotals.get(s.key);
        bucket.scoreRates.push(s.scoreRate);
        bucket.accuracies.push(s.accuracy);
        bucket.marksLost += s.negativeMarks || 0;
      }
    }

    const sections = [...sectionTotals.values()]
      .map((s) => ({
        key: s.key,
        name: s.name,
        avgScoreRate: round(mean(s.scoreRates)),
        avgAccuracy: round(mean(s.accuracies)),
        marksLostTotal: round(s.marksLost),
        trend: s.scoreRates.length >= 2
          ? round(s.scoreRates[s.scoreRates.length - 1] - s.scoreRates[0])
          : 0,
      }))
      .sort((a, b) => a.avgScoreRate - b.avgScoreRate);

    // Which mistake types keep coming back.
    const mistakeTotals = new Map();
    for (const a of attempts) {
      for (const m of a.result?.mistakes || []) {
        const prev = mistakeTotals.get(m.name) || { name: m.name, count: 0, marksLost: 0, advice: m.advice };
        prev.count += m.count;
        prev.marksLost += m.marksLost || 0;
        mistakeTotals.set(m.name, prev);
      }
    }

    const best = timeline.reduce(
      (acc, t) => (acc === null || t.percentage > acc.percentage ? t : acc),
      null
    );

    res.json({
      attempts: timeline.length,
      timeline,
      sections,
      recurringMistakes: [...mistakeTotals.values()].sort((a, b) => b.marksLost - a.marksLost),
      averages: {
        percentage: round(mean(timeline.map((t) => t.percentage))),
        accuracy: round(mean(timeline.map((t) => t.accuracy))),
        attemptRate: round(mean(timeline.map((t) => t.attemptRate))),
        negativeMarks: round(mean(timeline.map((t) => t.negativeMarks))),
      },
      best,
      improvement: timeline.length >= 2
        ? round(timeline[timeline.length - 1].percentage - timeline[0].percentage)
        : 0,
    });
  })
);

export default router;
