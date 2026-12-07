// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
import type { Regime } from '../domain/types'
import type { Config } from './types'

/**
 * Default configuration per regime. Values taken from handleRegimeChange in
 * ../horas-extras/app/components/ConfigurationSection.tsx.
 */
export function defaultConfig(regime: Regime, monthlySalary: number): Config {
  const base = {
    salaryType: 'monthly' as const,
    salaryValue: monthlySalary,
    nightPercent: 30,
    nightWeekdays: true,
    nightSaturday: true,
    nightSundayHoliday: true,
    overtimeDaytimePercent: 50,
    overtimeSundayHolidayPercent: 100,
    legacyOvertimePercent: 50,
    legacySundayPercent: 100,
    legacyHolidayPercent: 100,
    dailyHours: 8,
    holidays: [] as string[],
    freeSaturdays: [] as string[],
  }
  if (regime === 'Paraguay') {
    return {
      ...base,
      regime,
      currency: 'PYG',
      monthlyHours: 192,
      overtimeNightPercent: 100,
      premiumsSummed: false,
      saturdayHours: 5,
      nightStart: 20,
      nightEnd: 6,
    }
  }
  return {
    ...base,
    regime,
    currency: 'BRL',
    monthlyHours: 220,
    overtimeNightPercent: 50,
    premiumsSummed: true,
    saturdayHours: 4,
    nightStart: 22,
    nightEnd: 5,
  }
}
