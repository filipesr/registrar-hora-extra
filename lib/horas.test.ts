import { describe, expect, it } from "vitest";
import type { OvertimeEntry } from "@/types/overtime";
import { chartRangeOf, computeMonth, dayOvertimeWith, DEFAULT_SCHEDULE, windowOf, type MonthSettings } from "./horas";

// Invented data only. November 2026: Mon 02, Tue 03, Wed 04, Thu 19, Fri 27, Sat 21/28, Sun 29.
const P = "2026-11";
const none: MonthSettings = { holidays: [], shifts: [] };
let n = 0;
const e = (date: string, startTime: string, endTime: string): OvertimeEntry => ({ id: `r${++n}`, date, startTime, endTime, hours: 0, description: "" });
const run = (entries: OvertimeEntry[], month: MonthSettings = none) => computeMonth(entries, DEFAULT_SCHEDULE, month, P);
const day = (r: ReturnType<typeof run>, date: string) => r.days.get(date) ?? { extra: 0, night: 0 };
const col = (r: ReturnType<typeof run>, date: string) => r.chart.columns.find((c) => c.date === date)!;

describe("computeMonth (mesma regra da folha)", () => {
  it("normal day: no overtime", () => {
    const r = run([e("2026-11-03", "08:00", "12:00"), e("2026-11-03", "13:00", "17:00")]);
    expect(r.totals).toEqual({ registered: 8, extra: 0, night: 0 });
  });
  it("early arrival: the paid window starts at the entry (1:30 h extra)", () => {
    expect(run([e("2026-11-03", "07:45", "12:00"), e("2026-11-03", "13:00", "18:15")]).totals.extra).toBe(1.5);
  });
  it("overtime only after the schedule: all of it, and the schedule is presumed", () => {
    const r = run([e("2026-11-04", "17:00", "20:00")]);
    expect(day(r, "2026-11-04")).toEqual({ extra: 3, night: 0 });
    expect(col(r, "2026-11-04").worked).toEqual([[480, 1020], [1020, 1200]]);
  });
  it("shift 07–19 with entry 16–19: 3 h extra, presumed 07–16", () => {
    const r = run([e("2026-11-19", "16:00", "19:00")], { holidays: [], shifts: [{ date: "2026-11-19", start: "07:00", end: "19:00" }] });
    expect(day(r, "2026-11-19").extra).toBe(3);
    expect(col(r, "2026-11-19").worked[0]).toEqual([420, 960]);
    expect(r.chart.startHour).toBe(7);
  });
  it("Saturday shift 07–19 with entry 14–19: 5 h extra", () => {
    const r = run([e("2026-11-21", "14:00", "19:00")], { holidays: [], shifts: [{ date: "2026-11-21", start: "07:00", end: "19:00" }] });
    expect(day(r, "2026-11-21").extra).toBe(5);
  });
  it("Sunday and a marked holiday: all overtime", () => {
    const r = run([e("2026-11-29", "10:00", "14:00"), e("2026-11-11", "08:00", "17:00")], { holidays: ["2026-11-11"], shifts: [] });
    expect(day(r, "2026-11-29").extra).toBe(4);
    expect(day(r, "2026-11-11").extra).toBe(9);
    expect(col(r, "2026-11-11").free).toBe(true);
  });
  it("Black Friday 13:00–02:00 stays in its own column up to 26 h", () => {
    const r = run([e("2026-11-27", "08:00", "12:00"), e("2026-11-27", "13:00", "02:00")]);
    expect(day(r, "2026-11-27")).toEqual({ extra: 9, night: 6 });
    expect(col(r, "2026-11-27").worked.at(-1)).toEqual([780, 1560]);
    expect(col(r, "2026-11-28").extra).toEqual([]);
    expect(r.chart.endHour).toBe(26);
  });
  it("night by the clock: 13:30–21:00 has 1 h of night", () => {
    expect(day(run([e("2026-11-03", "13:30", "21:00")]), "2026-11-03").night).toBe(1);
  });
  it("no entries: zeros, every day of the month, axis on the schedule", () => {
    const r = run([]);
    expect(r.totals).toEqual({ registered: 0, extra: 0, night: 0 });
    expect(r.chart.columns).toHaveLength(30);
    expect(r.chart.startHour).toBe(8);
    expect(r.chart.endHour).toBe(17);
    expect(col(r, "2026-11-02").worked).toEqual([[480, 1020]]);
    expect(col(r, "2026-11-01").free).toBe(true);
  });

  it("dayOvertimeWith: the day's computed overtime with the new entry (form warning)", () => {
    const morning = e("2026-11-03", "08:00", "12:00");
    expect(dayOvertimeWith([morning], e("2026-11-03", "13:00", "21:00"), DEFAULT_SCHEDULE, none)).toBe(4);
    expect(dayOvertimeWith([], e("2026-11-04", "17:00", "22:00"), DEFAULT_SCHEDULE, none)).toBe(5);
  });

  it("no Saturdays + a Saturday shift: the company Saturday hours apply (as payroll)", () => {
    const noSat = { ...DEFAULT_SCHEDULE, saturday: null };
    const r = computeMonth([e("2026-11-21", "07:00", "19:00")], noSat, { holidays: [], shifts: [{ date: "2026-11-21", start: "07:00", end: "19:00" }] }, P);
    expect(day(r, "2026-11-21").extra).toBe(5);
  });
  it("a malformed stored entry is ignored instead of breaking the month", () => {
    const bad = { id: "x", date: "2026-11-3", startTime: "8h", endTime: "", hours: 0, description: "" } as OvertimeEntry;
    const r = run([bad, e("2026-11-04", "17:00", "20:00")]);
    expect(day(r, "2026-11-04").extra).toBe(3);
  });

  it("HE and AN per entry add up to the totals (the table columns)", () => {
    const a = e("2026-11-03", "08:00", "20:00");
    const b = e("2026-11-04", "18:00", "23:00");
    const c = e("2026-11-05", "13:00", "22:00");
    const r = run([a, b, c]);
    expect(r.byEntry.get(a.id)).toEqual({ extra: 3, night: 0 });
    expect(r.byEntry.get(b.id)).toEqual({ extra: 5, night: 3 });
    expect(r.byEntry.get(c.id)).toEqual({ extra: 0, night: 2 });
    expect(r.totals.extra).toBe(8);
    expect(r.totals.night).toBe(5);
  });

  describe("pauses between entries", () => {
    it("up to 2 h: pause in the same jornada (08–12 + 13–20 = 3 h extra), no question", () => {
      const r = run([e("2026-11-03", "08:00", "12:00"), e("2026-11-03", "13:00", "20:00")]);
      expect(r.totals.extra).toBe(3);
      expect(r.gaps).toEqual([]);
    });
    it("between 2 h and 8 h: a question, pause by default, new jornada when chosen", () => {
      const first = e("2026-11-03", "08:00", "12:00");
      const second = e("2026-11-03", "16:00", "22:00");
      const r = run([first, second]);
      expect(r.gaps).toEqual([{ key: expect.any(String), entryId: second.id, hours: 4, decision: "pause" }]);
      // Pause: one jornada from 08:00 with 9 h -> 08–17 normal (4 h worked + gap), extra from 17:00 = 5 h.
      expect(r.totals.extra).toBe(5);
      const asNew = computeMonth([first, second], DEFAULT_SCHEDULE, none, P, { [r.gaps[0].key]: "new_shift" });
      expect(asNew.gaps[0].decision).toBe("new_shift");
      // New jornada: 16:00 starts inside the schedule (late start): window 16–01, no extra; night 2 h either way.
      expect(asNew.totals.extra).toBe(0);
      expect(asNew.totals.night).toBe(2);
    });
  });

  describe("window: 15th of the previous month to the end of the reference month", () => {
    it("reference = the current month (entries of earlier months do not move it back)", () => {
      expect(windowOf([e("2026-10-20", "17:00", "18:00"), e("2026-11-03", "17:00", "18:00")], new Date(2026, 11, 7))).toEqual({ from: "2026-11-15", to: "2026-12-31", period: "2026-12" });
      expect(windowOf([], new Date(2026, 0, 5))).toEqual({ from: "2025-12-15", to: "2026-01-31", period: "2026-01" });
    });
    it("an entry dated in a later month moves the reference forward", () => {
      expect(windowOf([e("2027-01-02", "17:00", "18:00")], new Date(2026, 11, 7))).toEqual({ from: "2026-12-15", to: "2027-01-31", period: "2027-01" });
    });
    it("the chart covers the window, with the presumed schedule on both months' days", () => {
      const r = computeMonth([e("2026-10-20", "17:00", "20:00")], DEFAULT_SCHEDULE, none, "2026-11", {}, { from: "2026-10-15", to: "2026-11-30" });
      expect(r.chart.columns[0].date).toBe("2026-10-15");
      expect(r.chart.columns.at(-1)!.date).toBe("2026-11-30");
      expect(r.chart.columns).toHaveLength(17 + 30);
      expect(col(r, "2026-10-20").worked).toEqual([[480, 1020], [1020, 1200]]);
      expect(col(r, "2026-10-21").worked).toEqual([[480, 1020]]);
      expect(r.totals.extra).toBe(3);
    });
  });

  it("chartRangeOf: the previous month's days only when it has entries in the window", () => {
    const win = { from: "2026-11-15", to: "2026-12-31", period: "2026-12" };
    expect(chartRangeOf([e("2026-12-02", "17:00", "18:00")], win)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(chartRangeOf([e("2026-11-10", "17:00", "18:00")], win)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(chartRangeOf([e("2026-11-20", "17:00", "18:00")], win)).toEqual({ from: "2026-11-15", to: "2026-12-31" });
    expect(chartRangeOf([], win)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
});
