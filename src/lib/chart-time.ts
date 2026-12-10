import { TickMarkType, type Time } from 'lightweight-charts';
import { VIETNAM_TIME_ZONE } from './vietnam-time';

/** The moment a chart's time stands for, in ms: a bar's time is seconds since the epoch. */
function msOf(time: Time): number {
  return (time as number) * 1000;
}

/**
 * The crosshair's label: the date, and the clock too when the bar has one. A
 * daily bar is stamped at its UTC midnight (07:00 in Vietnam), so a moment at
 * UTC midnight is just its date, and an intraday bar shows its Vietnam clock.
 */
export function vietnamCrosshairLabel(time: Time): string {
  const at = msOf(time);
  const date = new Intl.DateTimeFormat(undefined, { timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: 'short', year: 'numeric' }).format(at);
  const utc = new Date(at);
  if (utc.getUTCHours() === 0 && utc.getUTCMinutes() === 0 && utc.getUTCSeconds() === 0) return date;
  const clock = new Intl.DateTimeFormat(undefined, { timeZone: VIETNAM_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  return `${date} ${clock}`;
}

/**
 * The axis mark: the year, the month, the day, or the clock, as the chart
 * calls for it, in Vietnam time.
 */
export function vietnamTickMark(time: Time, tickMarkType: TickMarkType): string {
  const at = msOf(time);
  const options: Intl.DateTimeFormatOptions = { timeZone: VIETNAM_TIME_ZONE };
  switch (tickMarkType) {
    case TickMarkType.Year:
      return new Intl.DateTimeFormat(undefined, { ...options, year: 'numeric' }).format(at);
    case TickMarkType.Month:
      return new Intl.DateTimeFormat(undefined, { ...options, month: 'short', year: '2-digit' }).format(at);
    case TickMarkType.DayOfMonth:
      return new Intl.DateTimeFormat(undefined, { ...options, day: '2-digit', month: 'short' }).format(at);
    default:
      return new Intl.DateTimeFormat(undefined, { ...options, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  }
}

/**
 * The chart library reads its times in UTC unless told otherwise, so an
 * intraday bar at 09:00 Vietnam would be drawn as 02:00. Every chart is given
 * this localization at creation: the crosshair's label, and the axis's marks
 * (see `vietnamTickMark`).
 */
export const VIETNAM_LOCALIZATION = { timeFormatter: vietnamCrosshairLabel };

/**
 * The labels a chart is given once it exists: `format` (of a moment in ms)
 * when one is wanted, such as replay's bar numbers, else Vietnam's own.
 */
export function chartTimeOptions(format?: (timeMs: number) => string) {
  if (!format) return { localization: VIETNAM_LOCALIZATION, timeScale: { tickMarkFormatter: vietnamTickMark } };
  const label = (time: Time) => format(msOf(time));
  return { localization: { timeFormatter: label }, timeScale: { tickMarkFormatter: label } };
}
