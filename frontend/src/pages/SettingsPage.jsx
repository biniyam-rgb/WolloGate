import { useEffect, useMemo, useState } from 'react';
import { ButtonSpinner, SkeletonBlock } from '../components/LoadingUI';
import { useDisplayPreferences } from '../context/displayPreferencesContext';
import { apiRequest } from '../lib/api';
import {
  CALENDAR_MODE_OPTIONS,
  DEFAULT_CALENDAR_MODE,
  DEFAULT_TIMEZONE,
  formatCampusDateTime,
  getTimezoneOptionList,
  toEthiopianTimeParts,
} from '../lib/dateFormat';

function formatClockPair(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '—';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const h12 = h % 12 || 12;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const et = toEthiopianTimeParts(h, m);
  return `${h12}:${mStr} ${ampm} (${et.hour}:${mStr} ${et.periodLabel} LT)`;
}

function addMinutesToClock(hhmm, minutesToAdd) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hStr, mStr] = hhmm.split(':');
  const total = ((Number(hStr) * 60) + Number(mStr) + Number(minutesToAdd || 0)) % 1440;
  const hh = String(Math.floor((total + 1440) % 1440 / 60)).padStart(2, '0');
  const mm = String((total + 1440) % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function extractError(err) {
  const firstError = err.data?.errors
    ? Object.values(err.data.errors).flat()[0]
    : null;
  return firstError || err.message || 'Unable to save system settings.';
}

const GROUP_META = {
  general: {
    title: 'General & Campus Clock',
    subtitle: 'Set the campus timezone and choose whether dates and times display in Gregorian, Ethiopian, or both.',
    order: 1,
  },
  computers: {
    title: 'Student Computers',
    subtitle: 'Registration limits and IT Officer editing rules for student laptops.',
    order: 2,
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Control automated email notices triggered when registered computers exit campus.',
    order: 3,
  },
  curfew: {
    title: 'Campus Curfew & Late Entry',
    subtitle: 'Set allowed entry hours, late-entry Admin alerts, and the hard-block limit where Security Officers cannot allow entry.',
    order: 4,
  },
};

const SETTING_META = {
  timezone: {
    label: 'Campus Timezone',
    description: 'Used across dashboard day boundaries, charts, and email timestamps.',
  },
  calendar_mode: {
    label: 'Calendar & Time Format',
    description: 'Choose Gregorian calendar & standard time, Ethiopian calendar & Ethiopian time (LT), or both together.',
  },
  max_computers_per_owner: {
    label: 'Max Active Computers per Student',
    description: 'Optional maximum active registered computers allowed per student. Leave blank for unlimited.',
  },
  it_officer_can_update_any_computer: {
    label: 'Allow Any IT Officer to Update Computers',
    description: 'When enabled, any IT Officer can update a computer record. When disabled, only the registering officer or an Administrator can update it.',
  },
  email_notifications_enabled: {
    label: 'Enable Exit Email Notifications',
    description: 'Send informational email notices to students after a verified computer exit is recorded.',
  },
  curfew_enabled: {
    label: 'Enable Curfew & Late Entry Rule',
    description: 'Turn on time-based entry rules. When disabled, eligible students can enter at any hour without late flags.',
  },
  curfew_start_time: {
    label: 'Allowed Entry Cutoff Time',
    description: 'Arrivals at or after this time are flagged as late. Example: 21:00 = 9:00 PM / 3:00 evening LT.',
  },
  curfew_end_time: {
    label: 'Normal Morning Start Time',
    description: 'Time when normal on-time entry resumes after overnight curfew. Example: 06:00 = 6:00 AM / 12:00 morning LT.',
  },
  curfew_max_late_minutes: {
    label: 'Hard-Block After (minutes late)',
    description: 'Less than this many minutes late can be allowed with an Admin alert. At or beyond this limit, Allow Entry is blocked.',
  },
  curfew_repeat_window_days: {
    label: 'Repeat-Offense Tracking Window (days)',
    description: 'Number of past days counted when checking how many times a student has been late.',
  },
  curfew_repeat_alert_threshold: {
    label: 'Repeat-Late Alert Threshold',
    description: 'Flag the student as Repeatedly Late and escalate the Admin alert starting at this offense count (min 2).',
  },
};

function buildValuesMap(list) {
  const next = {};
  for (const s of list) {
    next[s.key] = s.value ?? '';
  }
  return next;
}

function ToggleSwitch({ id, checked, onChange }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition cursor-pointer ${
        checked
          ? 'bg-[#0f2942] border-[#0f2942]'
          : 'bg-slate-200 border-slate-300'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

function SettingsSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-4"
        >
          <div className="space-y-2">
            <SkeletonBlock className="h-4 w-44" />
            <SkeletonBlock className="h-3 w-80 max-w-full" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3 pt-2 border-t border-slate-100">
            <div className="sm:col-span-2 space-y-2">
              <SkeletonBlock className="h-3.5 w-36" />
              <SkeletonBlock className="h-3 w-64 max-w-full" />
            </div>
            <SkeletonBlock className="h-9 w-full rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SettingsPage() {
  const { updateDisplayPreferences, formatDateTime } = useDisplayPreferences();
  const [settings, setSettings] = useState([]);
  const [values, setValues] = useState({});
  const [savedValues, setSavedValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const data = await apiRequest('/api/settings');
        if (!active) return;
        const list = data.settings || [];
        const initial = buildValuesMap(list);
        setSettings(list);
        setValues(initial);
        setSavedValues(initial);
      } catch (err) {
        if (!active) return;
        setFeedback({ type: 'error', text: extractError(err) });
      } finally {
        if (active) setLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  const groupedSettings = useMemo(() => {
    const map = new Map();
    for (const s of settings) {
      const groupKey = s.group || 'general';
      if (!map.has(groupKey)) map.set(groupKey, []);
      map.get(groupKey).push(s);
    }

    return Array.from(map.entries())
      .map(([key, items]) => ({
        key,
        meta: GROUP_META[key] || {
          title: key.charAt(0).toUpperCase() + key.slice(1),
          subtitle: '',
          order: 99,
        },
        items,
      }))
      .sort((a, b) => a.meta.order - b.meta.order);
  }, [settings]);

  const isDirty = useMemo(() => {
    return settings.some((s) => (values[s.key] ?? '') !== (savedValues[s.key] ?? ''));
  }, [settings, values, savedValues]);

  const previewPrefs = useMemo(
    () => ({
      timezone: values.timezone || DEFAULT_TIMEZONE,
      calendarMode: values.calendar_mode || DEFAULT_CALENDAR_MODE,
    }),
    [values.timezone, values.calendar_mode],
  );

  const timezoneOptions = useMemo(
    () => getTimezoneOptionList(values.timezone),
    [values.timezone],
  );

  function setValue(key, nextValue) {
    setValues((prev) => ({ ...prev, [key]: nextValue }));
    if (feedback.type === 'success') {
      setFeedback({ type: '', text: '' });
    }
  }

  function handleReset() {
    setValues(savedValues);
    setFeedback({ type: '', text: '' });
  }

  async function handleSave(event) {
    event.preventDefault();
    setSaving(true);
    setFeedback({ type: '', text: '' });

    try {
      const payload = settings.map((s) => ({
        key: s.key,
        value: values[s.key] === '' ? null : String(values[s.key]),
      }));
      const data = await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: payload }),
      });
      const updatedList = data.settings || [];
      const synced = buildValuesMap(updatedList);
      setSettings(updatedList);
      setValues(synced);
      setSavedValues(synced);
      updateDisplayPreferences({
        timezone: synced.timezone || DEFAULT_TIMEZONE,
        calendarMode: synced.calendar_mode || DEFAULT_CALENDAR_MODE,
      });
      setFeedback({ type: 'success', text: data.message });
    } catch (err) {
      setFeedback({ type: 'error', text: extractError(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-white p-5 border border-slate-200 shadow-xs">
        <h2 className="text-base font-bold text-slate-900">System Settings</h2>
        <p className="text-xs text-slate-600 mt-1">
          Configure campus timezone, Gregorian or Ethiopian calendar &amp; time display, student computer rules, and exit email alerts. Every change is audit-logged.
        </p>
      </div>

      {feedback.text && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <SettingsSkeleton />
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          {groupedSettings.map((group) => (
            <section
              key={group.key}
              className="rounded-xl bg-white p-6 border border-slate-200 shadow-xs space-y-5"
            >
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-slate-900">{group.meta.title}</h3>
                {group.meta.subtitle && (
                  <p className="text-xs text-slate-500 mt-0.5">{group.meta.subtitle}</p>
                )}
              </div>

              <div className="space-y-5">
                {group.items.map((s) => {
                  const meta = SETTING_META[s.key];
                  const isBoolean = s.value_type === 'boolean';
                  const currentMode = CALENDAR_MODE_OPTIONS.find((o) => o.value === values.calendar_mode);
                  const isCurfewEnabled = (values.curfew_enabled ?? '1') === '1';
                  const isCurfewFieldDisabled =
                    group.key === 'curfew' && s.key !== 'curfew_enabled' && !isCurfewEnabled;

                  return (
                    <div
                      key={s.key}
                      className={`grid gap-3 sm:grid-cols-3 sm:items-start pb-5 border-b border-slate-100 last:border-b-0 last:pb-0 transition-opacity ${
                        isCurfewFieldDisabled ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`setting-${s.key}`}
                          className="text-sm font-semibold text-slate-900"
                        >
                          {meta?.label || s.key}
                        </label>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {meta?.description || s.description}
                        </p>
                        {s.key === 'calendar_mode' && currentMode && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            {currentMode.description}
                          </p>
                        )}
                      </div>

                      <div className={isBoolean ? 'flex flex-col sm:items-end gap-1.5' : 'space-y-1.5'}>
                        {s.key === 'timezone' ? (
                          <select
                            id={`setting-${s.key}`}
                            value={values[s.key] || DEFAULT_TIMEZONE}
                            onChange={(e) => setValue(s.key, e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          >
                            {timezoneOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : s.key === 'calendar_mode' ? (
                          <select
                            id={`setting-${s.key}`}
                            value={values[s.key] || DEFAULT_CALENDAR_MODE}
                            onChange={(e) => setValue(s.key, e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          >
                            {CALENDAR_MODE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : isBoolean ? (
                          <div className="flex items-center gap-2.5 pt-0.5">
                            <span className="text-xs font-medium text-slate-600">
                              {(values[s.key] || '0') === '1' ? 'Enabled' : 'Disabled'}
                            </span>
                            <ToggleSwitch
                              id={`setting-${s.key}`}
                              checked={(values[s.key] || '0') === '1'}
                              onChange={(next) => setValue(s.key, next ? '1' : '0')}
                            />
                          </div>
                        ) : s.key === 'curfew_start_time' || s.key === 'curfew_end_time' ? (
                          <div className="space-y-1">
                            <input
                              id={`setting-${s.key}`}
                              type="time"
                              disabled={isCurfewFieldDisabled}
                              value={values[s.key] || (s.key === 'curfew_start_time' ? '21:00' : '06:00')}
                              onChange={(e) => setValue(s.key, e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-800 disabled:bg-slate-100 disabled:cursor-not-allowed"
                            />
                            <p className="text-[11px] text-slate-500">
                              {formatClockPair(values[s.key] || (s.key === 'curfew_start_time' ? '21:00' : '06:00'))}
                            </p>
                          </div>
                        ) : (
                          <input
                            id={`setting-${s.key}`}
                            type={s.value_type === 'integer' ? 'number' : 'text'}
                            disabled={isCurfewFieldDisabled}
                            min={
                              s.key === 'curfew_repeat_alert_threshold'
                                ? 2
                                : s.value_type === 'integer'
                                  ? 1
                                  : undefined
                            }
                            max={
                              s.key === 'curfew_max_late_minutes'
                                ? 720
                                : s.key === 'curfew_repeat_window_days'
                                  ? 365
                                  : s.key === 'curfew_repeat_alert_threshold'
                                    ? 20
                                    : undefined
                            }
                            placeholder={
                              {
                                max_computers_per_owner: 'Unlimited (blank)',
                                curfew_max_late_minutes: 'e.g. 120',
                                curfew_repeat_window_days: 'e.g. 30',
                                curfew_repeat_alert_threshold: 'e.g. 2',
                              }[s.key] || 'Enter value'
                            }
                            value={values[s.key] ?? ''}
                            onChange={(e) => setValue(s.key, e.target.value)}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-800 disabled:bg-slate-100 disabled:cursor-not-allowed"
                          />
                        )}

                        {s.updated_by && (
                          <p className="text-[11px] text-slate-400">
                            Updated by {s.updated_by.name}
                            {s.updated_at ? ` · ${formatDateTime(s.updated_at)}` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {group.key === 'curfew' && (() => {
                const enabled = (values.curfew_enabled ?? '1') === '1';
                const start = values.curfew_start_time || '21:00';
                const end = values.curfew_end_time || '06:00';
                const maxMins = Math.max(1, Number(values.curfew_max_late_minutes || 120));
                const blockStart = addMinutesToClock(start, maxMins);
                const hrs = Math.floor(maxMins / 60);
                const mins = maxMins % 60;
                const limitLabel = hrs > 0 ? `${hrs} hr${mins ? ` ${mins} min` : ''}` : `${maxMins} min`;

                return (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Rule Summary
                    </p>
                    {enabled ? (
                      <div className="grid gap-1.5 sm:grid-cols-3 pt-1">
                        <div>
                          <span className="font-semibold text-emerald-700">On Time</span>
                          <p className="text-slate-700 mt-0.5">
                            {formatClockPair(end)} → before {formatClockPair(start)}
                          </p>
                        </div>
                        <div>
                          <span className="font-semibold text-amber-700">Late (Allowed + Admin Alert)</span>
                          <p className="text-slate-700 mt-0.5">
                            {formatClockPair(start)} → under {limitLabel} late
                          </p>
                        </div>
                        <div>
                          <span className="font-semibold text-rose-700">Hard-Blocked (Cannot Allow)</span>
                          <p className="text-slate-700 mt-0.5">
                            From {formatClockPair(blockStart)} ({limitLabel}+ late) until {formatClockPair(end)}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-slate-600">
                        Curfew rule is currently disabled — eligible students can enter at any hour.
                      </p>
                    )}
                  </div>
                );
              })()}

              {group.key === 'general' && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Live Preview
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {formatCampusDateTime(nowTick, previewPrefs)}
                    </p>
                  </div>
                  <div className="text-xs text-slate-500 sm:text-right space-y-0.5">
                    <p>
                      Gregorian:{' '}
                      <span className="font-medium text-slate-700">
                        {formatCampusDateTime(nowTick, { timezone: previewPrefs.timezone, calendarMode: 'gregorian' })}
                      </span>
                    </p>
                    <p>
                      Ethiopian:{' '}
                      <span className="font-medium text-slate-700">
                        {formatCampusDateTime(nowTick, { timezone: previewPrefs.timezone, calendarMode: 'ethiopian' })}
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </section>
          ))}

          <div className="rounded-xl bg-white px-6 py-4 border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {isDirty ? (
                <span className="font-semibold text-amber-700">You have unsaved changes.</span>
              ) : (
                'All settings are saved.'
              )}
            </p>
            <div className="flex items-center gap-2.5">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={saving}
                  className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
                >
                  Reset
                </button>
              )}
              <button
                type="submit"
                disabled={saving || !isDirty}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0f2942] hover:bg-[#173a5c] disabled:opacity-50 px-5 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {saving && <ButtonSpinner className="h-4 w-4" />}
                <span>{saving ? 'Saving…' : 'Save Settings'}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
