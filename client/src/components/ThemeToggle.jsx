import React from 'react';
import { useTheme } from '../theme.js';

const SunIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

const MoonIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
  </svg>
);

/**
 * Switches between day and night. Until it is touched the app follows the
 * operating system, so it starts out matching everything else on the screen.
 */
export default function ThemeToggle({ compact = false }) {
  const { theme, choice, setChoice } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';

  const label = `Switch to ${next} mode${choice === 'system' ? ' (currently following your system)' : ''}`;

  return (
    <button
      type="button"
      className={`btn btn-ghost ${compact ? 'btn-sm' : ''} theme-toggle`}
      onClick={() => setChoice(next)}
      title={label}
      aria-label={label}
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      {!compact && <span className="theme-toggle-text">{theme === 'dark' ? 'Day' : 'Night'}</span>}
    </button>
  );
}
