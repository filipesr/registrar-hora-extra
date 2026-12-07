// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/**
 * Schedule resolution: turns effective timesheet records + schedule + holidays into
 * OvertimeEntry[] with `normalHours`, ready for `explainOvertimeFiles`.
 * Rules: spec "Resolução da jornada" (rules 1-7). All dates are local wall-clock time,
 * built the same way as `entryRange` in lib/overtime/payroll.ts.
 */
import type { BaseSchedule, ConferenceAdjustment, Holiday, OvertimeEntry, OvertimeFile, ScheduleEntry } from "../domain/types";
import { entryRange } from "../overtime/payroll";
import {
  DEFAULT_SATURDAY_HOURS,
  DEFAULT_WEEKDAY_HOURS,
  OUTSIDE_SHIFT_TOLERANCE_MIN,
  PAUSE_MAX_H,
  REST_MIN_H,
  SHIFT_START_MATCH_MIN,
} from "./constants";

export interface EffectiveRecord {
  /** Internal identity: `${fileName}#${sourceId}` for file records, the edit's recordId for added ones. Used by RecordEdit.recordId, gap keys and doubts. */
  id: string;
  /** Id of the source OvertimeEntry (added records: the edit's recordId); emitted as OvertimeEntry.id. */
  sourceId: string;
  fileName: string | null;
  start: Date;
  end: Date;
  original?: { start: Date; end: Date };
  added?: boolean;
  /** Description of the source entry (absent for added records). */
  description?: string;
}

/** What the schedule says for one day. `start`/`end` are set when a shift applies (also on sunday/holiday, as reference only). */
export interface DayPlan {
  date: string;
  kind: "base" | "shift" | "off" | "sunday" | "holiday";
  start?: string;
  end?: string;
  eventId?: string;
  /** Expediente length of a working day (base/shift); absent for off/sunday/holiday. */
  hours?: number;
}

export type DoubtKind = "gap" | "outside_shift" | "late_or_early_start" | "two_shifts_same_day" | "work_on_day_off" | "overlap";

export interface Doubt {
  kind: DoubtKind;
  date: string;
  key: string;
  message: string;
  gapKey?: string;
  /** `part_of_day`: an `outside_shift` doubt answered "faz parte da jornada do dia" (set by resolveEmployee). */
  resolved?: "pause" | "new_shift" | "acknowledged" | "part_of_day";
}

export interface ShiftGroup {
  records: EffectiveRecord[];
  anchorDate: string;
  expedienteHours: number;
  reason: "weekday" | "saturday" | "off" | "sunday" | "holiday" | "outside_shift";
  /** Outside-shift group answered "faz parte da jornada do dia": `expedienteHours` is the rest of the day's jornada (rule 4). */
  partOfDay?: boolean;
}

export interface Resolution {
  entries: OvertimeEntry[];
  groups: ShiftGroup[];
  doubts: Doubt[];
  days: DayPlan[];
  freeSaturdays: string[];
}

const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

const pad2 = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const localTime = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Local Date of 'YYYY-MM-DD' at 'HH:MM'. */
function at(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm);
}

/** Local ISO 'YYYY-MM-DDTHH:MM' -> Date. */
function parseIso(iso: string): Date {
  const [date, time] = iso.split("T");
  if (!date || !time) throw new Error(`Invalid local date-time "${iso}"`);
  const result = at(date, time);
  if (!Number.isFinite(result.getTime())) throw new Error(`Invalid local date-time "${iso}"`);
  return result;
}

/** Shift interval of a plan on its date; end <= start ends the next day. */
export function shiftInterval(plan: DayPlan): { start: Date; end: Date } | null {
  if (!plan.start || !plan.end) return null;
  const start = at(plan.date, plan.start);
  let end = at(plan.date, plan.end);
  if (end.getTime() <= start.getTime()) end = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, end.getHours(), end.getMinutes());
  return { start, end };
}

/** One plan per day of `period` ('YYYY-MM') for one employee. */
export function dayPlans(period: string, base: BaseSchedule, entries: ScheduleEntry[], holidays: Holiday[], employeeId: string, personal?: BaseSchedule | null): DayPlan[] {
  const [y, m] = period.split("-").map(Number);
  return dayPlansRange(`${period}-01`, `${period}-${pad2(new Date(y, m, 0).getDate())}`, base, entries, holidays, employeeId, personal);
}

