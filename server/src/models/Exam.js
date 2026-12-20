import mongoose from 'mongoose';

const SectionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },        // 'reasoning'
    name: { type: String, required: true },       // 'General Intelligence & Reasoning'
    durationMin: { type: Number, default: 15 },   // used when timerMode === 'sectional'
    marksPerQuestion: { type: Number, default: 2 },
    negativeMark: { type: Number, default: 0.5 }, // marks deducted per wrong answer
    order: { type: Number, default: 0 },
  },
  { _id: false }
);

const ExamSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    examType: { type: String, default: 'SSC CGL Tier 1' },
    sourceFile: { type: String },

    // 'global'   -> one clock for the whole paper, free movement between sections (SSC CGL Tier 1)
    // 'sectional'-> each section has its own clock and locks when it expires (Tier 2 / IBPS style)
    timerMode: { type: String, enum: ['global', 'sectional'], default: 'global' },
    totalDurationMin: { type: Number, default: 60 },

    sections: { type: [SectionSchema], default: [] },

    allowBackNavigation: { type: Boolean, default: true },
    shuffleQuestions: { type: Boolean, default: false },

    status: { type: String, enum: ['draft', 'ready'], default: 'draft' },
    parseReport: {
      pages: Number,
      usedOcr: Boolean,
      detectedQuestions: Number,
      answersFound: Number,
      notes: [String],
    },
  },
  { timestamps: true }
);

ExamSchema.virtual('totalMarks').get(function () {
  return null; // computed in services where question counts are known
});

export default mongoose.model('Exam', ExamSchema);
