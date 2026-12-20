import mongoose from 'mongoose';

const OptionSchema = new mongoose.Schema(
  { key: String, text: String },
  { _id: false }
);

const QuestionSchema = new mongoose.Schema(
  {
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true, index: true },
    sectionKey: { type: String, default: 'general' },
    number: { type: Number, required: true },

    stem: { type: String, default: '' },
    options: { type: [OptionSchema], default: [] },
    correctOption: { type: String, default: null }, // 'a' | 'b' | 'c' | 'd'
    solution: { type: String, default: '' },

    topic: { type: String, default: '' },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard', ''], default: '' },

    // parser bookkeeping, surfaced in the review screen
    confidence: { type: Number, default: 1 },
    warnings: { type: [String], default: [] },
    isVerified: { type: Boolean, default: false },
    // Non-verbal reasoning: the content is artwork, not text.
    pictureBased: { type: Boolean, default: false },
    rawText: { type: String, default: '' },
  },
  { timestamps: true }
);

QuestionSchema.index({ exam: 1, number: 1 }, { unique: true });

export default mongoose.model('Question', QuestionSchema);
