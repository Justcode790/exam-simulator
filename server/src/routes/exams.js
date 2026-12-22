import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Exam from '../models/Exam.js';
import Question from '../models/Question.js';
import Attempt from '../models/Attempt.js';
import { ingestPdf, ingestText } from '../services/ingest.js';
import { buildHistory } from '../services/levels.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = express.Router();

// Anchored to the server directory rather than the working directory.
const uploadDir =
  process.env.UPLOAD_DIR ||
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const safe = file.originalname.replace(/[^\w.\- ]+/g, '_').slice(-80);
      cb(null, `${Date.now()}-${safe}`);
    },
  }),
  limits: { fileSize: 64 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(pdf|txt)$/i.test(file.originalname)
      || file.mimetype === 'application/pdf'
      || file.mimetype === 'text/plain';
    cb(ok ? null : new Error('Upload a PDF or a plain-text (.txt) file.'), ok);
  },
});

/**
 * POST /api/exams/upload
 *
 * Reads a question paper - a PDF or a plain-text file - and creates one exam
 * per paper found inside it.
 */
router.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file was uploaded.' });

    const isText = /\.txt$/i.test(req.file.originalname) || req.file.mimetype === 'text/plain';

    let papers;
    let report;
    try {
      if (isText) {
        const content = await fs.promises.readFile(req.file.path, 'utf8');
        ({ papers, report } = await ingestText(content));
      } else {
        const buffer = await fs.promises.readFile(req.file.path);
        ({ papers, report } = await ingestPdf(buffer, {
          ocrLangs: process.env.OCR_LANGS || 'eng',
        }));
      }
    } finally {
      // The questions now live in the database and the file is not read again.
      // Hosts like Render give a container a disk that is wiped on every
      // deploy, so keeping the upload would only fill it up until then.
      await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
    }

    if (!papers.length) {
      return res.status(422).json({
        error: isText
          ? 'No questions could be read from this file. Each question needs a number, then its options on their own lines, for example "1." then "(A) ...".'
          : 'No questions could be read from this PDF. It may be a scan that needs OCR, or use a layout the parser does not recognise.',
        report,
      });
    }

    const baseTitle = (req.body.title || req.file.originalname.replace(/\.(pdf|txt)$/i, '')).trim();
    const created = [];

    for (const [i, paper] of papers.entries()) {
      const sections = (paper.sections || []).map((s, order) => ({
        key: s.key,
        name: s.name,
        order,
        durationMin: s.durationMin ?? 15,
        marksPerQuestion: s.marksPerQuestion ?? 2,
        negativeMark: s.negativeMark ?? 0.5,
      }));

      const title = papers.length > 1
        ? `${baseTitle} — ${paper.title || `Set ${i + 1}`}`
        : paper.title || baseTitle;

      const exam = await Exam.create({
        title: title.slice(0, 180),
        sourceFile: req.file.originalname,
        sections,
        totalDurationMin: sections.reduce((n, s) => n + s.durationMin, 0) || 60,
        status: 'draft',
        parseReport: {
          pages: report.pages,
          usedOcr: report.usedOcr,
          detectedQuestions: paper.questions.length,
          answersFound: paper.questions.filter((q) => q.correctOption).length,
          notes: report.notes,
        },
      });

      await Question.insertMany(
        paper.questions.map((q) => ({
          exam: exam._id,
          sectionKey: q.sectionKey || 'general',
          number: q.number,
          stem: q.stem,
          options: q.options,
          correctOption: q.correctOption,
          solution: q.solution,
          confidence: q.confidence,
          warnings: q.warnings,
          pictureBased: q.pictureBased,
          rawText: q.rawText,
        })),
        { ordered: false }
      );

      created.push({
        id: exam._id,
        title: exam.title,
        questions: paper.questions.length,
        withAnswers: paper.questions.filter((q) => q.correctOption).length,
        needsReview: paper.questions.filter((q) => q.warnings.length).length,
        sections: sections.map((s) => s.name),
      });
    }

    res.status(201).json({ exams: created, report });
  })
);

