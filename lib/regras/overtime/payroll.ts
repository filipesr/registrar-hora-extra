// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
import type { Currency, OvertimeEntry, Regime } from '../domain/types'
import { roundAmount } from '../money/format'
import { calculateRecord } from './calculator'
import { defaultConfig } from './config'
import type { DayType, OvertimeMode, WorkRecord } from './types'

export interface OvertimeOptions {
  regime: Regime
  salary: number
  currency: Currency
  holidays: string[]
  mode: OvertimeMode
  /** Monthly base for the hourly value; null/undefined = use salary. */
  baseSalary?: number | null
}

export interface OvertimeResult {
  hours: number
  nightHours: number
  /** Total paid (includes the night premium). */
  amount: number
  /** Night-premium part of `amount` (sum of the records' nightValue), rounded to the currency. */
  nightPremium: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{1,2}:\d{2}$/

function parseDateTime(date: string, time: string): Date {
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) {
    throw new Error(`Invalid overtime entry date/time (date "${date}")`)
  }
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  if (hh > 23 || mm > 59 || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new Error(`Invalid overtime entry date/time (date "${date}")`)
  }
  const result = new Date(y, m - 1, d, hh, mm)
  if (!Number.isFinite(result.getTime()) || result.getDate() !== d) {
    throw new Error(`Invalid overtime entry date/time (date "${date}")`)
  }
  return result
}

/** Start/end of an entry; end falls on the next day when endTime <= startTime. Throws on invalid data. */
export function entryRange(entry: OvertimeEntry): { start: Date; end: Date } {
  const start = parseDateTime(entry.date, entry.startTime)
  let end = parseDateTime(entry.date, entry.endTime)
  if (end.getTime() <= start.getTime()) {
    if (end.getTime() === start.getTime() && entry.hours !== 24) {
      throw new Error(`Overtime entry with equal start and end (date "${entry.date}")`)
    }
    end = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, end.getHours(), end.getMinutes())
  }
  return { start, end }
}

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

/**
 * 'regular_shifts' when at least 10 entries are Mon-Fri shifts of 7h or more
 * (the file lists regular shifts rather than extra hours), else 'overtime_only'.
 * Entries with their own covered workload (normalHours) are ignored: they never follow the mode.
 */
export function suggestOvertimeMode(entries: OvertimeEntry[]): OvertimeMode {
  let count = 0
  for (const entry of entries) {
    if (entry.normalHours !== undefined) continue
    try {
      const { start, end } = entryRange(entry)
      const day = start.getDay()
      const hours = (end.getTime() - start.getTime()) / 3_600_000
      if (day >= 1 && day <= 5 && hours >= 7) count++
    } catch {
      // Invalid entries are reported by calculateOvertime
    }
  }
  return count >= 10 ? 'regular_shifts' : 'overtime_only'
}

/** One linked overtime file (or any list of entries treated as one file). */
export interface OvertimeSource {
  fileName: string
  entries: OvertimeEntry[]
}

const PREMIUM_DAYS = new Set(['sunday', 'holiday', 'free-saturday'])

/**
 * Overtime of a single list of entries, treated as one file (see `calculateOvertimeFiles`).
 */
export function calculateOvertime(entries: OvertimeEntry[], options: OvertimeOptions): OvertimeResult {
  return calculateOvertimeFiles([{ fileName: '', entries }], options)
}

export type SegmentSemantics = 'jornada' | 'overtime_only' | 'regular_shifts'

/** One calculated record (one day of one entry) of the overtime breakdown. */
export interface OvertimeSegment {
  fileName: string
  entryId: string
  description: string
  /** Date and times as in the file. */
  entryDate: string
  entryStart: string
  entryEnd: string
  /** ISO local 'YYYY-MM-DDTHH:mm' of this record. */
  start: string
  end: string
  dayType: DayType
  workedHours: number
  /** Covered workload (normalHours) given to this record; null when the entry has none. */
  coveredHours: number | null
  overtimeHours: number
  nightHours: number
  normalValue: number
  overtimeValue: number
  nightValue: number
  sundayValue: number
  holidayValue: number
  totalValue: number
  /** full ? totalValue : totalValue - normalValue (0 for duplicates). */
  paid: number
  paidFull: boolean
  semantics: SegmentSemantics
  duplicate: boolean
}