/**
 * One plan per day from `from` to `to` ('YYYY-MM-DD', inclusive) for one employee: a period's
 * timesheet files span a cut-off window that crosses the month boundaries, so the resolution needs
 * the plans of every date its records touch. `entries` must hold the schedule entries of every month in the range.
 */
export function dayPlansRange(from: string, to: string, base: BaseSchedule, entries: ScheduleEntry[], holidays: Holiday[], employeeId: string, personal?: BaseSchedule | null): DayPlan[] {
  const global = base;
  if (personal) base = personal;
  const holidaySet = new Set(holidays.map((h) => h.date));
  const own = new Map(entries.filter((e) => e.employeeId === employeeId).map((e) => [e.date, e]));
  const plans: DayPlan[] = [];
  const last = parseDate(to).getTime();
  for (let day = parseDate(from); day.getTime() <= last; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    const date = localDate(day);
    const weekday = day.getDay();
    const entry = own.get(date);
    const work = weekday === 6 ? base.saturday : base.weekday;
    const event = entry?.eventId ? { eventId: entry.eventId } : {};
    if (entry?.kind === "off") {
      plans.push({ date, kind: "off", ...event });
      continue;
    }
    if (!entry && weekday === 6 && !holidaySet.has(date) && work.hours === 0 && !work.start && !work.end) {
      plans.push({ date, kind: "off" });
      continue;
    }
    const times = entry?.kind === "shift" && entry.start && entry.end ? { start: entry.start, end: entry.end } : null;
    if (holidaySet.has(date) || weekday === 0) {
      // Sunday and holidays are always 0h; a scheduled shift is kept only as reference.
      plans.push({ date, kind: holidaySet.has(date) ? "holiday" : "sunday", ...(times ?? {}), ...event });
      continue;
    }
    if (times) plans.push({ date, kind: "shift", ...times, ...event, hours: work.hours || (weekday === 6 ? global.saturday.hours : global.weekday.hours) });
    else plans.push({ date, kind: "base", start: work.start, end: work.end, hours: work.hours });
  }
  return plans;
}

/**
 * Dates the plans of a period must cover: the calendar month plus every date from the earliest
 * record start to the latest record end (records outside the month come from the period's files).
 */
export function planRange(period: string, records: Pick<EffectiveRecord, "start" | "end">[]): { from: string; to: string } {
  const [y, m] = period.split("-").map(Number);
  let from = `${period}-01`;
  let to = `${period}-${pad2(new Date(y, m, 0).getDate())}`;
  for (const r of records) {
    const s = localDate(r.start);
    const e = localDate(r.end);
    if (s < from) from = s;
    if (e > to) to = e;
  }
  return { from, to };
}

/** Internal record identity of a file record. */
export const recordKey = (fileName: string, sourceId: string) => `${fileName}#${sourceId}`;

/** Records of the files with the conference edits applied (rule 1). Duplicates (same file and id) are kept once. */
export function effectiveRecords(files: OvertimeFile[], adj: ConferenceAdjustment | undefined): EffectiveRecord[] {
  const edits = adj?.edits ?? [];
  const removed = new Set(edits.filter((e) => e.kind === "remove").map((e) => e.recordId));
  const changes = new Map<string, { start: string; end: string; original: { start: string; end: string } }>();
  for (const e of edits) if (e.kind === "change") changes.set(e.recordId, e);
  const seen = new Set<string>();
  const out: EffectiveRecord[] = [];
  for (const file of files) {
    for (const entry of file.entries) {
      const id = recordKey(file.fileName, entry.id);
      if (seen.has(id)) continue;
      seen.add(id);
      if (removed.has(id)) continue;
      const change = changes.get(id);
      if (change) {
        out.push({
          id,
          sourceId: entry.id,
          fileName: file.fileName,
          start: parseIso(change.start),
          end: parseIso(change.end),
          original: { start: parseIso(change.original.start), end: parseIso(change.original.end) },
          description: entry.description,
        });
      } else {
        const { start, end } = entryRange(entry);
        out.push({ id, sourceId: entry.id, fileName: file.fileName, start, end, description: entry.description });
      }
    }
  }
  for (const e of edits) {
    if (e.kind === "add") out.push({ id: e.recordId, sourceId: e.recordId, fileName: null, start: parseIso(e.start), end: parseIso(e.end), added: true });
  }
  return out;
}

