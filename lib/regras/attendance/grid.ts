// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/**
 * Grid model of the "planilla de asistencia" (spec docs/superpowers/specs/2026-12-03-planilla-asistencia-design.md):
 * one row per day, 24 one-hour cells with the worked, overtime and night minutes. Overtime is placed
 * the way the engine pays it (`paidExtra`, from each record's `normalHours`); night is the worked time
 * inside the band, by the clock (`nightIntervals`). Totals count on the jornada's start
 * day. Pure: no I/O, no money.
 */
import { nightIntervals } from "../overtime/calculator";
import type { OvertimeSegment } from "../overtime/payroll";
import type { DayPlan, Resolution } from "../schedule/resolve";

/** Minutes [from, to) inside one hour (0..60). */
export type Range = [number, number];

export interface HourCell {
  worked: Range[];
  extra: Range[];
  night: Range[];
  /** The hour intersects the day's planned schedule. */
  planned: boolean;
  /** Jornada considered fulfilled: the timesheet has no record inside the planned hours that day. */
  presumed: Range[];
}

export interface GridRow {
  date: string;
  /** Spanish short weekday: dom lun mar mié jue vie sáb. */
  weekday: string;
  /** "08:00–17:00", "descanso" or "feriado". */
  schedule: string;
  free: boolean;
  hours: HourCell[];
  /** The row starts with a jornada begun the day before / ends with one going on the next day. */
  fromPrev: boolean;
  toNext: boolean;
  /** Minutes of the jornadas that started on this day. */
  totals: { worked: number; extra: number; night: number };
}

export interface AttendanceGrid {
  rows: GridRow[];
  totals: { worked: number; extra: number; night: number };
  /** No calculation (missing base salary or engine error): worked time only, no bars. */
  pending: boolean;
}

const WEEKDAYS_ES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MIN_MS = 60_000;
/** Break inside a planned workday ("9h = 8h of work + 1h break"): left out of a presumed jornada's hours. */
const PRESUMED_BREAK_H = 1;
const pad2 = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dayStart = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const nextDate = (date: string) => {
  const d = dayStart(date);
  return localDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
};
const atTime = (date: string, hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  const d = dayStart(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
};

export type Iv = [number, number];

const len = (ivs: Iv[]) => ivs.reduce((s, [a, b]) => s + b - a, 0) / MIN_MS;

function scheduleLabel(plan: DayPlan | undefined, date: string): { text: string; free: boolean } {
  if (plan && (plan.kind === "base" || plan.kind === "shift") && plan.start && plan.end) return { text: `${plan.start}–${plan.end}`, free: false };
  if (plan?.kind === "holiday") return { text: "feriado", free: true };
  if (!plan && dayStart(date).getDay() !== 0) return { text: "—", free: false };
  return { text: "descanso", free: true };
}

/** Planned interval of a working day (an end at or before the start ends the next day). */
function plannedInterval(plan: DayPlan): Iv | null {
  if (!(plan.kind === "base" || plan.kind === "shift") || !plan.start || !plan.end) return null;
  const from = atTime(plan.date, plan.start);
  let to = atTime(plan.date, plan.end);
  if (to <= from) to = atTime(nextDate(plan.date), plan.end);
  return [from, to];
}

/** Adds the parts of `ivs` that fall in [hourStart, hourStart + 1h) as minute ranges. */
function cut(ivs: Iv[], hourStart: number): Range[] {
  const end = hourStart + 60 * MIN_MS;
  const out: Range[] = [];
  for (const [a, b] of ivs) {
    const f = Math.max(a, hourStart);
    const t = Math.min(b, end);
    if (t > f) out.push([Math.round((f - hourStart) / MIN_MS), Math.round((t - hourStart) / MIN_MS)]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/**
 * Overtime parts of one record, as the engine pays them (`calculateRecord`): the record is cut at
 * midnight; a Sunday or holiday piece is all overtime; any other piece first uses what is left of the
 * record's `normalHours` (front first) and the rest is overtime. Every piece uses up the allowance.
 */
function paidExtra(rec: Iv, normalHours: number, holidays: Set<string>): Iv[] {
  let allowance = normalHours * 60 * MIN_MS;
  const out: Iv[] = [];
  let from = rec[0];
  while (from < rec[1]) {
    const day = localDate(new Date(from));
    const to = Math.min(dayStart(nextDate(day)).getTime(), rec[1]);
    const premium = new Date(from).getDay() === 0 || holidays.has(day);
    const covered = premium ? 0 : Math.min(allowance, to - from);
    if (from + covered < to) out.push([from + covered, to]);
    allowance = Math.max(0, allowance - (to - from));
    from = to;
  }
  return out;
}

export interface AttendanceInput {
  period: string;
  res: Resolution;
  /** The engine's segments of this resolution; null when there is no calculation. */
  segments: OvertimeSegment[] | null;
  night: { start: number; end: number };
  holidayDates: string[];
}

/** Epoch-ms intervals of one day: a jornada's under the day it started (not cut at midnight); the presumed jornada under its plan day. */
export interface DayIntervals {
  worked: Iv[];
  presumed: Iv[];
  extra: Iv[];
  night: Iv[];
}

const emptyDay = (): DayIntervals => ({ worked: [], presumed: [], extra: [], night: [] });

/**
 * The worked, presumed, overtime and night intervals of a resolution, by day (the grid's model before
 * it is cut into 24 one-hour cells; also used by the registrar-hora-extra month chart).
 */
export function attendanceIntervals(input: AttendanceInput): {
  byDate: Map<string, DayIntervals>;
  totals: Map<string, { worked: number; extra: number; night: number }>;
  continuations: [string, string][];
  planned: Iv[];
  pending: boolean;
} {
  const { period, res, night } = input;
  const pending = input.segments === null;
  const holidays = new Set(input.holidayDates);
  const byDate = new Map<string, DayIntervals>();
  const dayOf = (date: string) => {
    let d = byDate.get(date);
    if (!d) byDate.set(date, (d = emptyDay()));
    return d;
  };
  const totals = new Map<string, { worked: number; extra: number; night: number }>();
  /** Dates each jornada touches, to draw the continuity arrows. */
  const continuations: [string, string][] = [];
  const normalHours = res.entries.map((e) => e.normalHours ?? 0);
  let index = 0;
  for (const g of res.groups) {
    const t = totals.get(g.anchorDate) ?? { worked: 0, extra: 0, night: 0 };
    const day = dayOf(g.anchorDate);
    const dates = new Set<string>();
    for (const r of g.records) {
      const rec: Iv = [r.start.getTime(), r.end.getTime()];
      const normal = normalHours[index++];
      day.worked.push(rec);
      t.worked += len([rec]);
      for (let d = localDate(r.start); dayStart(d).getTime() < rec[1]; d = nextDate(d)) dates.add(d);
      if (pending) continue;
      const ex = paidExtra(rec, normal, holidays);
      day.extra.push(...ex);
      t.extra += len(ex);
      const ni = nightIntervals(r.start, r.end, night.start, night.end).map(([a, b]): Iv => [a.getTime(), b.getTime()]);
      day.night.push(...ni);
      t.night += len(ni);
    }
    totals.set(g.anchorDate, t);
    const sorted = [...dates].sort();
    for (let i = 1; i < sorted.length; i++) if (sorted[i] === nextDate(sorted[i - 1])) continuations.push([sorted[i - 1], sorted[i]]);
  }

  const planned = res.days.map(plannedInterval).filter((x): x is Iv => x !== null);
  // Same rule as the calculation: records outside the scheduled expediente (the resolution's
  // "outside_shift": before the shift, or from start + expediente on, all overtime) leave the jornada
  // considered fulfilled, from the shift start for the expediente's length (an event 07–19 with 9h:
  // 07–16); it counts those hours minus the 1h break. Any other record touching the plan: registered day.
  const inside: Iv[] = res.groups.filter((g) => g.reason !== "outside_shift").flatMap((g) => g.records.map((r): Iv => [r.start.getTime(), r.end.getTime()]));
  for (const plan of res.days) {
    const shift = plannedInterval(plan);
    // Only the period's own days: a day outside the month belongs to the other month's salary.
    if (!shift || !plan.date.startsWith(`${period}-`)) continue;
    const iv: Iv = [shift[0], Math.min(shift[1], shift[0] + (plan.hours ?? 0) * 60 * MIN_MS)];
    if (iv[1] <= iv[0] || inside.some(([a, b]) => a < shift[1] && b > shift[0])) continue;
    dayOf(plan.date).presumed.push(iv);
    const t = totals.get(plan.date) ?? { worked: 0, extra: 0, night: 0 };
    t.worked += Math.max(0, (plan.hours ?? 0) - PRESUMED_BREAK_H) * 60;
    totals.set(plan.date, t);
  }
  return { byDate, totals, continuations, planned, pending };
}

export function buildAttendanceGrid(input: AttendanceInput): AttendanceGrid {
  const { period, res } = input;
  const plans = new Map(res.days.map((d) => [d.date, d]));
  const { byDate, totals, continuations, planned, pending } = attendanceIntervals(input);
  const all = [...byDate.values()];
  const worked = all.flatMap((d) => d.worked);
  const extra = all.flatMap((d) => d.extra);
  const nightIv = all.flatMap((d) => d.night);
  const presumed = all.flatMap((d) => d.presumed);

  // Rows: the calendar month plus any other date a record touches, in date order.
  const dateSet = new Set<string>();
  for (let d = `${period}-01`; d.startsWith(period); d = nextDate(d)) dateSet.add(d);
  for (const [a, b] of worked) for (let d = localDate(new Date(a)); dayStart(d).getTime() < b; d = nextDate(d)) dateSet.add(d);

  const rows = [...dateSet].sort().map((date): GridRow => {
    const d0 = dayStart(date);
    const hours: HourCell[] = [];
    for (let h = 0; h < 24; h++) {
      const hs = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), h).getTime();
      hours.push({ worked: cut(worked, hs), extra: cut(extra, hs), night: cut(nightIv, hs), planned: cut(planned, hs).length > 0, presumed: cut(presumed, hs) });
    }
    const label = scheduleLabel(plans.get(date), date);
    return {
      date,
      weekday: WEEKDAYS_ES[d0.getDay()],
      schedule: label.text,
      free: label.free,
      hours,
      fromPrev: continuations.some(([, b]) => b === date),
      toNext: continuations.some(([a]) => a === date),
      totals: totals.get(date) ?? { worked: 0, extra: 0, night: 0 },
    };
  });
  const sum = rows.reduce((s, r) => ({ worked: s.worked + r.totals.worked, extra: s.extra + r.totals.extra, night: s.night + r.totals.night }), { worked: 0, extra: 0, night: 0 });
  return { rows, totals: sum, pending };
}
