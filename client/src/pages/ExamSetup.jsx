import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api } from '../api.js';

const PRESETS = [15, 30, 45, 60, 90, 120];

export default function ExamSetup() {
  const { examId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  const [timerMode, setTimerMode] = useState('global');
  const [totalDurationMin, setTotalDurationMin] = useState(60);
  const [sectionDurations, setSectionDurations] = useState({});
  const [marksPerQuestion, setMarksPerQuestion] = useState(2);
  const [negativeMark, setNegativeMark] = useState(0.5);
  const [allowBackNavigation, setAllowBackNavigation] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);

  useEffect(() => {
    api
      .getExam(examId)
      .then((d) => {
        setData(d);
        setTimerMode(d.exam.timerMode || 'global');
        setTotalDurationMin(d.exam.totalDurationMin || 60);
        setSectionDurations(
          Object.fromEntries((d.exam.sections || []).map((s) => [s.key, s.durationMin ?? 15]))
        );
        const first = d.exam.sections?.[0];
        if (first) {
          setMarksPerQuestion(first.marksPerQuestion ?? 2);
          setNegativeMark(first.negativeMark ?? 0.5);
        }
      })
      .catch((err) => setError(err.message));
  }, [examId]);

  const sections = data?.exam?.sections || [];
  const questions = data?.questions || [];

  const counts = useMemo(() => {
    const bySection = {};
    for (const q of questions) {
      bySection[q.sectionKey] = (bySection[q.sectionKey] || 0) + 1;
    }
    return bySection;
  }, [questions]);

  const needsReview = questions.filter((q) => q.warnings?.length).length;
  const withoutKey = questions.filter((q) => !q.correctOption).length;

  const sectionalTotal = sections.reduce((n, s) => n + (Number(sectionDurations[s.key]) || 0), 0);
  const effectiveMinutes = timerMode === 'sectional' ? sectionalTotal : Number(totalDurationMin) || 0;
  const perQuestionSeconds = questions.length
    ? Math.round((effectiveMinutes * 60) / questions.length)
    : 0;

  const start = async () => {
    setStarting(true);
    setError('');
    try {
      const { attempt } = await api.startAttempt(examId, {
        timerMode,
        totalDurationMin: Number(totalDurationMin),
        sectionDurations: Object.fromEntries(
          Object.entries(sectionDurations).map(([k, v]) => [k, Number(v) || 0])
        ),
        marksPerQuestion: Number(marksPerQuestion),
        negativeMark: Number(negativeMark),
        allowBackNavigation,
        shuffleQuestions,
      });
      navigate(`/attempt/${attempt._id}/take`);
    } catch (err) {
      setError(err.message);
      setStarting(false);
    }
  };

  if (error && !data) {
    return (
      <main className="page">
        <div className="alert alert-error">{error}</div>
        <Link className="btn" to="/">Back to papers</Link>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="page">
        <div className="empty">
          <span className="spinner" />
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1>{data.exam.title}</h1>
        <p>Set the clock and the marking scheme, then begin. Nothing here is fixed — you can sit
          the same paper again under a tighter time limit.</p>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {(needsReview > 0 || withoutKey > 0) && (
        <div className="alert alert-warn">
          {withoutKey > 0 && (
            <>
              <strong>{withoutKey}</strong> question{withoutKey === 1 ? '' : 's'} have no answer key,
              so they cannot be marked.{' '}
            </>
          )}
          {needsReview > 0 && (
            <>
              <strong>{needsReview}</strong> question{needsReview === 1 ? '' : 's'} came out of the
              PDF imperfectly.{' '}
            </>
          )}
          <Link to={`/exam/${examId}/review`}>Review them first</Link> — or carry on; they will still
          appear in the paper.
        </div>
      )}

      <div className="grid grid-2">
        <div>
          <div className="card">
            <h2>Timing</h2>
            <p className="muted small">How should the clock run?</p>

            <div className="segmented" style={{ marginBottom: 18 }}>
              <button
                type="button"
                aria-pressed={timerMode === 'global'}
                onClick={() => setTimerMode('global')}
              >
                One clock for the paper
              </button>
              <button
                type="button"
                aria-pressed={timerMode === 'sectional'}
                onClick={() => setTimerMode('sectional')}
              >
                A clock per section
              </button>
            </div>

            {timerMode === 'global' ? (
              <>
                <div className="field">
                  <label htmlFor="total">Total time (minutes)</label>
                  <input
                    id="total"
                    type="number"
                    min="1"
                    max="600"
                    value={totalDurationMin}
                    onChange={(e) => setTotalDurationMin(e.target.value)}
                  />
                  <div className="field-hint">
                    You can move freely between sections until the clock runs out.
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`btn btn-sm ${Number(totalDurationMin) === m ? 'btn-primary' : ''}`}
                      onClick={() => setTotalDurationMin(m)}
                    >
                      {m} min
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="small muted">
                  Each section locks when its own time is up and the next one opens. This is how
                  Tier 2 and most banking papers run.
                </p>
                {sections.map((s) => (
                  <div className="field" key={s.key}>
                    <label htmlFor={`dur-${s.key}`}>
                      {s.name}{' '}
                      <span className="faint">({counts[s.key] || 0} questions)</span>
                    </label>
                    <input
                      id={`dur-${s.key}`}
                      type="number"
                      min="1"
                      max="300"
                      value={sectionDurations[s.key] ?? 15}
                      onChange={(e) =>
                        setSectionDurations((prev) => ({ ...prev, [s.key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
                <p className="small muted" style={{ marginBottom: 0 }}>
                  Total: <strong>{sectionalTotal} minutes</strong>
                </p>
              </>
            )}
          </div>

          <div className="card">
            <h2>Marking</h2>
            <div className="grid grid-2" style={{ gap: 14 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="marks">Marks per correct answer</label>
                <input
                  id="marks"
                  type="number"
                  min="0"
                  step="0.25"
                  value={marksPerQuestion}
                  onChange={(e) => setMarksPerQuestion(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="neg">Deducted per wrong answer</label>
                <input
                  id="neg"
                  type="number"
                  min="0"
                  step="0.25"
                  value={negativeMark}
                  onChange={(e) => setNegativeMark(e.target.value)}
                />
                <div className="field-hint">Set to 0 for no negative marking.</div>
              </div>
            </div>
          </div>

          <div className="card">
            <h2>Rules</h2>
            <div className="checkbox">
              <input
                id="back"
                type="checkbox"
                checked={allowBackNavigation}
                onChange={(e) => setAllowBackNavigation(e.target.checked)}
              />
              <label htmlFor="back">
                Let me go back to earlier questions
                <div className="field-hint">Turn this off to practise one-way papers.</div>
              </label>
            </div>
            <div className="checkbox">
              <input
                id="shuffle"
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
              />
              <label htmlFor="shuffle">
                Shuffle the questions within each section
                <div className="field-hint">
                  Useful when re-sitting a paper you have already seen.
                </div>
              </label>
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <h2>Before you begin</h2>
            <div className="grid grid-2" style={{ gap: 10, marginBottom: 16 }}>
              <div className="stat">
                <div className="stat-label">Questions</div>
                <div className="stat-value">{questions.length}</div>
              </div>
              <div className="stat">
                <div className="stat-label">Time</div>
                <div className="stat-value">{effectiveMinutes}<span style={{ fontSize: '0.9rem' }}> min</span></div>
              </div>
              <div className="stat">
                <div className="stat-label">Total marks</div>
                <div className="stat-value">
                  {(questions.length * (Number(marksPerQuestion) || 0)).toFixed(
                    Number(marksPerQuestion) % 1 ? 1 : 0
                  )}
                </div>
              </div>
              <div className="stat">
                <div className="stat-label">Per question</div>
                <div className="stat-value">{perQuestionSeconds}<span style={{ fontSize: '0.9rem' }}> s</span></div>
              </div>
            </div>

            {sections.length > 0 && (
              <table style={{ marginBottom: 16 }}>
                <thead>
                  <tr>
                    <th>Section</th>
                    <th className="num">Qs</th>
                    {timerMode === 'sectional' && <th className="num">Time</th>}
                  </tr>
                </thead>
                <tbody>
                  {sections.map((s) => (
                    <tr key={s.key}>
                      <td>{s.name}</td>
                      <td className="num mono">{counts[s.key] || 0}</td>
                      {timerMode === 'sectional' && (
                        <td className="num mono">{sectionDurations[s.key] ?? 15}m</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <button
              className="btn btn-primary btn-lg"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={start}
              disabled={starting || !questions.length || effectiveMinutes <= 0}
            >
              {starting && <span className="spinner" />}
              {starting ? 'Starting…' : 'Begin the test'}
            </button>
            <p className="faint center" style={{ marginTop: 10, marginBottom: 0 }}>
              The clock starts as soon as you press this.
            </p>
          </div>

          <div className="card">
            <h3>How the paper behaves</h3>
            <ul className="muted small" style={{ paddingLeft: 18, marginBottom: 0 }}>
              <li>Answers save as you go, so a refresh will not lose your work.</li>
              <li>Mark questions for review and come back to them.</li>
              <li>Time per question is recorded for the analysis afterwards.</li>
              <li>When the clock hits zero the paper submits itself.</li>
            </ul>
          </div>
        </div>
      </div>
    </main>
  );
}
