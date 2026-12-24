export const DEFAULT_TIMEZONE = 'Africa/Addis_Ababa';
export const DEFAULT_CALENDAR_MODE = 'gregorian';

export const TIMEZONE_OPTIONS = [
  { value: 'Africa/Addis_Ababa', label: 'Africa/Addis_Ababa — Ethiopia (EAT, UTC+3)' },
  { value: 'Africa/Nairobi', label: 'Africa/Nairobi — Kenya (EAT, UTC+3)' },
  { value: 'Africa/Asmara', label: 'Africa/Asmara — Eritrea (EAT, UTC+3)' },
  { value: 'Africa/Djibouti', label: 'Africa/Djibouti — Djibouti (EAT, UTC+3)' },
  { value: 'Africa/Mogadishu', label: 'Africa/Mogadishu — Somalia (EAT, UTC+3)' },
  { value: 'Africa/Khartoum', label: 'Africa/Khartoum — Sudan (CAT, UTC+2)' },
  { value: 'Africa/Cairo', label: 'Africa/Cairo — Egypt (EET, UTC+2/+3)' },
  { value: 'Africa/Johannesburg', label: 'Africa/Johannesburg — South Africa (SAST, UTC+2)' },
  { value: 'UTC', label: 'UTC — Coordinated Universal Time (UTC+0)' },
  { value: 'Asia/Riyadh', label: 'Asia/Riyadh — Saudi Arabia (AST, UTC+3)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai — UAE (GST, UTC+4)' },
  { value: 'Europe/London', label: 'Europe/London — UK (GMT/BST)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin — Central Europe (CET/CEST)' },
  { value: 'America/New_York', label: 'America/New_York — US Eastern (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles — US Pacific (PST/PDT)' },
];

export const CALENDAR_MODE_OPTIONS = [
  {
    value: 'gregorian',
    label: 'Gregorian Calendar & Standard Time',
    description: 'Example: 23 Dec 2026, 8:08 AM',
  },
  {
    value: 'ethiopian',
    label: 'Ethiopian Calendar & Ethiopian Time',
    description: 'Example: 14 Tahsas 2019, 2:08 morning (LT)',
  },
  {
    value: 'both',
    label: 'Both — Gregorian & Ethiopian',
    description: 'Shows both Gregorian and Ethiopian date/time together',
  },
];

const ETHIOPIAN_MONTHS = [
  'Meskerem',
  'Tikimt',
  'Hidar',
  'Tahsas',
  'Tir',
  'Yekatit',
  'Megabit',
  'Miazia',
  'Ginbot',
  'Sene',
  'Hamle',
  'Nehase',
  'Pagume',
];

const GREGORIAN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const ETHIOPIAN_EPOCH_JDN = 1723856;

function gregorianToJdn(year, month, day) {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function gregorianToEthiopian(year, month, day) {
  const jdn = gregorianToJdn(year, month, day);
  const r = (jdn - ETHIOPIAN_EPOCH_JDN) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const etYear =
    4 * Math.floor((jdn - ETHIOPIAN_EPOCH_JDN) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const etMonth = Math.floor(n / 30) + 1;
  const etDay = (n % 30) + 1;
  return {
    year: etYear,
    month: etMonth,
    monthName: ETHIOPIAN_MONTHS[etMonth - 1] || `M${etMonth}`,
    day: etDay,
  };
}

export function toEthiopianTimeParts(hour24, minute, second = 0) {
  const etHour = ((hour24 + 18) % 12) || 12;
  let periodLabel = 'night';
  if (hour24 >= 6 && hour24 < 12) {
    periodLabel = 'morning';
  } else if (hour24 >= 12 && hour24 < 18) {
    periodLabel = 'afternoon';
  } else if (hour24 >= 18 && hour24 < 22) {
    periodLabel = 'evening';
  }

  return {
    hour: etHour,
    minute,
    second,
    periodLabel,
  };
}

function normalizeDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getZonedParts(date, timeZone) {
  const safeTz = timeZone || DEFAULT_TIMEZONE;
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }

  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value);
    }
  }

  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatGregorianDate(parts) {
  return `${pad2(parts.day)} ${GREGORIAN_MONTHS_SHORT[parts.month - 1]} ${parts.year}`;
}

function formatGregorianTime(parts) {
  const h12 = parts.hour % 12 || 12;
  const ampm = parts.hour >= 12 ? 'PM' : 'AM';
  return `${h12}:${pad2(parts.minute)} ${ampm}`;
}

function formatEthiopianDate(parts) {
  const et = gregorianToEthiopian(parts.year, parts.month, parts.day);
  return `${et.day} ${et.monthName} ${et.year}`;
}

function formatEthiopianTime(parts, { includeTag = false } = {}) {
  const etTime = toEthiopianTimeParts(parts.hour, parts.minute, parts.second);
  return `${etTime.hour}:${pad2(etTime.minute)} ${etTime.periodLabel}${includeTag ? ' (LT)' : ''}`;
}

function resolvePrefs(prefs) {
  const timezone = prefs?.timezone || DEFAULT_TIMEZONE;
  const mode =
    prefs?.calendarMode === 'ethiopian' ||
    prefs?.calendarMode === 'both' ||
    prefs?.calendarMode === 'gregorian'
      ? prefs.calendarMode
      : DEFAULT_CALENDAR_MODE;
  return { timezone, mode };
}

export function formatCampusDate(value, prefs, emptyFallback = '—') {
  const d = normalizeDate(value);
  if (!d) return emptyFallback;
  const { timezone, mode } = resolvePrefs(prefs);
  const parts = getZonedParts(d, timezone);
  if (mode === 'ethiopian') return formatEthiopianDate(parts);
  if (mode === 'both') return `${formatGregorianDate(parts)} · ${formatEthiopianDate(parts)}`;
  return formatGregorianDate(parts);
}

export function formatCampusTime(value, prefs, emptyFallback = '—') {
  const d = normalizeDate(value);
  if (!d) return emptyFallback;
  const { timezone, mode } = resolvePrefs(prefs);
  const parts = getZonedParts(d, timezone);
  if (mode === 'ethiopian') return formatEthiopianTime(parts, { includeTag: true });
  if (mode === 'both') {
    return `${formatGregorianTime(parts)} · ${formatEthiopianTime(parts, { includeTag: true })}`;
  }
  return formatGregorianTime(parts);
}

export function formatCampusDateTime(value, prefs, emptyFallback = '—') {
  const d = normalizeDate(value);
  if (!d) return emptyFallback;
  const { timezone, mode } = resolvePrefs(prefs);
  const parts = getZonedParts(d, timezone);
  const greg = `${formatGregorianDate(parts)}, ${formatGregorianTime(parts)}`;
  const eth = `${formatEthiopianDate(parts)}, ${formatEthiopianTime(parts, { includeTag: true })}`;
  if (mode === 'ethiopian') return eth;
  if (mode === 'both') return `${greg} · ${eth}`;
  return greg;
}

export function getTimezoneOptionList(currentValue) {
  if (!currentValue || TIMEZONE_OPTIONS.some((o) => o.value === currentValue)) {
    return TIMEZONE_OPTIONS;
  }
  return [{ value: currentValue, label: `${currentValue} (current)` }, ...TIMEZONE_OPTIONS];
}