export interface OvertimeExplanation {
  params: {
    baseSalary: number
    monthlyHours: number
    hourlyValue: number
    regime: Regime
    currency: Currency
    overtimeDaytimePercent: number
    overtimeNightPercent: number
    overtimeSundayHolidayPercent: number
    nightPercent: number
    nightStart: number
    nightEnd: number
    dailyHours: number
    saturdayHours: number
    premiumsSummed: boolean
    mode: OvertimeMode
    holidays: string[]
  }
  segments: OvertimeSegment[]
  /** Identical to `calculateOvertimeFiles(files, options)`. */
  totals: OvertimeResult
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const toLocalIso = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`

/**
 * overtime_only: every hour is overtime, amount = sum of totalValue.
 * regular_shifts: normal workload applies, amount = sum of (totalValue - normalValue),
 * i.e. only the premiums.
 * Entries with normalHours (own covered workload) are calculated as a working day whatever the mode;
 * their Sunday/holiday/free-Saturday segments are paid in full (no workday there: "domingo = HE cheia").
 * In a file with at least one normalHours entry, the other entries of that file are overtime_only.
 * Duplicates are dropped by (fileName, id): they still appear as segments (paid 0) but are not totalled.
 * Single source of truth: `calculateOvertimeFiles` returns `.totals` of this function.
 */
export function explainOvertimeFiles(files: OvertimeSource[], options: OvertimeOptions): OvertimeExplanation {
  const baseSalary = options.baseSalary ?? options.salary
  const config = {
    ...defaultConfig(options.regime, baseSalary),
    currency: options.currency,
    holidays: options.holidays,
  }
  const seen = new Set<string>()
  const segments: OvertimeSegment[] = []
  let hours = 0
  let nightHours = 0
  let amount = 0
  let night = 0

  for (const file of files) {
    const jornadaFile = file.entries.some((e) => e.normalHours !== undefined)
    const onlyOvertime = jornadaFile || options.mode === 'overtime_only'
    const semantics: SegmentSemantics = jornadaFile ? 'jornada' : options.mode
    for (const entry of file.entries) {
      const key = `${file.fileName}\u0000${entry.id}`
      const duplicate = seen.has(key)
      seen.add(key)

      let records: WorkRecord[]
      const covered = entry.normalHours !== undefined
      try {
        const { start, end } = entryRange(entry)
        if (covered && (!Number.isFinite(entry.normalHours) || entry.normalHours! < 0 || entry.normalHours! > 24)) {
          throw new Error(`Invalid normalHours in overtime entry (date "${entry.date}")`)
        }
        const result = calculateRecord(start, end, config, onlyOvertime, entry.normalHours)
        records = Array.isArray(result) ? result : [result]
      } catch (error) {
        // A duplicate was always skipped before it was validated; keep that.
        if (duplicate) continue
        throw error
      }

      let allowance = entry.normalHours
      for (const record of records) {
        const full = covered ? PREMIUM_DAYS.has(record.dayType) : onlyOvertime
        const paid = duplicate ? 0 : full ? record.totalValue : record.totalValue - record.normalValue
        segments.push({
          fileName: file.fileName,
          entryId: entry.id,
          description: entry.description,
          entryDate: entry.date,
          entryStart: entry.startTime,
          entryEnd: entry.endTime,
          start: toLocalIso(record.start),
          end: toLocalIso(record.end),
          dayType: record.dayType,
          workedHours: record.workedHours,
          coveredHours: allowance ?? null,
          overtimeHours: record.overtimeHours,
          nightHours: record.nightHours,
          normalValue: record.normalValue,
          overtimeValue: record.overtimeValue,
          nightValue: record.nightValue,
          sundayValue: record.sundayValue,
          holidayValue: record.holidayValue,
          totalValue: record.totalValue,
          paid,
          paidFull: full,
          semantics,
          duplicate,
        })
        if (allowance !== undefined) allowance = Math.max(0, allowance - record.workedHours)
        if (duplicate) continue
        hours += record.overtimeHours
        nightHours += record.nightHours
        amount += paid
        night += record.nightValue
      }
    }
  }

  return {
    params: {
      baseSalary,
      monthlyHours: config.monthlyHours,
      hourlyValue: baseSalary / config.monthlyHours,
      regime: options.regime,
      currency: options.currency,
      overtimeDaytimePercent: config.overtimeDaytimePercent,
      overtimeNightPercent: config.overtimeNightPercent,
      overtimeSundayHolidayPercent: config.overtimeSundayHolidayPercent,
      nightPercent: config.nightPercent,
      nightStart: config.nightStart,
      nightEnd: config.nightEnd,
      dailyHours: config.dailyHours,
      saturdayHours: config.saturdayHours,
      premiumsSummed: config.premiumsSummed,
      mode: options.mode,
      holidays: options.holidays,
    },
    segments,
    totals: {
      hours: round2(hours),
      nightHours: round2(nightHours),
      amount: roundAmount(amount, options.currency),
      nightPremium: roundAmount(night, options.currency),
    },
  }
}

/** Overtime of several files; see `explainOvertimeFiles` for the rules. */
export function calculateOvertimeFiles(files: OvertimeSource[], options: OvertimeOptions): OvertimeResult {
  return explainOvertimeFiles(files, options).totals
}
