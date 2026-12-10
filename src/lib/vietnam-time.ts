/**
 * Vietnam's clock: UTC+7 all year, no daylight saving. Every time and date the
 * app shows is read on it, whatever the zone of the browser or the host.
 */
export const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const VIETNAM_OFFSET_MS = 7 * 3_600_000;

interface VietnamParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: VIETNAM_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

/** The calendar and clock reading of a moment in Vietnam. */
export function vietnamParts(time: number | Date): VietnamParts {
  const read: Record<string, number> = {};
  for (const part of PARTS.formatToParts(time)) {
    if (part.type !== 'literal') read[part.type] = Number(part.value);
  }
  return {
    year: read.year!,
    month: read.month!,
    day: read.day!,
    hour: read.hour!,
    minute: read.minute!,
    second: read.second!,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The day a moment falls on in Vietnam, as `yyyy-mm-dd`. */
export function vietnamDay(time: number | Date): string {
  const { year, month, day } = vietnamParts(time);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * `n` days, weeks, months or years before the Vietnam day of `time`, as `yyyy-mm-dd`. A month or a year
 * lands on the same day number, or the last day of the month when that one is shorter (31 March less a
 * month is 28 February, not 3 March).
 */
export function vietnamDaysBefore(time: number, n: number, unit: 'days' | 'weeks' | 'months' | 'years'): string {
  const { year, month, day } = vietnamParts(time);
  // Calendar arithmetic on UTC, so no zone of the host can move the day.
  if (unit === 'days' || unit === 'weeks') {
    const d = new Date(Date.UTC(year, month - 1, day));
    d.setUTCDate(d.getUTCDate() - (unit === 'weeks' ? 7 * n : n));
    return d.toISOString().slice(0, 10);
  }
  const monthsBack = unit === 'months' ? n : 12 * n;
  const index = year * 12 + (month - 1) - monthsBack;
  const y = Math.floor(index / 12);
  const m = index - y * 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, lastDay))}`;
}

/** `yyyymmdd hh:mm:ss` of a moment in Vietnam, for a name that sorts in the order it was made. */
export function vietnamStamp(time: number | Date): string {
  const { year, month, day, hour, minute, second } = vietnamParts(time);
  return `${year}${pad(month)}${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}
