# Horas extras pela regra da folha — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The app computes overtime and night hours with payroll2's exact rules, using the schedule the employee enters. It also shows the result as a month chart in the planilla's visual style.

**Architecture:**
- payroll2 exposes per-jornada absolute intervals from its grid (`attendanceIntervals`).
- The app gets a copy of payroll2's pure rule modules in `lib/regras/`, done by a sync script.
- `lib/horas.ts` turns the entries plus the settings into per-day totals and chart data.
- The UI adds a settings modal, summary lines, a chart, and the form warning based on the computed overtime.

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind/shadcn (app); vitest (new dev dependency); pnpm.

**Spec:** `docs/superpowers/specs/2026-12-07-regras-da-folha-design.md`

## Global Constraints

- **Paraguay only:** night band 20–06; percentages 50/100/100, informative only. Rule copies are never edited by hand.
- **Defaults:** weekday 08:00–17:00 (9 h), Saturday 08:00–15:00 (7 h), or "sem sábado". Storage keys: `overtime_schedule` and `overtime_month_<YYYY-MM>`.
- **Chart:** days are columns and hours are rows. The axis runs from min(entry start time, earliest start in the month) to max(exit time, latest end), and may go past 24 h. Colors: gray fill `#cfcfcf` (top→bottom), orange bar on the left `#f28c28`, blue bar on the right `#2563eb`, each 40 % wide.
- **Form warning:** "> 4 h" now applies to the day's computed overtime, including the entry being added.
- **Unchanged:** the exported JSON format and `/admin`.
- **Text:** all new strings in pt and es.

## Review Focus

1. An entry past midnight (Black Friday 13:00–02:00) → it stays in its start day's column up to 26 h, and the next day's column is unaffected. Pinned in Tasks 1 and 3.
2. Overtime only after the schedule on an extended shift (07–19, record 16–19) → the shift counts as fulfilled 07–16, and overtime is 3 h. Pinned in Task 3.
3. A day marked as a holiday → all of it is overtime. Pinned in Task 3.
4. No entries → empty totals, the chart shows the presumed schedule, nothing crashes. Pinned in Task 3.
5. Storage missing or blocked → defaults are used. Pinned in Task 4.

---

### Task 1 (payroll2): `attendanceIntervals`

**Files:** `lib/attendance/grid.ts`, `lib/attendance/grid.test.ts`

**Interfaces:**
```ts
attendanceIntervals(input: Parameters<typeof buildAttendanceGrid>[0]): {
  byDate: Map<string, { worked: Iv[]; presumed: Iv[]; extra: Iv[]; night: Iv[] }>
}
```
- Worked, extra and night intervals are grouped under the jornada's start date (`anchorDate`). Presumed intervals are grouped under the plan's date.
- `buildAttendanceGrid` builds on it, with unchanged behaviour.

- [ ] **Step 1: Failing test.**
  - Black Friday 08–12 + 13–02: the 2026-11-27 entry has worked intervals ending at 11-28 02:00, and 11-28's worked list is empty.
  - The 11-02 presumed interval is 08–17.
- [ ] **Step 2: Implement,** then run the full suite. Expected: all pass.
- [ ] **Step 3: Commit.** Message: `refactor: intervalos da planilla por dia da jornada`.

### Task 2 (app): vitest, sync script, copied rules

**Files:**
- `package.json` (add `vitest`, plus scripts `test` and `sync-regras`)
- `vitest.config.ts` (`@` alias)
- `scripts/sync-regras.mjs`
- `lib/regras/**` (generated)
- `lib/regras/regras.test.ts`

**Interfaces:**
- `node scripts/sync-regras.mjs [payroll2Dir]` copies these files into `lib/regras/` under the same relative paths:
  - `lib/overtime/{calculator,config,payroll,types}.ts`
  - `lib/schedule/{resolve,constants}.ts`
  - `lib/attendance/grid.ts`
  - `lib/money/format.ts`
  - `lib/domain/types.ts`
