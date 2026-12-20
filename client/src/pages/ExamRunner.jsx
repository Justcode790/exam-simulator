import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api, formatClock } from '../api.js';
import ThemeToggle from '../components/ThemeToggle.jsx';

const LEGEND = [
  { cls: '', label: 'Not visited' },
  { cls: 'not-answered', label: 'Not answered' },
  { cls: 'answered', label: 'Answered' },
  { cls: 'marked', label: 'Marked for review' },
  { cls: 'answered-marked', label: 'Answered & marked' },
];

export default function ExamRunner() {
  const { attemptId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [responses, setResponses] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [sectionUsed, setSectionUsed] = useState({});
  const [locked, setLocked] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [showSubmit, setShowSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savedAt, setSavedAt] = useState(null);

  // Time bookkeeping: measured from real timestamps so a slow tab cannot drift.
  const questionEnteredAt = useRef(Date.now());
  const lastTick = useRef(Date.now());
  const submittedRef = useRef(false);

  /* ---------------- load ---------------- */
  useEffect(() => {
    let alive = true;
    api
      .getAttempt(attemptId)
      .then((d) => {
        if (!alive) return;
        if (d.attempt.status === 'submitted') {
          navigate(`/attempt/${attemptId}/result`, { replace: true });
          return;
        }
        setData(d);
        setResponses(d.attempt.responses.map((r) => ({ ...r })));
        setSectionUsed(d.attempt.sectionTimeUsedMs || {});
        setLocked(d.attempt.lockedSections || []);

        // Resume on the first question that has not been answered.
        const firstOpen = d.attempt.responses.findIndex((r) => r.status === 'not-visited');
        setCurrentIdx(firstOpen >= 0 ? firstOpen : 0);
        questionEnteredAt.current = Date.now();
        lastTick.current = Date.now();
      })
      .catch((err) => setError(err.message));
    return () => {
      alive = false;
    };
  }, [attemptId, navigate]);

  const attempt = data?.attempt;
  const config = attempt?.config || {};
  const questions = data?.questions || [];
  const sections = useMemo(() => data?.sections || [], [data]);

  const current = questions[currentIdx];
  const currentResponse = responses[currentIdx];
  const currentSectionKey = current?.sectionKey;

  /* ---------------- clocks ---------------- */
  const startedAtMs = attempt ? new Date(attempt.startedAt).getTime() : 0;
  const totalMs = (config.totalDurationMin || 0) * 60000;

  const globalRemaining = Math.max(0, totalMs - (now - startedAtMs));

  const sectionRemaining = useCallback(
    (key) => {
      const allowed = (config.sectionDurations?.[key] ?? 0) * 60000;
      return Math.max(0, allowed - (sectionUsed[key] || 0));
    },
    [config.sectionDurations, sectionUsed]
  );

  const isSectional = config.timerMode === 'sectional';
  const remaining = isSectional ? sectionRemaining(currentSectionKey) : globalRemaining;

  /* ---------------- per-question timing ---------------- */
  const commitQuestionTime = useCallback(() => {
    const spent = Date.now() - questionEnteredAt.current;
    questionEnteredAt.current = Date.now();
    if (spent <= 0) return;
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (row) next[currentIdx] = { ...row, timeSpentMs: (row.timeSpentMs || 0) + spent };
      return next;
    });
  }, [currentIdx]);

  /* ---------------- tick ---------------- */
  useEffect(() => {
    if (!attempt) return undefined;
    const id = setInterval(() => {
      const t = Date.now();
      const delta = t - lastTick.current;
      lastTick.current = t;

      if (isSectional && currentSectionKey) {
        setSectionUsed((prev) => ({
          ...prev,
          [currentSectionKey]: (prev[currentSectionKey] || 0) + delta,
        }));
      }
      setNow(t);
    }, 1000);
    return () => clearInterval(id);
  }, [attempt, isSectional, currentSectionKey]);

  /* ---------------- mark the question visited ---------------- */
  useEffect(() => {
    if (!current) return;
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (!row) return prev;
      if (row.status === 'not-visited') {
        next[currentIdx] = { ...row, status: 'not-answered', visits: (row.visits || 0) + 1 };
        return next;
      }
      next[currentIdx] = { ...row, visits: (row.visits || 0) + 1 };
      return next;
    });
    // visits is counted once per arrival, so this runs on index change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx, current?._id]);

  /* ---------------- autosave ---------------- */
  const save = useCallback(async () => {
    if (!attempt || submittedRef.current) return;
    try {
      await api.saveAttempt(attemptId, {
        responses: responses.map((r) => ({
          question: r.question,
          selected: r.selected,
          status: r.status,
          timeSpentMs: r.timeSpentMs,
          visits: r.visits,
          answerChanges: r.answerChanges,
        })),
        sectionTimeUsedMs: sectionUsed,
        lockedSections: locked,
        currentSectionKey,
      });
      setSavedAt(new Date());
    } catch {
      // A failed checkpoint is not fatal; the next one will carry the state.
    }
  }, [attempt, attemptId, responses, sectionUsed, locked, currentSectionKey]);

  useEffect(() => {
    if (!attempt) return undefined;
    const id = setInterval(() => {
      commitQuestionTime();
      save();
    }, 15000);
    return () => clearInterval(id);
  }, [attempt, commitQuestionTime, save]);

  /* ---------------- leaving the page ---------------- */
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (submittedRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  /* ---------------- submit ---------------- */
  const doSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);

    const spent = Date.now() - questionEnteredAt.current;
    const finalResponses = responses.map((r, i) =>
      i === currentIdx ? { ...r, timeSpentMs: (r.timeSpentMs || 0) + Math.max(0, spent) } : r
    );

    try {
      await api.submitAttempt(attemptId, {
        responses: finalResponses.map((r) => ({
          question: r.question,
          selected: r.selected,
          status: r.status,
          timeSpentMs: r.timeSpentMs,
          visits: r.visits,
          answerChanges: r.answerChanges,
        })),
      });
      navigate(`/attempt/${attemptId}/result`, { replace: true });
    } catch (err) {
      submittedRef.current = false;
      setSubmitting(false);
      setError(err.message);
    }
  }, [attemptId, responses, currentIdx, navigate]);

  /* ---------------- time expiry ---------------- */
  useEffect(() => {
    if (!attempt || submittedRef.current) return;

    if (!isSectional) {
      if (globalRemaining <= 0) doSubmit();
      return;
    }

    if (!currentSectionKey) return;
    if (sectionRemaining(currentSectionKey) > 0) return;

    // This section is out of time: lock it and open the next one.
    const nextLocked = locked.includes(currentSectionKey)
      ? locked
      : [...locked, currentSectionKey];
    if (nextLocked !== locked) setLocked(nextLocked);

    const nextSection = sections.find(
      (s) => !nextLocked.includes(s.key) && sectionRemaining(s.key) > 0
    );
    if (!nextSection) {
      doSubmit();
      return;
    }
    const jumpTo = questions.findIndex((q) => q.sectionKey === nextSection.key);
    if (jumpTo >= 0 && jumpTo !== currentIdx) {
      commitQuestionTime();
      setCurrentIdx(jumpTo);
    }
  }, [
    attempt, isSectional, globalRemaining, currentSectionKey, sectionRemaining,
    locked, sections, questions, currentIdx, doSubmit, commitQuestionTime,
  ]);

  /* ---------------- actions ---------------- */
  const setSelected = (key) => {
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (!row) return prev;
      const changed = row.selected && row.selected !== key;
      next[currentIdx] = {
        ...row,
        selected: key,
        answerChanges: (row.answerChanges || 0) + (changed ? 1 : 0),
        status: row.status === 'marked' || row.status === 'answered-marked'
          ? 'answered-marked'
          : 'answered',
      };
      return next;
    });
  };

  const goTo = (index) => {
    if (index < 0 || index >= questions.length) return;
    const target = questions[index];
    if (isSectional && locked.includes(target.sectionKey)) return;
    if (!config.allowBackNavigation && index < currentIdx) return;
    commitQuestionTime();
    setCurrentIdx(index);
  };

  const saveAndNext = () => {
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (!row) return prev;
      next[currentIdx] = { ...row, status: row.selected ? 'answered' : 'not-answered' };
      return next;
    });
    goTo(currentIdx + 1);
  };

  const clearResponse = () => {
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (!row) return prev;
      next[currentIdx] = {
        ...row,
        selected: null,
        status: row.status === 'answered-marked' || row.status === 'marked' ? 'marked' : 'not-answered',
      };
      return next;
    });
  };

  const markAndNext = () => {
    setResponses((prev) => {
      const next = [...prev];
      const row = next[currentIdx];
      if (!row) return prev;
      next[currentIdx] = { ...row, status: row.selected ? 'answered-marked' : 'marked' };
      return next;
    });
    goTo(currentIdx + 1);
  };

  /* ---------------- counts ---------------- */
  const counts = useMemo(() => {
    const c = { answered: 0, 'not-answered': 0, marked: 0, 'answered-marked': 0, 'not-visited': 0 };
    for (const r of responses) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }, [responses]);

  /* ---------------- render ---------------- */
  if (error && !data) {
    return (
      <main className="page">
        <div className="alert alert-error">{error}</div>
        <button className="btn" onClick={() => navigate('/')}>Back to papers</button>
      </main>
    );
  }

  if (!data || !current) {
    return (
      <main className="page">
        <div className="empty">
          <span className="spinner" />
          <p className="muted" style={{ marginTop: 10 }}>Loading the paper…</p>
        </div>
      </main>
    );
  }

  const clockClass = remaining <= 60000 ? 'danger' : remaining <= 300000 ? 'warn' : '';
  const sectionQuestions = questions
    .map((q, i) => ({ q, i }))
    .filter(({ q }) => q.sectionKey === currentSectionKey);

  return (
    <div className="exam">
      <div className="exam-top">
        <div className="exam-title">{data.exam?.title}</div>
        <div className="spacer" />
        {savedAt && <span className="faint small">Saved {savedAt.toLocaleTimeString()}</span>}
        <ThemeToggle compact />
        <div className={`exam-clock ${clockClass}`}>
          {isSectional ? 'Section ' : 'Time left '}
          {formatClock(remaining)}
        </div>
        <button className="btn btn-danger" onClick={() => { commitQuestionTime(); setShowSubmit(true); }}>
          Submit
        </button>
      </div>

      {sections.length > 1 && (
        <div className="exam-sections" role="tablist">
          {sections.map((s) => {
            const first = questions.findIndex((q) => q.sectionKey === s.key);
            const isLocked = isSectional && locked.includes(s.key);
            return (
              <button
                key={s.key}
                role="tab"
                className="exam-section-tab"
                aria-selected={s.key === currentSectionKey}
                disabled={first < 0 || isLocked}
                onClick={() => goTo(first)}
                title={isLocked ? 'This section is closed' : undefined}
              >
                {s.name}
                {isSectional && ` · ${formatClock(sectionRemaining(s.key))}`}
                {isLocked && ' 🔒'}
              </button>
            );
          })}
        </div>
      )}

      <div className="exam-body">
        <div className="exam-main">
          {error && <div className="alert alert-error">{error}</div>}

          <div className="exam-question-head">
            <span className="exam-qno">Question {current.number}</span>
            <span className="badge">
              +{config.marksPerQuestion} / −{config.negativeMark}
            </span>
            <div className="spacer" />
            <span className="faint small">
              {currentIdx + 1} of {questions.length}
            </span>
          </div>

          <div className="question-stem">{current.stem || '(This question had no readable text in the PDF.)'}</div>

          <div className="options">
            {current.options?.length ? (
              current.options.map((opt) => (
                <label
                  key={opt.key}
                  className={`option ${currentResponse?.selected === opt.key ? 'selected' : ''}`}
                >
                  <input
                    type="radio"
                    name={`q-${current._id}`}
                    checked={currentResponse?.selected === opt.key}
                    onChange={() => setSelected(opt.key)}
                  />
                  <span className="option-key">{opt.key})</span>
                  <span>{opt.text}</span>
                </label>
              ))
            ) : (
              <div className="alert alert-warn" style={{ marginBottom: 0 }}>
                No options were read for this question. Skip it, or fix it in the review screen next
                time.
              </div>
            )}
          </div>

          <div className="exam-actions">
            <button className="btn btn-success" onClick={saveAndNext}>Save &amp; Next</button>
            <button className="btn" onClick={clearResponse} disabled={!currentResponse?.selected}>
              Clear Response
            </button>
            <button className="btn" onClick={markAndNext}>Mark for Review &amp; Next</button>
            <div className="spacer" />
            <div className="exam-nav">
              <button
                className="btn btn-ghost"
                onClick={() => goTo(currentIdx - 1)}
                disabled={currentIdx === 0 || !config.allowBackNavigation}
              >
                ← <span className="nav-label">Previous</span>
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => goTo(currentIdx + 1)}
                disabled={currentIdx >= questions.length - 1}
              >
                <span className="nav-label">Next</span> →
              </button>
            </div>
          </div>
        </div>

        <aside className="exam-side">
          <div className="palette-counts">
            <div className="palette-count">
              <b style={{ color: 'var(--green)' }}>{counts.answered + counts['answered-marked']}</b>
              <span>Answered</span>
            </div>
            <div className="palette-count">
              <b style={{ color: 'var(--red)' }}>{counts['not-answered']}</b>
              <span>Not answered</span>
            </div>
            <div className="palette-count">
              <b style={{ color: 'var(--purple)' }}>{counts.marked + counts['answered-marked']}</b>
              <span>Marked</span>
            </div>
            <div className="palette-count">
              <b>{counts['not-visited']}</b>
              <span>Not visited</span>
            </div>
          </div>

          <div className="palette-legend">
            {LEGEND.map((l) => (
              <span key={l.label}>
                <i
                  className="legend-chip"
                  style={{
                    background:
                      l.cls === 'answered'
                        ? 'var(--green-fill)'
                        : l.cls === 'not-answered'
                        ? 'var(--red-fill)'
                        : l.cls.startsWith('marked') || l.cls === 'answered-marked'
                        ? 'var(--purple-fill)'
                        : 'var(--surface-2)',
                  }}
                />
                {l.label}
              </span>
            ))}
          </div>

          <h4 style={{ marginBottom: 9, fontSize: '0.9rem' }}>
            {sections.find((s) => s.key === currentSectionKey)?.name || 'Questions'}
          </h4>
          <div className="palette">
            {sectionQuestions.map(({ q, i }) => (
              <button
                key={q._id}
                className={`${responses[i]?.status || 'not-visited'} ${i === currentIdx ? 'current' : ''}`}
                onClick={() => goTo(i)}
                title={`Question ${q.number}`}
              >
                {q.number}
              </button>
            ))}
          </div>
        </aside>
      </div>

      {showSubmit && (
        <div className="modal-backdrop" onClick={() => !submitting && setShowSubmit(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Submit this paper?</h2>
            <p className="muted">
              Once submitted you cannot change your answers. Here is where you stand:
            </p>

            <table style={{ margin: '14px 0' }}>
              <tbody>
                <tr>
                  <td>Answered</td>
                  <td className="num mono">{counts.answered + counts['answered-marked']}</td>
                </tr>
                <tr>
                  <td>Not answered</td>
                  <td className="num mono">{counts['not-answered']}</td>
                </tr>
                <tr>
                  <td>Marked for review</td>
                  <td className="num mono">{counts.marked + counts['answered-marked']}</td>
                </tr>
                <tr>
                  <td>Not visited</td>
                  <td className="num mono">{counts['not-visited']}</td>
                </tr>
                <tr>
                  <td><strong>Time left</strong></td>
                  <td className="num mono"><strong>{formatClock(remaining)}</strong></td>
                </tr>
              </tbody>
            </table>

            <div className="row">
              <button className="btn btn-danger" onClick={doSubmit} disabled={submitting}>
                {submitting && <span className="spinner" />}
                {submitting ? 'Submitting…' : 'Yes, submit'}
              </button>
              <button className="btn" onClick={() => setShowSubmit(false)} disabled={submitting}>
                Keep working
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
