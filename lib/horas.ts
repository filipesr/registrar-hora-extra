/**
 * The month's overtime and night hours by the payroll's own rules (lib/regras, copied from payroll2),
 * from the schedule the employee entered and the month settings (holidays, days with another shift).
 * Paraguay only. Pure: no storage, no UI.
 */
import type { OvertimeEntry } from "@/types/overtime";
import { attendanceIntervals, type Iv } from "./regras/attendance/grid";
import type { BaseSchedule, Holiday, OvertimeFile, ScheduleEntry } from "./regras/domain/types";
import { explainOvertimeFiles } from "./regras/overtime/payroll";
import { dayPlansRange, effectiveRecords, planRange, resolveEmployee } from "./regras/schedule/resolve";

export interface WorkTime {
  /** 'HH:MM' */
  start: string;
  end: string;
}

/** The employee's usual schedule; `saturday: null` = no work on Saturdays. */
export interface Schedule {
  weekday: WorkTime;
  saturday: WorkTime | null;
}

/** Settings of one month: holidays and days with another shift (an event). */
export interface MonthSettings {
  /** 'YYYY-MM-DD' */
  holidays: string[];
  shifts: { date: string; start: string; end: string }[];
}

export const DEFAULT_SCHEDULE: Schedule = { weekday: { start: "08:00", end: "17:00" }, saturday: { start: "08:00", end: "15:00" } };

/** Paraguay: night from 20:00 to 06:00 (by the clock). */
export const NIGHT = { start: 20, end: 6 };

export interface ChartColumn {
  date: string;
  /** 0 = Sunday. */
  weekday: number;
  /** Sunday, holiday or day off. */
  free: boolean;
  /** Minutes from the column day's 00:00 (may pass 1440); worked includes the presumed jornada. */
  worked: [number, number][];
  extra: [number, number][];
  night: [number, number][];
}

/** A 2–8 h interval between two entries: pause in the same jornada, or a new jornada (the employee chooses). */
export interface GapChoice {
  /** Key of the decision (`gapDecisions`). */
  key: string;
  /** The entry after the interval (where the question is shown). */
  entryId: string;
  hours: number;
  decision: "pause" | "new_shift";
}

export type GapDecisions = Record<string, "pause" | "new_shift">;

export interface MonthResult {
  /** Hours. `registered` = sum of the entries as typed. */
  totals: { registered: number; extra: number; night: number };
  /** Overtime and night hours of each entry (the table's HE and AN columns); they add up to the totals. */
  byEntry: Map<string, { extra: number; night: number }>;
  gaps: GapChoice[];
  /** Hours by the date the jornada started. */
  days: Map<string, { extra: number; night: number }>;
  chart: { startHour: number; endHour: number; columns: ChartColumn[] };
}

const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
};
const span = (t: WorkTime) => {
  let d = toMin(t.end) - toMin(t.start);
  if (d <= 0) d += 1440;
  return d / 60;
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const lastDay = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};
const round2 = (h: number) => Math.round(h * 100) / 100;
const parseDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/**
 * The period the employee reports (overtime is sent until the 20th and paid the next month): from the
 * 15th of the previous month to the end of the reference month — the current month (`today`), or the
 * month of an entry dated later. `period` = the reference month.
 */
export function windowOf(entries: Pick<OvertimeEntry, "date">[], today: Date = new Date()): { from: string; to: string; period: string } {
  const latest = entries.map((e) => e.date).sort().at(-1);
  const todayIso = toDate(today);
  const ref = latest && latest.slice(0, 7) > todayIso.slice(0, 7) ? parseDay(latest) : today;
  const period = `${ref.getFullYear()}-${pad2(ref.getMonth() + 1)}`;
  const from = toDate(new Date(ref.getFullYear(), ref.getMonth() - 1, 15));
  return { from, to: `${period}-${pad2(lastDay(period))}`, period };
}
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validEntry = (x: OvertimeEntry) =>
  /^\d{4}-\d{2}-\d{2}$/.test(x.date) && !Number.isNaN(new Date(`${x.date}T00:00:00`).getTime()) && TIME.test(x.startTime) && TIME.test(x.endTime);

