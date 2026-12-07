import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEDULE } from "./horas";
import { browserStorage, loadGaps, loadMonth, loadMonths, loadSchedule, saveGaps, saveMonth, saveSchedule } from "./configuracoes";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };

describe("configurações no navegador", () => {
  it("defaults when empty, invalid or blocked", () => {
    const s = memory();
    expect(loadSchedule(s)).toEqual(DEFAULT_SCHEDULE);
    s.setItem("overtime_schedule", "{no json");
    expect(loadSchedule(s)).toEqual(DEFAULT_SCHEDULE);
    s.setItem("overtime_schedule", JSON.stringify({ weekday: { start: "25:00", end: "17:00" }, saturday: null }));
    expect(loadSchedule(s)).toEqual(DEFAULT_SCHEDULE);
    expect(loadSchedule(broken)).toEqual(DEFAULT_SCHEDULE);
    expect(loadMonth(broken, "2026-11")).toEqual({ holidays: [], shifts: [] });
    expect(() => saveSchedule(broken, DEFAULT_SCHEDULE)).not.toThrow();
  });

  it("round-trips the schedule and the month settings", () => {
    const s = memory();
    const schedule = { weekday: { start: "07:00", end: "16:00" }, saturday: null };
    saveSchedule(s, schedule);
    expect(loadSchedule(s)).toEqual(schedule);
    const month = { holidays: ["2026-11-11"], shifts: [{ date: "2026-11-19", start: "07:00", end: "19:00" }] };
    saveMonth(s, "2026-11", month);
    expect(loadMonth(s, "2026-11")).toEqual(month);
    expect(loadMonth(s, "2026-12")).toEqual({ holidays: [], shifts: [] });
  });

  it("drops invalid days and times from the month settings", () => {
    const s = memory();
    s.setItem("overtime_month_2026-11", JSON.stringify({ holidays: ["2026-11-11", "x", "2026-12-01"], shifts: [{ date: "2026-11-19", start: "7", end: "19:00" }, { date: "2026-11-20", start: "07:00", end: "19:00" }] }));
    expect(loadMonth(s, "2026-11")).toEqual({ holidays: ["2026-11-11"], shifts: [{ date: "2026-11-20", start: "07:00", end: "19:00" }] });
  });

  it("loadMonths merges the settings of every month the entries touch", () => {
    const s = memory();
    saveMonth(s, "2026-10", { holidays: ["2026-10-12"], shifts: [] });
    saveMonth(s, "2026-11", { holidays: [], shifts: [{ date: "2026-11-19", start: "07:00", end: "19:00" }] });
    expect(loadMonths(s, ["2026-10", "2026-11", "2026-12"])).toEqual({ holidays: ["2026-10-12"], shifts: [{ date: "2026-11-19", start: "07:00", end: "19:00" }] });
  });

  it("gap decisions: round trip, invalid values dropped, blocked storage tolerated", () => {
    const s = memory();
    expect(loadGaps(s)).toEqual({});
    saveGaps(s, { "a>b": "new_shift", "c>d": "pause" });
    expect(loadGaps(s)).toEqual({ "a>b": "new_shift", "c>d": "pause" });
    s.setItem("overtime_gaps", JSON.stringify({ "a>b": "x", "c>d": "pause" }));
    expect(loadGaps(s)).toEqual({ "c>d": "pause" });
    expect(loadGaps(broken)).toEqual({});
  });

  it("browserStorage works without a browser (server prerender): empty, never throws", () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
    try {
      const s = browserStorage();
      expect(s.getItem("overtime_schedule")).toBeNull();
      expect(loadMonths(s, ["2026-11"])).toEqual({ holidays: [], shifts: [] });
      expect(() => s.setItem("k", "v")).not.toThrow();
    } finally {
      if (saved) Object.defineProperty(globalThis, "localStorage", saved);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
