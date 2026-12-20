import express from 'express';
import Exam from '../models/Exam.js';
import Question from '../models/Question.js';
import Attempt from '../models/Attempt.js';
import { buildResult } from '../services/result.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = express.Router();

/**
 * While an attempt is running the client must not be able to see the key, so
 * the answer and solution are stripped from every question it is sent.
 */
function sanitiseQuestion(q) {
  const { correctOption, solution, rawText, warnings, confidence, ...safe } = q;
  return safe;
}

function shuffle(items) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** POST /api/attempts — start a paper with the timing you chose on the setup screen. */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { examId, config = {}, candidateName } = req.body;

    const exam = await Exam.findById(examId).lean();
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const questions = await Question.find({ exam: exam._id }).sort({ number: 1 }).lean();
    if (!questions.length) return res.status(422).json({ error: 'This paper has no questions.' });

    const sections = exam.sections?.length
      ? [...exam.sections].sort((a, b) => a.order - b.order)
      : [{ key: 'general', name: 'All Questions', order: 0 }];

    // Display order: grouped by section, optionally shuffled inside each one.
    const ordered = [];
    for (const s of sections) {
      const inSection = questions.filter((q) => q.sectionKey === s.key);
      ordered.push(...(config.shuffleQuestions ? shuffle(inSection) : inSection));
    }
    // Anything whose section is not listed still has to be included.
    for (const q of questions) {
      if (!ordered.some((o) => String(o._id) === String(q._id))) ordered.push(q);
    }

    const sectionDurations = {};
    for (const s of sections) {
      sectionDurations[s.key] =
        config.sectionDurations?.[s.key] ?? s.durationMin ?? 15;
    }

    const resolved = {
      timerMode: config.timerMode === 'sectional' ? 'sectional' : 'global',
      totalDurationMin: Number(config.totalDurationMin) > 0
        ? Number(config.totalDurationMin)
        : exam.totalDurationMin || 60,
      sectionDurations,
      marksPerQuestion: Number(config.marksPerQuestion) >= 0 ? Number(config.marksPerQuestion) : 2,
      negativeMark: Number(config.negativeMark) >= 0 ? Number(config.negativeMark) : 0.5,
      allowBackNavigation: config.allowBackNavigation !== false,
      shuffleQuestions: Boolean(config.shuffleQuestions),
    };

    const attempt = await Attempt.create({
      exam: exam._id,
      candidateName: candidateName || 'Me',
      config: resolved,
      currentSectionKey: sections[0].key,
      responses: ordered.map((q) => ({
        question: q._id,
        number: q.number,
        sectionKey: q.sectionKey,
        status: 'not-visited',
      })),
    });

    res.status(201).json({
      attempt: attempt.toObject(),
      exam,
      sections,
      questions: ordered.map(sanitiseQuestion),
    });
  })
);

/** GET /api/attempts — attempt history, newest first. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = req.query.examId ? { exam: req.query.examId } : {};
    const attempts = await Attempt.find(filter)
      .sort({ createdAt: -1 })
      .populate('exam', 'title examType')
      .lean();

    res.json(
      attempts.map((a) => ({
        _id: a._id,
        exam: a.exam,
        status: a.status,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        config: a.config,
        summary: a.result?.summary || null,
      }))
    );
  })
);

/** GET /api/attempts/:id — resume a paper, or read a finished one. */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const attempt = await Attempt.findById(req.params.id).lean();
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

    const exam = await Exam.findById(attempt.exam).lean();
    const questions = await Question.find({ exam: attempt.exam }).lean();

    // Keep the order the attempt was created with.
    const byId = new Map(questions.map((q) => [String(q._id), q]));
    const ordered = attempt.responses.map((r) => byId.get(String(r.question))).filter(Boolean);

    const sections = exam?.sections?.length
      ? [...exam.sections].sort((a, b) => a.order - b.order)
      : [{ key: 'general', name: 'All Questions', order: 0 }];

    res.json({
      attempt,
      exam,
      sections,
      questions: attempt.status === 'submitted' ? ordered : ordered.map(sanitiseQuestion),
    });
  })
);

