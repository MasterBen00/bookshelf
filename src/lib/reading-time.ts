import type { ReadingDay } from "./reading-log";

const minute = 60_000;
export const idleAfter = 3 * minute;
// A longer gap between checks means the device slept or the tab was frozen.
const longestGap = minute;

export function createReadingClock(now: number) {
  let last: number | undefined = now;
  let active = now;

  return {
    activity(at: number) {
      active = at;
    },
    // Returns the reading time since the previous check. Call it whenever visibility changes.
    check(at: number, visible: boolean) {
      const from = last;
      last = visible ? at : undefined;
      if (from === undefined || at < from || at - from > longestGap) return 0;
      return Math.max(0, Math.min(at, active + idleAfter) - from);
    },
  };
}

export function localDay(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function summarizeReading(days: ReadingDay[]) {
  const total = days.reduce((sum, { milliseconds }) => sum + milliseconds, 0);
  return {
    minutes: Math.floor(total / minute),
    days: days.filter(({ milliseconds }) => milliseconds >= minute).length,
  };
}

export function readableMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}