- The script rewrites `@/lib/X` into a relative path and prepends this header: `// Copiado de payroll2@<sha> por scripts/sync-regras.mjs — não editar.`

- [ ] **Step 1: Failing test.** `explainOvertimeFiles` on a 08:00–20:00 weekday entry with `normalHours` 9 gives 3 h of overtime.
- [ ] **Step 2: Implement and run the sync.** `pnpm test` and `pnpm exec tsc --noEmit` must pass.
- [ ] **Step 3: Commit.** Message: `feat: regras de horas copiadas da folha (sync-regras)`.

### Task 3 (app): `lib/horas.ts`

**Interfaces:**
```ts
interface Schedule { weekday: { start: string; end: string }; saturday: { start: string; end: string } | null }
interface MonthSettings { holidays: string[]; shifts: { date: string; start: string; end: string }[] }
computeMonth(entries: OvertimeEntry[], schedule: Schedule, month: MonthSettings, period: string): {
  totals: { registered: number; extra: number; night: number };            // hours
  days: Map<string, { extra: number; night: number }>;                     // hours by jornada start date
  chart: { startHour: number; endHour: number;
           columns: { date: string; weekday: number; free: boolean;
                      worked: [number, number][]; extra: [number, number][]; night: [number, number][] }[] }
}
```
- Chart intervals are in minutes from the column day's 00:00 and may exceed 1440.
- `worked` includes presumed time.
- `period` is the month of the entries, or the current month when there are none.

- [ ] **Step 1: Failing tests** for these cases:
  - normal day;
  - early arrival;
  - overtime only, 17–20 (3 h);
  - shift 07–19 with entry 16–19 (3 h; presumed 07–16);
  - Saturday with shift 07–19, entry 14–19 (5 h);
  - Sunday (all overtime);
  - holiday (all overtime);
  - Black Friday (extra 9 h, night 6 h, worked up to 1560 min);
  - 13:30–21:00 → night 1 h;
  - no entries → zeros, with the chart axis spanning the schedule;
  - axis extension for a 07:00 shift or a 02:00 end.
- [ ] **Step 2: Implement.** Run `pnpm test`.
- [ ] **Step 3: Commit.** Message: `feat: cálculo do mês pela regra da folha`.

### Task 4 (app): settings storage and modal

**Files:**
- `lib/configuracoes.ts`: `loadSchedule`, `saveSchedule`, `loadMonth`, `saveMonth`. These wrap `localStorage` in try/catch and fall back to the defaults.
- `components/SettingsModal.tsx`
- `components/Header.tsx`: gear button.
- `utils/translations.ts`

- [ ] **Step 1: Failing tests.** In `lib/configuracoes.test.ts`, with a stub storage:
  - defaults when storage is empty or invalid JSON;
  - a save/load round trip;
  - a throwing storage → defaults.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Commit.** Message: `feat: configurações de horário e dias do mês`.

### Task 5 (app): summary, form warning, chart

**Files:**
- `components/Summary.tsx`: adds overtime and night hours, plus the note and rules.
- `components/OvertimeForm.tsx`: the warning uses the computed day overtime; it receives a `dayOvertime(date, entry)` callback.
- `components/MonthChart.tsx`
- `app/page.tsx`

- [ ] **Step 1:** Run `pnpm exec tsc --noEmit` and `pnpm build`.
- [ ] **Step 2: Manual check** with `pnpm dev -p 3335` and puppeteer:
  - add an entry 16–19 on a day with shift 07–19 → summary shows 3:00 of overtime, and the chart has gray 07–16 plus orange 16–19;
  - the gear modal saves the schedule, which persists after a reload;
  - the warning appears for 5 h of overtime;
  - a screenshot of the chart.
- [ ] **Step 3: Commit.** Message: `feat: resumo, aviso e gráfico do mês pela regra da folha`. Update the README too.
