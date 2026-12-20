import express from 'express';
import Question from '../models/Question.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = express.Router();

/** PATCH /api/questions/:id — fix anything the parser got wrong. */
router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const {
      stem, options, correctOption, solution, topic, difficulty, sectionKey, isVerified,
      pictureBased,
    } = req.body;

    const update = {};
    if (stem !== undefined) update.stem = stem;
    if (options !== undefined) update.options = options;
    if (correctOption !== undefined) update.correctOption = correctOption;
    if (solution !== undefined) update.solution = solution;
    if (topic !== undefined) update.topic = topic;
    if (difficulty !== undefined) update.difficulty = difficulty;
    if (sectionKey !== undefined) update.sectionKey = sectionKey;
    if (isVerified !== undefined) update.isVerified = isVerified;
    if (pictureBased !== undefined) update.pictureBased = pictureBased;

    const question = await Question.findById(req.params.id);
    if (!question) return res.status(404).json({ error: 'Question not found.' });

    Object.assign(question, update);

    // Re-check the warnings now that a human has had a go at it. A question
    // marked as picture-based keeps that label: its blanks are artwork, not
    // something the editor is expected to fill in.
    const warnings = [];
    if (question.pictureBased) {
      warnings.push('Picture-based question: its figures are not in the PDF text.');
    } else {
      if (!question.stem?.trim()) warnings.push('Question text is empty');
      if (question.options.length !== 4) {
        warnings.push(`Found ${question.options.length} options instead of 4`);
      }
      if (question.options.some((o) => !o.text?.trim())) {
        warnings.push('One or more options are empty');
      }
    }
    if (!question.correctOption) warnings.push('No answer key found for this question');
    else if (!question.options.some((o) => o.key === question.correctOption)) {
      warnings.push(`Answer "${question.correctOption.toUpperCase()}" does not match any option`);
    }
    question.warnings = warnings;
    question.confidence = Math.max(0.1, 1 - warnings.length * 0.25);

    await question.save();
    res.json(question);
  })
);

/** DELETE /api/questions/:id — drop a question that cannot be salvaged. */
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await Question.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Question not found.' });
    res.json({ ok: true });
  })
);

export default router;
