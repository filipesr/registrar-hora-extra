/**
 * The employee's schedule and the month settings, kept in this browser only. Reads fall back to the
 * defaults on missing, invalid or blocked storage; writes never throw.
 */
import { DEFAULT_SCHEDULE, type GapDecisions, type MonthSettings, type Schedule, type WorkTime } from "./horas";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const SCHEDULE_KEY = "overtime_schedule";
const monthKey = (period: string) => `overtime_month_${period}`;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isTime = (t: unknown): t is WorkTime =>
  !!t && typeof t === "object" && TIME.test((t as WorkTime).start) && TIME.test((t as WorkTime).end) && (t as WorkTime).start !== (t as WorkTime).end;

function read(storage: StorageLike, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(storage: StorageLike, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Private window or blocked storage: the settings last until the page closes.
  }
}

export function loadSchedule(storage: StorageLike): Schedule {
  const v = read(storage, SCHEDULE_KEY) as Partial<Schedule> | null;
  if (!v || !isTime(v.weekday) || !(v.saturday === null || isTime(v.saturday))) return DEFAULT_SCHEDULE;
  return { weekday: { start: v.weekday.start, end: v.weekday.end }, saturday: v.saturday ? { start: v.saturday.start, end: v.saturday.end } : null };
}

export function saveSchedule(storage: StorageLike, schedule: Schedule): void {
  write(storage, SCHEDULE_KEY, schedule);
}

export function loadMonth(storage: StorageLike, period: string): MonthSettings {
  const v = read(storage, monthKey(period)) as Partial<MonthSettings> | null;
  const own = (d: unknown): d is string => typeof d === "string" && DATE.test(d) && d.startsWith(`${period}-`);
  return {
    holidays: Array.isArray(v?.holidays) ? v.holidays.filter(own) : [],
    shifts: Array.isArray(v?.shifts) ? v.shifts.filter((s) => own(s?.date) && isTime(s)).map((s) => ({ date: s.date, start: s.start, end: s.end })) : [],
  };
}

export function saveMonth(storage: StorageLike, period: string, month: MonthSettings): void {
  write(storage, monthKey(period), month);
}

/** Settings of several months merged (entries can touch more than one month). */
export function loadMonths(storage: StorageLike, periods: string[]): MonthSettings {
  const all = [...new Set(periods)].map((p) => loadMonth(storage, p));
  return { holidays: all.flatMap((m) => m.holidays), shifts: all.flatMap((m) => m.shifts) };
}

const GAPS_KEY = "overtime_gaps";

/** The employee's answers to "pausa ou nova jornada?" (by gap key). */
export function loadGaps(storage: StorageLike): GapDecisions {
  const v = read(storage, GAPS_KEY);
  if (!v || typeof v !== "object") return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((kv): kv is [string, "pause" | "new_shift"] => kv[1] === "pause" || kv[1] === "new_shift"));
}

export function saveGaps(storage: StorageLike, gaps: GapDecisions): void {
  write(storage, GAPS_KEY, gaps);
}

const NO_STORAGE: StorageLike = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

/**
 * The browser's localStorage, or an empty one where there is none (the server prerender of the page,
 * where reading the `localStorage` global throws). Safe to call during render.
 */
export function browserStorage(): StorageLike {
  try {
    return typeof globalThis.localStorage === "undefined" || globalThis.localStorage === null ? NO_STORAGE : globalThis.localStorage;
  } catch {
    return NO_STORAGE;
  }
}
