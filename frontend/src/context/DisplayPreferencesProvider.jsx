import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api';
import {
  DEFAULT_CALENDAR_MODE,
  DEFAULT_TIMEZONE,
  formatCampusDate,
  formatCampusDateTime,
  formatCampusTime,
} from '../lib/dateFormat';
import { DisplayPreferencesContext } from './displayPreferencesContext';

const STORAGE_KEY = 'wologate-display-prefs';

function readCachedPrefs() {
  if (typeof window === 'undefined') {
    return { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE };
    }
    const parsed = JSON.parse(raw);
    const timezone = typeof parsed?.timezone === 'string' && parsed.timezone ? parsed.timezone : DEFAULT_TIMEZONE;
    const calendarMode =
      parsed?.calendarMode === 'ethiopian' ||
      parsed?.calendarMode === 'both' ||
      parsed?.calendarMode === 'gregorian'
        ? parsed.calendarMode
        : DEFAULT_CALENDAR_MODE;
    return { timezone, calendarMode };
  } catch {
    return { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE };
  }
}

function writeCachedPrefs(prefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access errors.
  }
}

export function DisplayPreferencesProvider({ children }) {
  const [prefs, setPrefs] = useState(readCachedPrefs);

  const updateDisplayPreferences = useCallback((next) => {
    setPrefs((prev) => {
      const timezone = typeof next?.timezone === 'string' && next.timezone ? next.timezone : prev.timezone;
      const candidateMode = next?.calendarMode ?? next?.calendar_mode;
      const calendarMode =
        candidateMode === 'ethiopian' || candidateMode === 'both' || candidateMode === 'gregorian'
          ? candidateMode
          : prev.calendarMode;
      const updated = { timezone, calendarMode };
      writeCachedPrefs(updated);
      return updated;
    });
  }, []);

  useEffect(() => {
    let active = true;

    async function loadPrefs() {
      try {
        const data = await apiRequest('/api/display-preferences');
        if (!active || !data) return;
        updateDisplayPreferences(data);
      } catch {
        // Keep cached/default display preferences if API is temporarily unavailable.
      }
    }

    loadPrefs();
    return () => {
      active = false;
    };
  }, [updateDisplayPreferences]);

  const value = useMemo(() => {
    const formatDate = (input, emptyFallback = '—') => formatCampusDate(input, prefs, emptyFallback);
    const formatTime = (input, emptyFallback = '—') => formatCampusTime(input, prefs, emptyFallback);
    const formatDateTime = (input, emptyFallback = '—') => formatCampusDateTime(input, prefs, emptyFallback);

    return {
      timezone: prefs.timezone,
      calendarMode: prefs.calendarMode,
      updateDisplayPreferences,
      formatDate,
      formatTime,
      formatDateTime,
    };
  }, [prefs, updateDisplayPreferences]);

  return (
    <DisplayPreferencesContext.Provider value={value}>
      {children}
    </DisplayPreferencesContext.Provider>
  );
}
