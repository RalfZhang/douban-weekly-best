// Date helpers. All dates are "YYYY-MM-DD" strings.
// Douban uses Beijing time (UTC+8) and updates the weekly chart on Fridays.

const DAY_MS = 86_400_000;
const BEIJING_OFFSET_MS = 8 * 3_600_000;

/** Calendar date in Beijing for a moment in time. */
export function beijingDate(at = new Date()) {
  return new Date(at.getTime() + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 5 = Friday … 6 = Saturday */
export function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The Friday on or before the given date. */
export function fridayOnOrBefore(date) {
  return addDays(date, -((weekday(date) + 2) % 7));
}

/** The Friday closest to the date (at most 3 days away): the week a chart belongs to. */
export function nearestFriday(date) {
  return addDays(date, ((8 - weekday(date)) % 7) - 3);
}

/**
 * Douban shows dates without a year ("11月27日"). Return the latest date with
 * this month and day that is not after `refDate` (one day of slack allowed).
 */
export function resolveMonthDay(month, day, refDate) {
  const limit = addDays(refDate, 1);
  const refYear = Number(refDate.slice(0, 4));
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  for (const year of [refYear + 1, refYear, refYear - 1]) {
    const date = `${year}-${mm}-${dd}`;
    if (isIsoDate(date) && date <= limit) return date;
  }
  return null;
}

/** Wayback timestamp ("20261128061753", UTC) to a Date. */
export function waybackTime(ts) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(ts);
  if (!m) throw new Error(`bad Wayback timestamp: ${ts}`);
  return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
}
