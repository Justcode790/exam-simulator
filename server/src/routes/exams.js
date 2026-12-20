import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Exam from '../models/Exam.js';
import Question from '../models/Question.js';
import Attempt from '../models/Attempt.js';
import { ingestPdf, ingestText } from '../services/ingest.js';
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

    const attempts = await Attempt.aggregate([
      { $match: { exam: { $in: ids }, status: 'submitted' } },
      { $group: { _id: '$exam', attempts: { $sum: 1 }, best: { $max: '$result.summary.score' } } },
    ]);
    const attemptMap = new Map(attempts.map((a) => [String(a._id), a]));

    res.json(
      exams.map((e) => ({
        ...e,
        stats: countMap.get(String(e._id)) || { total: 0, needsReview: 0, withAnswers: 0 },
        attemptStats: attemptMap.get(String(e._id)) || { attempts: 0, best: null },
      }))
    );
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
