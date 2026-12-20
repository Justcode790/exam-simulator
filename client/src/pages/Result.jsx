import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  ScatterChart, Scatter, ZAxis, Legend, PieChart, Pie,
} from 'recharts';
import { api, formatDuration } from '../api.js';

const QUADRANT_COLOURS = {
  'Fast & correct': '#16864c',
  'Slow & correct': '#1f5fd0',
  'Fast & wrong': '#a66400',
  'Slow & wrong': '#c42b35',
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'wrong', label: 'Wrong' },
  { key: 'correct', label: 'Correct' },
  { key: 'skipped', label: 'Skipped' },
  { key: 'slow', label: 'Slowest' },
];

export default function Result() {
  const { attemptId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [openQuestion, setOpenQuestion] = useState(null);

  useEffect(() => {
    api
      .getAttempt(attemptId)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [attemptId]);

  const result = data?.attempt?.result;

  const rows = useMemo(() => {
    if (!result) return [];
    const all = result.questions;
    switch (filter) {
      case 'wrong': return all.filter((r) => r.isCorrect === false);
      case 'correct': return all.filter((r) => r.isCorrect === true);
      case 'skipped': return all.filter((r) => !r.answered);
      case 'slow': return [...all].sort((a, b) => b.timeSpentMs - a.timeSpentMs).slice(0, 20);
      default: return all;
    }
  }, [result, filter]);

  if (error) {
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
        <div className="empty"><span className="spinner" /></div>
      </main>
    );
  }

  if (!result) {
    return (
      <main className="page">
        <div className="alert alert-info">This attempt has not been submitted yet.</div>
        <Link className="btn btn-primary" to={`/attempt/${attemptId}/take`}>Resume it</Link>
      </main>
    );
  }

  const { summary, sections, speed, mistakes, missed, whatIf, recommendations, byDifficulty, byTopic } = result;

  const scatterData = result.questions
    .filter((r) => r.answered && r.isCorrect !== null)
    .map((r) => ({
      number: r.number,
      seconds: Math.round(r.timeSpentMs / 1000),
      outcome: r.isCorrect ? 1 : 0,
      section: r.sectionKey,
    }));

  return (
    <main className="page page-wide">
      <div className="page-head row-between wrap">
        <div>
          <h1>{data.exam?.title}</h1>
          <p>
            Submitted {new Date(data.attempt.submittedAt).toLocaleString()} ·{' '}
            {summary.totalTimeLabel} spent on questions
          </p>
        </div>
        <div className="row">
          <Link className="btn" to="/progress">My progress</Link>
          <Link className="btn btn-primary" to={`/exam/${data.exam?._id}/setup`}>Retake</Link>
        </div>
      </div>

      {/* ---------- headline ---------- */}
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="stat stat-blue">
          <div className="stat-label">Score</div>
          <div className="stat-value">{summary.score}<span style={{ fontSize: '1rem', color: 'var(--text-faint)' }}> / {summary.maxScore}</span></div>
          <div className="stat-sub">{summary.percentage}% of the paper</div>
        </div>
        <div className="stat stat-green">
          <div className="stat-label">Accuracy</div>
          <div className="stat-value">{summary.accuracy}%</div>
          <div className="stat-sub">{summary.correct} right of {summary.attempted} attempted</div>
        </div>
        <div className="stat stat-red">
          <div className="stat-label">Lost to negatives</div>
          <div className="stat-value">−{summary.negativeMarks}</div>
          <div className="stat-sub">{summary.wrong} wrong answers</div>
        </div>
        <div className="stat">
          <div className="stat-label">Attempted</div>
          <div className="stat-value">{summary.attemptRate}%</div>
          <div className="stat-sub">{summary.unattempted} left blank</div>
        </div>
      </div>

      {/* ---------- what to do next ---------- */}
      <div className="card">
        <h2>What to work on</h2>
        <ol style={{ paddingLeft: 20, margin: '10px 0 0' }}>
          {recommendations.map((r, i) => (
            <li key={i} style={{ marginBottom: 7 }}>{r}</li>
          ))}
        </ol>
      </div>

      {/* ---------- sections ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Section by section</h2>
          <span className="faint small">Marks earned against marks available</span>
        </div>

        <div style={{ height: 260, marginBottom: 14 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={sections} margin={{ top: 6, right: 8, left: -18, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7ecf2" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} tickFormatter={(v) => (v.length > 18 ? `${v.slice(0, 17)}…` : v)} />
              <YAxis
                tick={{ fontSize: 11 }}
                unit="%"
                domain={[Math.min(0, ...sections.map((s) => s.scoreRate)), 100]}
              />
              <Tooltip
                formatter={(value, name) => [`${value}%`, name === 'scoreRate' ? 'Marks earned' : 'Accuracy']}
                contentStyle={{ borderRadius: 8, border: '1px solid #dde3ea', fontSize: 13 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'scoreRate' ? 'Marks earned' : 'Accuracy')} />
              <Bar dataKey="scoreRate" fill="#1f5fd0" radius={[4, 4, 0, 0]} />
              <Bar dataKey="accuracy" fill="#9db9e8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Section</th>
                <th className="num">Score</th>
                <th className="num">Right</th>
                <th className="num">Wrong</th>
                <th className="num">Blank</th>
                <th className="num">Accuracy</th>
                <th className="num">Time</th>
                <th className="num">Avg / question</th>
                <th className="num">Negatives</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <tr key={s.key}>
                  <td><strong>{s.name}</strong></td>
                  <td className="num mono">{s.score} / {s.maxScore}</td>
                  <td className="num mono" style={{ color: 'var(--green)' }}>{s.correct}</td>
                  <td className="num mono" style={{ color: 'var(--red)' }}>{s.wrong}</td>
                  <td className="num mono">{s.unattempted}</td>
                  <td className="num mono">{s.accuracy}%</td>
                  <td className="num mono">{s.timeLabel}</td>
                  <td className="num mono">{formatDuration(s.avgTimePerQuestionMs)}</td>
                  <td className="num mono">−{s.negativeMarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ---------- speed vs accuracy ---------- */}
      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <h2>Speed against accuracy</h2>
            <span className="badge">median {speed.medianTimeLabel}</span>
          </div>
          <p className="muted small">
            Every attempted question sorted by whether it took more or less than your median time,
            and whether you got it right.
          </p>

          {speed.quadrants.map((q) => (
            <div key={q.label} style={{ marginBottom: 12 }}>
              <div className="row-between">
                <strong style={{ color: QUADRANT_COLOURS[q.label] }}>{q.label}</strong>
                <span className="mono small">
                  {q.count} question{q.count === 1 ? '' : 's'} · {formatDuration(q.timeMs)} · {q.marks > 0 ? '+' : ''}{q.marks} marks
                </span>
              </div>
              <div className="meter" style={{ margin: '4px 0 3px' }}>
                <span style={{ width: `${q.share}%`, background: QUADRANT_COLOURS[q.label] }} />
              </div>
              <div className="faint small">{q.meaning}</div>
            </div>
          ))}
        </div>

        <div className="card">
          <h2>Time spent per question</h2>
          <p className="muted small">
            Each dot is one question. Higher means you got it right; further right means it took
            longer.
          </p>
          <div style={{ height: 290 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 12, left: -20, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7ecf2" />
                <XAxis
                  type="number" dataKey="seconds" name="Seconds" unit="s"
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  type="number" dataKey="outcome" name="Outcome" domain={[-0.3, 1.3]}
                  ticks={[0, 1]} tickFormatter={(v) => (v === 1 ? 'Right' : 'Wrong')}
                  tick={{ fontSize: 11 }} width={58}
                />
                <ZAxis range={[46, 46]} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  contentStyle={{ borderRadius: 8, border: '1px solid #dde3ea', fontSize: 13 }}
                  formatter={(value, name) =>
                    name === 'Outcome' ? [value === 1 ? 'Right' : 'Wrong', 'Result'] : [`${value}s`, 'Time']
                  }
                  labelFormatter={() => ''}
                />
                <Scatter data={scatterData.filter((d) => d.outcome === 1)} fill="#16864c" />
                <Scatter data={scatterData.filter((d) => d.outcome === 0)} fill="#c42b35" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* ---------- mistakes + time ---------- */}
      <div className="grid grid-2">
        {mistakes.length > 0 && (
          <div className="card">
            <h2>Kinds of mistake</h2>
            <p className="muted small">Grouped by what the timing suggests went wrong.</p>
            {mistakes.map((m) => (
              <div key={m.name} style={{ paddingBottom: 11, marginBottom: 11, borderBottom: '1px solid var(--border)' }}>
                <div className="row-between">
                  <strong>{m.name}</strong>
                  <span className="badge badge-red">{m.count} · −{m.marksLost}</span>
                </div>
                <div className="faint small" style={{ marginTop: 3 }}>{m.advice}</div>
                <div className="mono small muted" style={{ marginTop: 4 }}>
                  Q{m.questions.slice(0, 18).join(', Q')}{m.questions.length > 18 ? '…' : ''}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="card">
          <h2>Where the time went</h2>
          <div className="grid grid-2" style={{ gap: 10, marginBottom: 14 }}>
            <div className="stat">
              <div className="stat-label">On wrong answers</div>
              <div className="stat-value" style={{ fontSize: '1.3rem' }}>{missed.timeOnWrongLabel}</div>
            </div>
            <div className="stat">
              <div className="stat-label">On blanks</div>
              <div className="stat-value" style={{ fontSize: '1.3rem' }}>{missed.timeOnBlankLabel}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Recoverable</div>
              <div className="stat-value" style={{ fontSize: '1.3rem' }}>{missed.recoverableTimeLabel}</div>
              <div className="stat-sub">time that earned nothing</div>
            </div>
            <div className="stat">
              <div className="stat-label">Never opened</div>
              <div className="stat-value" style={{ fontSize: '1.3rem' }}>{missed.neverVisited.length}</div>
              <div className="stat-sub">questions</div>
            </div>
          </div>

          <div className="alert alert-info" style={{ marginBottom: 14 }}>{whatIf.note}</div>

          <h3 style={{ fontSize: '0.95rem', marginBottom: 8 }}>Slowest questions</h3>
          <table>
            <tbody>
              {result.slowest.slice(0, 7).map((s) => (
                <tr key={s.number}>
                  <td style={{ padding: '5px 0', border: 0 }}>Q{s.number}</td>
                  <td className="num mono" style={{ padding: '5px 0', border: 0 }}>{s.timeLabel}</td>
                  <td className="num" style={{ padding: '5px 0', border: 0, width: 70 }}>
                    {s.isCorrect === true && <span className="badge badge-green">right</span>}
                    {s.isCorrect === false && <span className="badge badge-red">wrong</span>}
                    {s.isCorrect === null && <span className="badge">blank</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ---------- optional breakdowns ---------- */}
      {(byTopic.length > 0 || byDifficulty.length > 0) && (
        <div className="grid grid-2">
          {byTopic.length > 0 && (
            <div className="card">
              <h2>By topic</h2>
              <p className="muted small">Weakest first. Topics come from the review screen.</p>
              <table>
                <thead>
                  <tr><th>Topic</th><th className="num">Right</th><th className="num">Accuracy</th><th className="num">Time</th></tr>
                </thead>
                <tbody>
                  {byTopic.map((t) => (
                    <tr key={t.topic}>
                      <td>{t.topic}</td>
                      <td className="num mono">{t.correct}/{t.attempted}</td>
                      <td className="num mono">{t.accuracy}%</td>
                      <td className="num mono">{t.timeLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {byDifficulty.length > 0 && (
            <div className="card">
              <h2>By difficulty</h2>
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byDifficulty} dataKey="correct" nameKey="difficulty"
                      innerRadius={52} outerRadius={82} paddingAngle={3}
                    >
                      {byDifficulty.map((d, i) => (
                        <Cell key={d.difficulty} fill={['#16864c', '#1f5fd0', '#c42b35'][i % 3]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #dde3ea', fontSize: 13 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------- question by question ---------- */}
      <div className="card">
        <div className="card-head wrap">
          <h2>Every question</h2>
          <div className="segmented">
            {FILTERS.map((f) => (
              <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ width: 48 }}>Q</th>
                <th>Question</th>
                <th style={{ width: 70 }}>Yours</th>
                <th style={{ width: 70 }}>Correct</th>
                <th className="num" style={{ width: 78 }}>Time</th>
                <th className="num" style={{ width: 62 }}>Marks</th>
                <th style={{ width: 86 }}>Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.questionId}
                  onClick={() => setOpenQuestion(r)}
                  style={{ cursor: 'pointer' }}
                >
                  <td className="mono">{r.number}</td>
                  <td>{r.stem?.slice(0, 110) || <span className="faint">(no text)</span>}{r.stem?.length > 110 ? '…' : ''}</td>
                  <td className="mono" style={{ textTransform: 'uppercase' }}>{r.selected || '—'}</td>
                  <td className="mono" style={{ textTransform: 'uppercase' }}>{r.correctOption || '—'}</td>
                  <td className="num mono">{formatDuration(r.timeSpentMs)}</td>
                  <td className="num mono">{r.marks > 0 ? `+${r.marks}` : r.marks}</td>
                  <td>
                    {r.isCorrect === true && <span className="badge badge-green">right</span>}
                    {r.isCorrect === false && <span className="badge badge-red">wrong</span>}
                    {r.isCorrect === null && !r.answered && <span className="badge">skipped</span>}
                    {r.isCorrect === null && r.answered && <span className="badge badge-amber">no key</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="faint small" style={{ marginTop: 10, marginBottom: 0 }}>
          Click any row to see the full question and its answer.
        </p>
      </div>

      {openQuestion && (
        <div className="modal-backdrop" onClick={() => setOpenQuestion(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-head">
              <h2>Question {openQuestion.number}</h2>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenQuestion(null)}>Close</button>
            </div>

            <p style={{ whiteSpace: 'pre-wrap' }}>{openQuestion.stem}</p>

            <div className="options" style={{ marginBottom: 14 }}>
              {openQuestion.options?.map((o) => {
                const isRight = o.key === openQuestion.correctOption;
                const isYours = o.key === openQuestion.selected;
                return (
                  <div
                    key={o.key}
                    className={`option ${isRight ? 'correct' : isYours ? 'incorrect' : ''}`}
                    style={{ cursor: 'default' }}
                  >
                    <span className="option-key">{o.key})</span>
                    <span>{o.text}</span>
                    <div className="spacer" />
                    {isRight && <span className="badge badge-green">correct</span>}
                    {isYours && !isRight && <span className="badge badge-red">your answer</span>}
                  </div>
                );
              })}
            </div>

            {openQuestion.solution && (
              <>
                <h3 style={{ fontSize: '0.95rem' }}>Explanation</h3>
                <p className="muted small" style={{ whiteSpace: 'pre-wrap' }}>{openQuestion.solution}</p>
              </>
            )}

            <div className="row wrap faint small" style={{ gap: 14 }}>
              <span>Time: {formatDuration(openQuestion.timeSpentMs)}</span>
              <span>Visits: {openQuestion.visits}</span>
              <span>Answer changes: {openQuestion.answerChanges}</span>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
