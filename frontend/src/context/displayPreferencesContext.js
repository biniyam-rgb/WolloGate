import { createContext, useContext } from 'react';
import {
  DEFAULT_CALENDAR_MODE,
  DEFAULT_TIMEZONE,
  formatCampusDate,
  formatCampusDateTime,
  formatCampusTime,
} from '../lib/dateFormat';

const DEFAULT_VALUE = {
  timezone: DEFAULT_TIMEZONE,
  calendarMode: DEFAULT_CALENDAR_MODE,
  updateDisplayPreferences: () => {},
  formatDate: (value, emptyFallback = '—') =>
    formatCampusDate(value, { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE }, emptyFallback),
  formatTime: (value, emptyFallback = '—') =>
    formatCampusTime(value, { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE }, emptyFallback),
  formatDateTime: (value, emptyFallback = '—') =>
    formatCampusDateTime(value, { timezone: DEFAULT_TIMEZONE, calendarMode: DEFAULT_CALENDAR_MODE }, emptyFallback),
};

export const DisplayPreferencesContext = createContext(DEFAULT_VALUE);

export function useDisplayPreferences() {
  return useContext(DisplayPreferencesContext);
}
