// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/**
 * Overtime calculation types.
 * Ported from ../horas-extras/app/types/index.ts (identifiers translated to English).
 */
import type { Currency, Regime } from '../domain/types'

/** How a file without normalHours is read (engine-internal since v2). */
export type OvertimeMode = 'overtime_only' | 'regular_shifts'

export type DayType = 'weekday' | 'saturday' | 'free-saturday' | 'sunday' | 'holiday'

export interface WorkRecord {
  id: string
  start: Date
  end: Date
  dayType: DayType
  workedHours: number
  overtimeHours: number
  nightHours: number
  normalValue: number
  overtimeValue: number
  nightValue: number
  sundayValue: number
  holidayValue: number
  totalValue: number
}

export interface Config {
  regime: Regime
  salaryType: 'hourly' | 'monthly'
  salaryValue: number
  monthlyHours: number
  currency: Currency

  // Overtime percentages
  overtimeDaytimePercent: number
  overtimeNightPercent: number
  overtimeSundayHolidayPercent: number

  // Night shift premium
  nightPercent: number
  nightWeekdays: boolean
  nightSaturday: boolean
  nightSundayHoliday: boolean

  // true = premiums are summed, false = compounded in cascade
  premiumsSummed: boolean

  // Legacy settings kept for compatibility
  legacyOvertimePercent: number
  legacySundayPercent: number
  legacyHolidayPercent: number

  dailyHours: number
  saturdayHours: number
  nightStart: number
  nightEnd: number
  /** YYYY-MM-DD */
  holidays: string[]
  /** YYYY-MM-DD */
  freeSaturdays: string[]
}