/**
 * PATCH /api/attempts/:id — save progress.
 *
 * The client owns the live state and checkpoints it here, so a refresh or a
 * closed tab does not lose the attempt.
 */
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const attempt = await Attempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (attempt.status === 'submitted') {
      return res.status(409).json({ error: 'This attempt has already been submitted.' });
    }

    const { responses, sectionTimeUsedMs, lockedSections, currentSectionKey } = req.body;

    if (Array.isArray(responses)) {
      const byId = new Map(attempt.responses.map((r) => [String(r.question), r]));
      for (const incoming of responses) {
        const row = byId.get(String(incoming.question));
        if (!row) continue;
        if (incoming.selected !== undefined) row.selected = incoming.selected;
        if (incoming.status !== undefined) row.status = incoming.status;
        if (incoming.timeSpentMs !== undefined) row.timeSpentMs = Math.max(0, incoming.timeSpentMs);
        if (incoming.visits !== undefined) row.visits = Math.max(0, incoming.visits);
        if (incoming.answerChanges !== undefined) {
          row.answerChanges = Math.max(0, incoming.answerChanges);
        }
      }
    }

    if (sectionTimeUsedMs && typeof sectionTimeUsedMs === 'object') {
      for (const [k, v] of Object.entries(sectionTimeUsedMs)) {
        attempt.sectionTimeUsedMs.set(k, Math.max(0, Number(v) || 0));
      }
    }
    if (Array.isArray(lockedSections)) attempt.lockedSections = lockedSections;
    if (currentSectionKey) attempt.currentSectionKey = currentSectionKey;

    attempt.durationUsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    await attempt.save();

    res.json({ ok: true, savedAt: new Date().toISOString() });
  })
);

/** POST /api/attempts/:id/submit — mark the paper and build the analysis. */
router.post(
  '/:id/submit',
  asyncHandler(async (req, res) => {
    const attempt = await Attempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });

    if (attempt.status === 'submitted') {
      return res.json({ attempt: attempt.toObject(), result: attempt.result });
    }

    // Accept one final state push along with the submit.
    const { responses } = req.body || {};
    if (Array.isArray(responses)) {
      const byId = new Map(attempt.responses.map((r) => [String(r.question), r]));
      for (const incoming of responses) {
        const row = byId.get(String(incoming.question));
        if (!row) continue;
        if (incoming.selected !== undefined) row.selected = incoming.selected;
        if (incoming.status !== undefined) row.status = incoming.status;
        if (incoming.timeSpentMs !== undefined) row.timeSpentMs = Math.max(0, incoming.timeSpentMs);
        if (incoming.visits !== undefined) row.visits = Math.max(0, incoming.visits);
        if (incoming.answerChanges !== undefined) {
          row.answerChanges = Math.max(0, incoming.answerChanges);
        }
      }
    }

    const exam = await Exam.findById(attempt.exam).lean();
    const questions = await Question.find({ exam: attempt.exam }).lean();

    const config = {
      ...attempt.config.toObject?.() ?? attempt.config,
      sectionMarks: Object.fromEntries(
        (exam?.sections || []).map((s) => [
          s.key,
          {
            marksPerQuestion: attempt.config.marksPerQuestion ?? s.marksPerQuestion,
            negativeMark: attempt.config.negativeMark ?? s.negativeMark,
          },
        ])
      ),
    };

    const result = buildResult({ attempt, questions, exam, config });

    // Write the marks back onto each stored response for later reference.
    const rowByQuestion = new Map(result.questions.map((r) => [r.questionId, r]));
    for (const r of attempt.responses) {
      const scored = rowByQuestion.get(String(r.question));
      if (!scored) continue;
      r.isCorrect = scored.isCorrect;
      r.marksAwarded = scored.marks;
    }

    attempt.status = 'submitted';
    attempt.submittedAt = new Date();
    attempt.durationUsedMs = Date.now() - new Date(attempt.startedAt).getTime();
    attempt.result = result;
    await attempt.save();

    res.json({ attempt: attempt.toObject(), result });
  })
);

/** DELETE /api/attempts/:id */
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await Attempt.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Attempt not found.' });
    res.json({ ok: true });
  })
);

export default router;