type DayClass = { reason: "weekday" | "saturday" | "off" | "sunday" | "holiday"; hours: number; shift: { start: Date; end: Date } | null };

/** Classification of an anchor date (resolution 2). Dates without a plan fall back to the weekday. */
function classify(date: string, plans: Map<string, DayPlan>): DayClass {
  const plan = plans.get(date);
  const weekday = parseDate(date).getDay();
  if (!plan) {
    if (weekday === 0) return { reason: "sunday", hours: 0, shift: null };
    return weekday === 6
      ? { reason: "saturday", hours: DEFAULT_SATURDAY_HOURS, shift: null }
      : { reason: "weekday", hours: DEFAULT_WEEKDAY_HOURS, shift: null };
  }
  if (plan.kind === "off" || plan.kind === "sunday" || plan.kind === "holiday") return { reason: plan.kind, hours: 0, shift: null };
  const reason = weekday === 6 ? "saturday" : "weekday";
  return { reason, hours: plan.hours ?? (reason === "saturday" ? DEFAULT_SATURDAY_HOURS : DEFAULT_WEEKDAY_HOURS), shift: shiftInterval(plan) };
}

/** End (ms) of the expediente counted from the shift start, capped at the shift end. */
export const expedienteEnd = (shift: { start: Date; end: Date }, hours: number): number => Math.min(shift.end.getTime(), shift.start.getTime() + hours * HOUR_MS);

/** Whether `t` is within SHIFT_START_MATCH_MIN of a scheduled shift start on t's date. */
function matchesShiftStart(t: Date, plans: Map<string, DayPlan>): boolean {
  const plan = plans.get(localDate(t));
  if (!plan || plan.kind === "off" || !plan.start) return false;
  return Math.abs(t.getTime() - at(plan.date, plan.start).getTime()) <= SHIFT_START_MATCH_MIN * MIN_MS;
}

const fmtHours = (h: number) => String(Math.round(h * 100) / 100).replace(".", ",");
const overlapMs = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) =>
  Math.max(0, Math.min(aEnd.getTime(), bEnd.getTime()) - Math.max(aStart.getTime(), bStart.getTime()));

/** Parts (epoch ms) of a record inside the expediente window, minus the parts on a Sunday or holiday (calendar date of each instant). */
export function expedienteIntervals(
  rs: Date,
  re: Date,
  ws: Date,
  we: Date,
  plans: Map<string, DayPlan>,
  holidayDates: Set<string>,
): Array<[number, number]> {
  const from = Math.max(rs.getTime(), ws.getTime());
  const to = Math.min(re.getTime(), we.getTime());
  const out: Array<[number, number]> = [];
  if (to <= from) return out;
  let cursor = new Date(from);
  while (cursor.getTime() < to) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    const segEnd = Math.min(next.getTime(), to);
    const date = localDate(cursor);
    const kind = plans.get(date)?.kind;
    const free = kind === "sunday" || kind === "holiday" || (!kind && (cursor.getDay() === 0 || holidayDates.has(date)));
    if (!free) {
      const last = out[out.length - 1];
      if (last && last[1] === cursor.getTime()) last[1] = segEnd;
      else out.push([cursor.getTime(), segEnd]);
    }
    cursor = next;
  }
  return out;
}

function expedienteMs(rs: Date, re: Date, ws: Date, we: Date, plans: Map<string, DayPlan>, holidayDates: Set<string>): number {
  return expedienteIntervals(rs, re, ws, we, plans, holidayDates).reduce((t, [a, b]) => t + b - a, 0);
}

/** The paid window of a jornada: from its first record's start, `expedienteHours` long. */
export function groupWindow(g: Pick<ShiftGroup, "records" | "expedienteHours">): { start: Date; end: Date } {
  const start = g.records[0].start;
  return { start, end: new Date(start.getTime() + g.expedienteHours * HOUR_MS) };
}

