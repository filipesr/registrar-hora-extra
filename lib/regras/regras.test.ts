import { describe, expect, it } from "vitest";
import { explainOvertimeFiles } from "./overtime/payroll";

// Invented data only.
describe("regras copiadas da folha", () => {
  it("08:00–20:00 num dia útil com 9 h de expediente: 3 h extras", () => {
    const ex = explainOvertimeFiles(
      [{ fileName: "f", entries: [{ id: "r1", date: "2026-11-03", startTime: "08:00", endTime: "20:00", hours: 12, description: "", normalHours: 9 }] }],
      { regime: "Paraguay", salary: 1, currency: "PYG", holidays: [], mode: "overtime_only" },
    );
    expect(ex.totals.hours).toBe(3);
  });
});