/** GET /api/exams — every paper available to take. */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const exams = await Exam.find().sort({ createdAt: -1 }).lean();
    const ids = exams.map((e) => e._id);

    const counts = await Question.aggregate([
      { $match: { exam: { $in: ids } } },
      {
        $group: {
          _id: '$exam',
          total: { $sum: 1 },
          needsReview: { $sum: { $cond: [{ $gt: [{ $size: '$warnings' }, 0] }, 1, 0] } },
          withAnswers: { $sum: { $cond: [{ $ifNull: ['$correctOption', false] }, 1, 0] } },
        },
      },
    ]);
    const countMap = new Map(counts.map((c) => [String(c._id), c]));

    /*
      Every submitted attempt on these papers, so each card can show not just
      how many times the paper was taken but the level earned on it. Only the
      summary is read back - the per-question rows in result are not needed
      here and are much the larger half of the document.
    */
    const attempts = await Attempt.find(
      { exam: { $in: ids }, status: 'submitted' },
      {
        exam: 1,
        status: 1,
        startedAt: 1,
        submittedAt: 1,
        durationUsedMs: 1,
        config: 1,
        'result.summary': 1,
        'result.sections': 1,
      }
    ).lean();

    const byExam = new Map(ids.map((id) => [String(id), []]));
    for (const a of attempts) byExam.get(String(a.exam))?.push(a);

    const attemptMap = new Map();
    for (const [examId, list] of byExam) {
      if (!list.length) continue;
      const { rows, totals, level } = buildHistory(list);
      attemptMap.set(examId, {
        attempts: totals.attempts,
        best: totals.bestScore,
        bestPercentage: totals.bestPercentage,
        latestPercentage: totals.latestPercentage,
        averagePercentage: totals.averagePercentage,
        improvement: totals.improvement,
        lastTakenAt: rows[rows.length - 1]?.submittedAt || null,
        xp: level.xp,
        level: level.level,
        levelName: level.name,
        xpForNext: level.xpForNext,
        progressPct: level.progressPct,
      });
    }

    res.json(
      exams.map((e) => ({
        ...e,
        stats: countMap.get(String(e._id)) || { total: 0, needsReview: 0, withAnswers: 0 },
        attemptStats: attemptMap.get(String(e._id)) || {
          attempts: 0,
          best: null,
          bestPercentage: null,
          latestPercentage: null,
          averagePercentage: null,
          improvement: 0,
          lastTakenAt: null,
          xp: 0,
          level: 1,
          levelName: 'Beginner',
          xpForNext: 100,
          progressPct: 0,
        },
      }))
    );
  })
);

/**
 * GET /api/exams/:id/history
 *
 * Every sitting of one paper: the marks each time, how they moved, the XP and
 * level earned from them, and the milestones still to reach.
 */
router.get(
  '/:id/history',
  asyncHandler(async (req, res) => {
    const exam = await Exam.findById(req.params.id, {
      title: 1,
      examType: 1,
      sections: 1,
      totalDurationMin: 1,
      createdAt: 1,
    }).lean();
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const totalQuestions = await Question.countDocuments({ exam: exam._id });

    const attempts = await Attempt.find(
      { exam: exam._id },
      {
        exam: 1,
        status: 1,
        startedAt: 1,
        submittedAt: 1,
        durationUsedMs: 1,
        config: 1,
        'result.summary': 1,
        'result.sections': 1,
      }
    ).lean();

    const { rows, totals, level, levelUps, badges } = buildHistory(attempts);

    // Started but never submitted: worth showing so they can be resumed or cleared.
    const unfinished = attempts
      .filter((a) => a.status === 'in-progress')
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
      .map((a) => ({ attemptId: a._id, startedAt: a.startedAt }));

    res.json({
      exam: { ...exam, totalQuestions },
      attempts: rows,
      unfinished,
      totals,
      level,
      levelUps,
      badges,
    });
  })
);

/** GET /api/exams/:id — one paper with its questions, for review or setup. */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const exam = await Exam.findById(req.params.id).lean();
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });

    const questions = await Question.find({ exam: exam._id }).sort({ number: 1 }).lean();
    res.json({ exam, questions });
  })
);

/** PATCH /api/exams/:id — rename, retime or publish a paper. */
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = (({ title, sections, totalDurationMin, timerMode, status, examType }) => ({
      title,
      sections,
      totalDurationMin,
      timerMode,
      status,
      examType,
    }))(req.body);
    Object.keys(allowed).forEach((k) => allowed[k] === undefined && delete allowed[k]);

    const exam = await Exam.findByIdAndUpdate(req.params.id, allowed, { new: true });
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    res.json(exam);
  })
);

/** DELETE /api/exams/:id — remove a paper and everything attached to it. */
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const exam = await Exam.findByIdAndDelete(req.params.id);
    if (!exam) return res.status(404).json({ error: 'Exam not found.' });
    await Question.deleteMany({ exam: exam._id });
    await Attempt.deleteMany({ exam: exam._id });
    res.json({ ok: true });
  })
);

export default router;