/** Resolves one employee's records into entries with normalHours, groups and doubts (rules 2-6). */
export function resolveEmployee(input: {
  period: string;
  records: EffectiveRecord[];
  days: DayPlan[];
  gapDecisions: Record<string, "pause" | "new_shift">;
  /** Keys of `outside_shift` doubts answered "faz parte da jornada do dia" (rule 4). */
  partOfDay?: string[];
  /** All holiday dates (any month), for window parts on dates without a day plan. */
  holidayDates?: string[];
}): Resolution {
  const { days, gapDecisions } = input;
  const holidayDates = new Set(input.holidayDates ?? []);
  const partOfDay = new Set(input.partOfDay ?? []);
  const plans = new Map(days.map((d) => [d.date, d]));
  const records = [...input.records].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());

  // Rule 2: grouping by gaps. Doubts are attached to the group of the later record.
  const rawGroups: EffectiveRecord[][] = [];
  const groupDoubts = new Map<EffectiveRecord[], Doubt[]>();
  let current: EffectiveRecord[] | null = null;
  let groupEnd = 0;
  for (const rec of records) {
    if (!current) {
      current = [rec];
      rawGroups.push(current);
      groupDoubts.set(current, []);
      groupEnd = rec.end.getTime();
      continue;
    }
    const prev = current[current.length - 1];
    const gapMs = rec.start.getTime() - groupEnd;
    const pending: Doubt[] = [];
    if (rec.start.getTime() < groupEnd) {
      pending.push({
        kind: "overlap",
        date: localDate(rec.start),
        key: `overlap:${prev.id}>${rec.id}`,
        message: `Registros sobrepostos (${localTime(prev.start)}–${localTime(prev.end)} e ${localTime(rec.start)}–${localTime(rec.end)}): conferir se a mesma hora não foi paga duas vezes.`,
      });
    }
    let newGroup: boolean;
    if (gapMs <= PAUSE_MAX_H * HOUR_MS) newGroup = false;
    else if (gapMs >= REST_MIN_H * HOUR_MS) newGroup = true;
    else {
      const gapKey = `${prev.id}>${rec.id}`;
      const decision = gapDecisions[gapKey];
      const byRule = matchesShiftStart(rec.start, plans);
      newGroup = decision ? decision === "new_shift" : byRule;
      pending.push({
        kind: "gap",
        date: localDate(rec.start),
        key: `gap:${gapKey}`,
        gapKey,
        message: `Intervalo de ${fmtHours(gapMs / HOUR_MS)}h entre ${localTime(prev.end)} e ${localTime(rec.start)}: ${
          byRule ? "a volta coincide com o início de um turno, tratado como novo expediente" : "tratado como pausa no mesmo expediente"
        }.`,
        ...(decision ? { resolved: decision } : {}),
      });
    }
    if (newGroup) {
      current = [rec];
      rawGroups.push(current);
      groupDoubts.set(current, []);
      groupEnd = rec.end.getTime();
    } else {
      current.push(rec);
      groupEnd = Math.max(groupEnd, rec.end.getTime());
    }
    groupDoubts.get(current)!.push(...pending);
  }

  // Rules 3-4: expediente of each group.
  const tolMs = OUTSIDE_SHIFT_TOLERANCE_MIN * MIN_MS;
  const groups: (ShiftGroup & { doubts: Doubt[] })[] = rawGroups.map((recs) => {
    const start = recs[0].start;
    const end = new Date(Math.max(...recs.map((r) => r.end.getTime())));
    const anchorDate = localDate(start);
    const cls = classify(anchorDate, plans);
    const doubts = groupDoubts.get(recs)!;
    let reason: ShiftGroup["reason"] = cls.reason;
    let expedienteHours = cls.hours;
    let splitDay = false;
    if (cls.reason === "off") {
      doubts.push({ kind: "work_on_day_off", date: anchorDate, key: `day_off:${anchorDate}:${recs[0].id}`, message: "Registro em dia de folga na escala: tudo é HE." });
    }
    if (cls.shift && expedienteHours > 0) {
      const shift = cls.shift;
      // A shift longer than the expediente (event 07-19 with 9h) is worked up to start + expediente: a group starting after that is all HE.
      const workedEnd = expedienteEnd(shift, expedienteHours);
      const outsideShift = (gs: Date, ge: Date) => ge.getTime() <= shift.start.getTime() + tolMs || gs.getTime() >= workedEnd - tolMs;
      const outside = outsideShift(start, end);
      // Another group covers the shift only if it is not itself outside it (same tolerance).
      const covered =
        outside &&
        rawGroups.some(
          (other) =>
            other !== recs &&
            !outsideShift(other[0].start, new Date(Math.max(...other.map((r) => r.end.getTime())))) &&
            other.some((r) => overlapMs(r.start, r.end, shift.start, shift.end) > 0),
        );
      if (outside && !covered) {
        reason = "outside_shift";
        const key = `outside_shift:${anchorDate}:${recs[0].id}`;
        splitDay = partOfDay.has(key);
        // Split jornada: the scheduled shift counts as worked up to the worked end, the group gets the
        // rest of the day's net jornada (weekday without the 1h lunch, replaced by the gap; saturday as is).
        const scheduledH = (workedEnd - shift.start.getTime()) / HOUR_MS;
        const netH = cls.reason === "weekday" ? cls.hours - 1 : cls.hours;
        expedienteHours = splitDay ? Math.max(0, netH - scheduledH) : 0;
        const detail =
          start.getTime() >= workedEnd - tolMs
            ? `registro começa às ${localTime(start)}: antes disso vale a escala`
            : `registro termina às ${localTime(end)}: depois disso vale a escala`;
        doubts.push({
          kind: "outside_shift",
          date: anchorDate,
          key,
          message: `Registro fora do turno escalado: ${detail}.`,
          ...(splitDay ? { resolved: "part_of_day" as const } : {}),
        });
      } else if (Math.abs(start.getTime() - shift.start.getTime()) > SHIFT_START_MATCH_MIN * MIN_MS) {
        doubts.push({
          kind: "late_or_early_start",
          date: anchorDate,
          key: `start:${anchorDate}:${recs[0].id}`,
          message: `Entrada às ${localTime(start)} difere mais de ${SHIFT_START_MATCH_MIN} min do início do turno escalado (${localTime(shift.start)}).`,
        });
      }
    }
    return { records: recs, anchorDate, expedienteHours, reason, ...(splitDay ? { partOfDay: true } : {}), doubts };
  });

  // Rule 6: two expedientes starting the same day.
  const perDay = new Map<string, number>();
  for (const g of groups) perDay.set(g.anchorDate, (perDay.get(g.anchorDate) ?? 0) + 1);
  for (const g of groups) {
    if ((perDay.get(g.anchorDate) ?? 0) > 1 && g === groups.find((x) => x.anchorDate === g.anchorDate)) {
      g.doubts.push({ kind: "two_shifts_same_day", date: g.anchorDate, key: `two_shifts:${g.anchorDate}`, message: "Dois expedientes começando no mesmo dia: cada um recebe o seu expediente completo." });
    }
  }

  // Every record of the period's files is resolved and paid, whatever its calendar date (V1: the files define the pay window).
  const entries: OvertimeEntry[] = [];
  for (const g of groups) {
    const { start: windowStart, end: windowEnd } = groupWindow(g);
    for (const r of g.records) {
      entries.push({
        id: r.sourceId,
        date: localDate(r.start),
        startTime: localTime(r.start),
        endTime: localTime(r.end),
        hours: Math.round(((r.end.getTime() - r.start.getTime()) / HOUR_MS) * 100) / 100,
        description: r.description ?? "",
        normalHours: expedienteMs(r.start, r.end, windowStart, windowEnd, plans, holidayDates) / HOUR_MS,
      });
    }
  }

  return {
    entries,
    groups: groups.map(({ doubts: _doubts, ...g }) => g),
    doubts: groups.flatMap((g) => g.doubts),
    days,
    freeSaturdays: days.filter((d) => d.kind === "off" && parseDate(d.date).getDay() === 6).map((d) => d.date),
  };
}
