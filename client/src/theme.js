import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'mock-test-theme';
const ThemeContext = createContext({ theme: 'light', choice: 'system', setChoice: () => {} });

const systemTheme = () =>
  window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

function storedChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function ThemeProvider({ children }) {
  // 'system' follows the operating system; 'light'/'dark' is a deliberate choice.
  const [choice, setChoiceState] = useState(storedChoice);
  const [system, setSystem] = useState(systemTheme);

  // Keep following the OS while no explicit choice has been made.
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return undefined;
    const onChange = (e) => setSystem(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const theme = choice === 'system' ? system : choice;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const setChoice = (next) => {
    setChoiceState(next);
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // A blocked localStorage only costs the preference, not the theme.
    }
  };

  const value = useMemo(() => ({ theme, choice, setChoice }), [theme, choice]);
  return React.createElement(ThemeContext.Provider, { value }, children);
}

export const useTheme = () => useContext(ThemeContext);

/**
 * Recharts takes colours as props rather than CSS, so the palette has to exist
 * in JavaScript too. These mirror the tokens in styles.css.
 */
const CHART = {
  light: {
    grid: '#e7ecf2',
    axis: '#5b6775',
    tooltipBg: '#ffffff',
    tooltipBorder: '#dde3ea',
    tooltipText: '#16202c',
    primary: '#1f5fd0',
    primarySoft: '#9db9e8',
    green: '#16864c',
    red: '#c42b35',
    amber: '#a66400',
    series: ['#16864c', '#1f5fd0', '#c42b35'],
    quadrant: {
      'Fast & correct': '#16864c',
      'Slow & correct': '#1f5fd0',
      'Fast & wrong': '#a66400',
      'Slow & wrong': '#c42b35',
    },
  },
  dark: {
    grid: '#29323d',
    axis: '#9fadbd',
    tooltipBg: '#161d26',
    tooltipBorder: '#3b4653',
    tooltipText: '#e6edf5',
    primary: '#63a0fb',
    primarySoft: '#35558c',
    green: '#4ec98a',
    red: '#f47883',
    amber: '#e2ab4e',
    series: ['#4ec98a', '#63a0fb', '#f47883'],
    quadrant: {
      'Fast & correct': '#4ec98a',
      'Slow & correct': '#63a0fb',
      'Fast & wrong': '#e2ab4e',
      'Slow & wrong': '#f47883',
    },
  },
};

export function useChartTheme() {
  const { theme } = useTheme();
  const c = CHART[theme] || CHART.light;
  return useMemo(
    () => ({
      ...c,
      tooltipStyle: {
        borderRadius: 8,
        border: `1px solid ${c.tooltipBorder}`,
        background: c.tooltipBg,
        color: c.tooltipText,
        fontSize: 13,
      },
    }),
    [c]
  );
}