export function computeMonth(
  entries: OvertimeEntry[],
  schedule: Schedule,
  month: MonthSettings,
  period: string,
  gapDecisions: GapDecisions = {},
  /** Days shown in the chart ('YYYY-MM-DD'); default: the calendar month of `period`. */
  window: { from: string; to: string } = { from: `${period}-01`, to: `${period}-${pad2(lastDay(period))}` },
): MonthResult {
  const file: OvertimeFile = {
    fileName: "registro",
    name: "",
    cpf: "",
    // A malformed stored entry (old or edited storage) is left out instead of breaking the page.
    entries: entries.filter(validEntry).map((x) => ({ id: x.id, date: x.date, startTime: x.startTime, endTime: x.endTime, hours: span({ start: x.startTime, end: x.endTime }), description: x.description })),
  };
  const records = effectiveRecords([file], undefined);
  const range = planRange(period, records);
  const from = range.from < window.from ? range.from : window.from;
  const to = range.to > window.to ? range.to : window.to;
  // As payroll: the company schedule is the base and the employee's own is the personal one (a shift on
  // a Saturday the employee does not usually work still takes the company Saturday hours).
  const toBase = (sch: Schedule): BaseSchedule => ({
    weekday: { ...sch.weekday, hours: span(sch.weekday) },
    saturday: sch.saturday ? { ...sch.saturday, hours: span(sch.saturday) } : { start: "", end: "", hours: 0 },
  });
  const shiftEntries: ScheduleEntry[] = month.shifts.map((s) => ({ employeeId: "eu", date: s.date, kind: "shift", start: s.start, end: s.end }));
  const holidays: Holiday[] = month.holidays.map((date) => ({ date, name: "" }));
  const holidayDates = month.holidays;
  const days = dayPlansRange(from, to, toBase(DEFAULT_SCHEDULE), shiftEntries, holidays, "eu", toBase(schedule));
  const res = resolveEmployee({ period, records, days, gapDecisions, partOfDay: [], holidayDates });
  let segments = null;
  try {
    segments = explainOvertimeFiles([{ fileName: "registro", entries: res.entries }], { regime: "Paraguay", salary: 1, currency: "PYG", holidays: holidayDates, mode: "overtime_only" }).segments;
  } catch {
    // Unreadable entries: worked time only (no overtime/night) — the form validates the times.
  }
  const iv = attendanceIntervals({ period, res, segments, night: NIGHT, holidayDates });

  const byEntry = new Map<string, { extra: number; night: number }>();
  for (const seg of segments ?? []) {
    if (seg.duplicate) continue;
    const t = byEntry.get(seg.entryId) ?? { extra: 0, night: 0 };
    byEntry.set(seg.entryId, { extra: t.extra + seg.overtimeHours, night: t.night + seg.nightHours });
  }
  for (const [id, t] of byEntry) byEntry.set(id, { extra: round2(t.extra), night: round2(t.night) });

  // Intervals the rules cannot classify alone (2–8 h): the default comes from the resolution.
  const recs = res.groups.flatMap((g) => g.records);
  const groupOf = new Map(res.groups.flatMap((g, i) => g.records.map((r) => [r.id, i] as const)));
  const gaps: GapChoice[] = res.doubts
    .filter((d) => d.kind === "gap" && d.gapKey)
    .map((d) => {
      const [prevId, nextId] = d.gapKey!.split(">");
      const prev = recs.find((r) => r.id === prevId)!;
      const next = recs.find((r) => r.id === nextId)!;
      return {
        key: d.gapKey!,
        entryId: next.sourceId,
        hours: round2((next.start.getTime() - prev.end.getTime()) / 3_600_000),
        decision: groupOf.get(prevId) === groupOf.get(nextId) ? "pause" : "new_shift",
      };
    });

  const daysOut = new Map<string, { extra: number; night: number }>();
  let extra = 0;
  let night = 0;
  for (const [date, t] of iv.totals) {
    if (!t.extra && !t.night) continue;
    daysOut.set(date, { extra: round2(t.extra / 60), night: round2(t.night / 60) });
    extra += t.extra;
    night += t.night;
  }

  const plans = new Map(days.map((d) => [d.date, d]));
  // The presumed jornada is limited to one month per run (as in payroll): one run per month of the window.
  const presumedRuns = new Map<string, ReturnType<typeof attendanceIntervals>>([[period, iv]]);
  const presumedOf = (date: string) => {
    const p = date.slice(0, 7);
    let run = presumedRuns.get(p);
    if (!run) presumedRuns.set(p, (run = attendanceIntervals({ period: p, res, segments, night: NIGHT, holidayDates })));
    return run.byDate.get(date)?.presumed ?? [];
  };
  const columns: ChartColumn[] = [];
  for (let day = parseDay(window.from); toDate(day) <= window.to; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    const date = toDate(day);
    const day0 = day.getTime();
    const rel = (ivs: Iv[]) => ivs.map(([a, b]): [number, number] => [Math.round((a - day0) / 60_000), Math.round((b - day0) / 60_000)]).sort((p, q) => p[0] - q[0]);
    const di = iv.byDate.get(date);
    const kind = plans.get(date)?.kind;
    const weekday = day.getDay();
    columns.push({
      date,
      weekday,
      free: kind === "sunday" || kind === "holiday" || kind === "off" || (!kind && weekday === 0),
      worked: rel([...presumedOf(date), ...(di?.worked ?? [])]),
      extra: rel(di?.extra ?? []),
      night: rel(di?.night ?? []),
    });
  }
  // Axis: from the schedule's start to its end, widened to cover every shift and entry of the month.
  const starts = [toMin(schedule.weekday.start), ...(schedule.saturday ? [toMin(schedule.saturday.start)] : [])];
  const ends = [toMin(schedule.weekday.start) + span(schedule.weekday) * 60, ...(schedule.saturday ? [toMin(schedule.saturday.start) + span(schedule.saturday) * 60] : [])];
  for (const c of columns) for (const [a, b] of c.worked) {
    starts.push(a);
    ends.push(b);
  }
  for (const s of month.shifts) {
    starts.push(toMin(s.start));
    ends.push(toMin(s.start) + span(s) * 60);
  }
  const startHour = Math.floor(Math.min(...starts) / 60);
  const endHour = Math.ceil(Math.max(...ends) / 60);

  return {
    totals: { registered: round2(file.entries.reduce((s, x) => s + x.hours, 0)), extra: round2(extra / 60), night: round2(night / 60) },
    byEntry,
    gaps,
    days: daysOut,
    chart: { startHour, endHour, columns },
  };
}

/** Overtime hours of the day `date` would have with `extraEntry` added (the form's > 4 h warning). */
export function dayOvertimeWith(entries: OvertimeEntry[], extraEntry: OvertimeEntry, schedule: Schedule, month: MonthSettings, gapDecisions: GapDecisions = {}): number {
  const period = extraEntry.date.slice(0, 7);
  return computeMonth([...entries, extraEntry], schedule, month, period, gapDecisions).days.get(extraEntry.date)?.extra ?? 0;
}


/** Days of the chart: the window, but from the 1st of the reference month when the previous month has no entry in it. */
export function chartRangeOf(entries: Pick<OvertimeEntry, "date">[], win: { from: string; to: string; period: string }): { from: string; to: string } {
  const monthStart = `${win.period}-01`;
  const previous = entries.some((e) => e.date >= win.from && e.date < monthStart);
  return { from: previous ? win.from : monthStart, to: win.to };
}
