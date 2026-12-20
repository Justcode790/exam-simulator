import mongoose from 'mongoose';

const ResponseSchema = new mongoose.Schema(
  {
    question: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    number: Number,
    sectionKey: String,

    selected: { type: String, default: null },
    // mirrors the real exam palette
    status: {
      type: String,
      enum: ['not-visited', 'not-answered', 'answered', 'marked', 'answered-marked'],
      default: 'not-visited',
    },

    timeSpentMs: { type: Number, default: 0 },
    visits: { type: Number, default: 0 },
    answerChanges: { type: Number, default: 0 },

    // filled at submit time by the scoring service
    isCorrect: { type: Boolean, default: null },
    marksAwarded: { type: Number, default: 0 },
  },
  { _id: false }
);

const AttemptSchema = new mongoose.Schema(
  {
    exam: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true, index: true },
    candidateName: { type: String, default: 'Me' },

    // The marking scheme and clock are chosen on the setup screen, right
    // before the attempt starts, so the same paper can be re-taken under
    // different time limits.
    config: {
      timerMode: { type: String, enum: ['global', 'sectional'], default: 'global' },
      totalDurationMin: { type: Number, default: 60 },
      sectionDurations: { type: Map, of: Number, default: {} },
      marksPerQuestion: { type: Number, default: 2 },
      negativeMark: { type: Number, default: 0.5 },
      allowBackNavigation: { type: Boolean, default: true },
      shuffleQuestions: { type: Boolean, default: false },
    },

    startedAt: { type: Date, default: Date.now },
    submittedAt: { type: Date, default: null },
    status: { type: String, enum: ['in-progress', 'submitted'], default: 'in-progress' },

    responses: { type: [ResponseSchema], default: [] },

    // sectional timer bookkeeping
    sectionTimeUsedMs: { type: Map, of: Number, default: {} },
    lockedSections: { type: [String], default: [] },
    currentSectionKey: { type: String, default: null },

    durationUsedMs: { type: Number, default: 0 },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
);

export default mongoose.model('Attempt', AttemptSchema);
