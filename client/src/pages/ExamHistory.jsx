import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine,
} from 'recharts';
import { api, formatDuration } from '../api.js';
import { useChartTheme } from '../theme.js';

/**
 * One paper's own record: every sitting of it, how the marks moved, and the
 * level earned from them.
 *
 * The progress screen answers "am I improving overall". This answers the
 * narrower and more useful question when you are about to re-sit a paper:
 * what did I score on this one last time, and what has to improve.
 */
export default function ExamHistory() {
  const { examId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const chart = useChartTheme();

  const load = () => api.examHistory(examId).then(setData).catch((err) => setError(err.message));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  const removeAttempt = async (attemptId) => {
    if (!window.confirm('Delete this attempt? Its marks and XP go with it.')) return;
    try {
      await api.deleteAttempt(attemptId);
      setData(null);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (error) {
    return (
      <main className="page">
        <div className="alert alert-error">{error}</div>
        <Link className="btn" to="/">Back to your papers</Link>
      </main>
    );
  }

  if (!data) {
    return <main className="page"><div className="empty"><span className="spinner" /></div></main>;
  }

  const { exam, attempts, unfinished, totals, level, levelUps, badges } = data;
  const earned = badges.filter((b) => b.earned);
  const locked = badges.filter((b) => !b.earned);

  return (
    <main className="page page-wide">
      <div className="page-head row-between wrap">
        <div>
          <div className="faint" style={{ marginBottom: 4 }}>
            <Link to="/">Your papers</Link> · history
          </div>
          <h1 style={{ lineHeight: 1.3 }}>{exam.title}</h1>
          <p>
            {totals.attempts} finished {totals.attempts === 1 ? 'sitting' : 'sittings'} of this{' '}
            {exam.totalQuestions}-question paper.
          </p>
        </div>
        <div className="row wrap">
          <Link className="btn btn-primary" to={`/exam/${exam._id}/setup`}>Take it again</Link>
          <Link className="btn" to={`/exam/${exam._id}/review`}>Review questions</Link>
        </div>
      </div>

      {/* ---------- level ---------- */}
      <div className="card level-card">
        <div className="row-between wrap" style={{ gap: 16 }}>
          <div className="row" style={{ gap: 14 }}>
            <div className="level-dial">
              <span className="level-dial-num">{level.level}</span>
              <span className="level-dial-cap">level</span>
            </div>
            <div>
              <h2 style={{ margin: 0 }}>{level.name}</h2>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                {level.xp} XP on this paper
                {level.xpForNext > 0 && ` · ${level.xpForNext} more to reach level ${level.nextLevel}`}
              </p>
            </div>
          </div>
          {totals.attempts > 1 && (
            <div className={`stat ${totals.improvement >= 0 ? 'stat-green' : 'stat-red'}`} style={{ minWidth: 150 }}>
              <div className="stat-label">Since your first go</div>
              <div className="stat-value">
                {totals.improvement > 0 ? '+' : ''}{totals.improvement}%
              </div>
            </div>
          )}
        </div>

        <div className="meter" style={{ marginTop: 16, height: 10 }}>
          <span style={{ width: `${level.progressPct}%` }} />
        </div>
        <div className="row-between faint" style={{ marginTop: 6 }}>
          <span>Level {level.level}</span>
          <span>{level.progressPct}%</span>
          <span>Level {level.nextLevel}</span>
        </div>

        <p className="faint small" style={{ marginTop: 12, marginBottom: 0 }}>
          XP comes from the score, accuracy, finishing the paper, keeping clear of negative
          marking, and beating your own best — so re-sitting a paper you have seen before still
          moves you up, as long as you do it better.
        </p>
      </div>

      {/* ---------- headline numbers ---------- */}
      <div className="grid grid-4" style={{ marginTop: 16, marginBottom: 16 }}>
        <div className="stat stat-blue">
          <div className="stat-label">Best</div>
          <div className="stat-value">{totals.bestPercentage ?? 0}%</div>
          <div className="stat-sub">{totals.bestScore} marks</div>
        </div>
        <div className="stat">
          <div className="stat-label">Latest</div>
          <div className="stat-value">{totals.latestPercentage ?? 0}%</div>
          <div className="stat-sub">attempt {totals.attempts}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Average</div>
          <div className="stat-value">{totals.averagePercentage ?? 0}%</div>
          <div className="stat-sub">{totals.averageAccuracy ?? 0}% accuracy</div>
        </div>
        <div className="stat stat-red">
          <div className="stat-label">Marks lost to negatives</div>
          <div className="stat-value">{totals.totalMarksLost}</div>
          <div className="stat-sub">across all sittings</div>
        </div>
      </div>

      {unfinished.length > 0 && (
        <div className="alert alert-warn">
          <strong>{unfinished.length} unfinished {unfinished.length === 1 ? 'attempt' : 'attempts'}</strong>{' '}
          on this paper. Unfinished attempts earn no XP.{' '}
          <Link to={`/attempt/${unfinished[0].attemptId}/take`}>Resume the latest</Link>.
        </div>
      )}

      {/* ---------- the trend ---------- */}
      {attempts.length >= 2 && (
        <div className="card">
          <div className="card-head">
            <h2>Marks across your sittings</h2>
            {totals.bestStreak >= 2 && (
              <span className="badge badge-green">
                Best run: {totals.bestStreak} improvements in a row
              </span>
            )}
          </div>
          <div style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={attempts} margin={{ top: 10, right: 12, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                <XAxis dataKey="index" tick={{ fontSize: 11, fill: chart.axis }} />
                <YAxis tick={{ fontSize: 11, fill: chart.axis }} unit="%" domain={[0, 100]} />
                <Tooltip
                  contentStyle={chart.tooltipStyle}
                  labelFormatter={(i) => {
                    const row = attempts[i - 1];
                    return row
                      ? `Attempt ${i} · ${new Date(row.submittedAt).toLocaleDateString()}`
                      : `Attempt ${i}`;
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {totals.bestPercentage !== null && (
                  <ReferenceLine
                    y={totals.bestPercentage}
                    stroke={chart.green}
                    strokeDasharray="5 4"
                    label={{
                      value: `best ${totals.bestPercentage}%`,
                      fontSize: 11,
                      fill: chart.axis,
                      position: 'insideTopLeft',
                    }}
                  />
                )}
                <Line type="monotone" dataKey="percentage" name="Score %" stroke={chart.primary} strokeWidth={2.2} dot={{ r: 3.5 }} />
                <Line type="monotone" dataKey="accuracy" name="Accuracy %" stroke={chart.green} strokeWidth={2.2} dot={{ r: 3.5 }} />
                <Line type="monotone" dataKey="attemptRate" name="Attempted %" stroke={chart.amber} strokeWidth={1.8} strokeDasharray="4 3" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {levelUps.length > 0 && (
            <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
              Levelled up on{' '}
              {levelUps.map((l, i) => (
                <span key={l.level}>
                  {i > 0 && ', '}attempt {l.atAttempt} (level {l.level})
                </span>
              ))}
              .
            </p>
          )}
        </div>
      )}

      {/* ---------- every sitting ---------- */}
      <div className="card">
        <h2>Every sitting</h2>
        <p className="muted small">Newest first. "Change" compares each attempt with the one before it.</p>
        <div className="table-scroll">
          <table className="history-table">
            <thead>
              <tr>
                <th>#</th><th>When</th>
                <th className="num">Score</th><th className="num">%</th>
                <th className="num">Change</th>
                <th className="num">Right</th><th className="num">Wrong</th><th className="num">Left blank</th>
                <th className="num">Accuracy</th><th className="num">Negatives</th>
                <th className="num">Time</th><th className="num">XP</th><th />
              </tr>
            </thead>
            <tbody>
              {[...attempts].reverse().map((a) => (
                <tr key={a.attemptId}>
                  <td className="mono">
                    {a.index}
                    {a.isPersonalBest && <span className="badge badge-green" style={{ marginLeft: 6 }}>PB</span>}
                  </td>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>
                    {new Date(a.submittedAt).toLocaleDateString()}
                    <div className="faint">
                      {new Date(a.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </td>
                  <td className="num mono">{a.score}/{a.maxScore}</td>
                  <td className="num mono">{a.percentage}%</td>
                  <td
                    className="num mono"
                    style={{
                      color:
                        !a.delta ? 'var(--text-faint)' : a.delta > 0 ? 'var(--green)' : 'var(--red)',
                    }}
                  >
                    {a.delta === null ? '—' : `${a.delta > 0 ? '+' : ''}${a.delta}%`}
                  </td>
                  <td className="num mono">{a.correct}</td>
                  <td className="num mono">{a.wrong}</td>
                  <td className="num mono">{a.unattempted}</td>
                  <td className="num mono">{a.accuracy}%</td>
                  <td className="num mono">−{a.negativeMarks}</td>
                  <td className="num mono small">{a.timeLabel || formatDuration(a.timeMs)}</td>
                  <td className="num mono" title={a.xpParts.map((x) => `${x.label}: +${x.xp}`).join('\n')}>
                    +{a.xp}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      <Link className="btn btn-sm" to={`/attempt/${a.attemptId}/result`}>Open</Link>
                      <button
                        className="btn btn-sm btn-ghost"
                        title="Delete this attempt"
                        aria-label={`Delete attempt ${a.index}`}
                        onClick={() => removeAttempt(a.attemptId)}
                      >
                        ✕
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ---------- sections, latest vs best ---------- */}
      {attempts.length > 0 && attempts[attempts.length - 1].sections.length > 1 && (
        <div className="card">
          <h2>Sections in your latest sitting</h2>
          <table>
            <thead>
              <tr>
                <th>Section</th>
                <th className="num">Marks earned</th>
                <th className="num">Accuracy</th>
                <th className="num">Best ever</th>
              </tr>
            </thead>
            <tbody>
              {attempts[attempts.length - 1].sections.map((s) => {
                const bestEver = Math.max(
                  ...attempts.map((a) => a.sections.find((x) => x.key === s.key)?.scoreRate ?? 0)
                );
                return (
                  <tr key={s.key}>
                    <td>{s.name}</td>
                    <td className="num mono">{s.scoreRate}%</td>
                    <td className="num mono">{s.accuracy}%</td>
                    <td className="num mono muted">{bestEver}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ---------- milestones ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Milestones</h2>
          <span className="badge badge-blue">{earned.length} of {badges.length}</span>
        </div>
        <div className="badge-wall">
          {[...earned, ...locked].map((b) => (
            <div key={b.key} className={`milestone ${b.earned ? 'is-earned' : ''}`}>
              <span className="milestone-tick">{b.earned ? '✓' : '○'}</span>
              <div>
                <strong>{b.name}</strong>
                <div className="faint">{b.hint}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
