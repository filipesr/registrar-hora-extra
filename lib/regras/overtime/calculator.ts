// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/**
 * Overtime calculator.
 * Faithful port of ../horas-extras/app/utils/calculator.ts (same arithmetic and
 * branch structure; identifiers and comments translated to English).
 */
import type { Config, DayType, WorkRecord } from './types'

const HOUR_MS = 60 * 60 * 1000

/** Formats a date as YYYY-MM-DD (local time). */
const formatDate = (date: Date): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Determines the day type from the date. */
export const determineDayType = (
  date: Date,
  holidays: string[],
  freeSaturdays: string[],
): DayType => {
  const dateStr = formatDate(date)
  const weekday = date.getDay() // 0 = Sunday, 6 = Saturday

  if (holidays.includes(dateStr)) return 'holiday'
  if (weekday === 0) return 'sunday'
  if (weekday === 6 && freeSaturdays.includes(dateStr)) return 'free-saturday'
  if (weekday === 6) return 'saturday'
  return 'weekday'
}

/** Normal daily workload by day type. */
const getDailyWorkload = (dayType: DayType, config: Config): number => {
  switch (dayType) {
    case 'weekday':
      return config.dailyHours
    case 'saturday':
      return config.saturdayHours
    case 'free-saturday':
    case 'sunday':
    case 'holiday':
      return 0 // No normal workload, everything is overtime
  }
}

/** Whether an hour of the day falls within the night period. */
export const isNightHour = (hour: number, nightStart: number, nightEnd: number): boolean => {
  if (nightStart > nightEnd) {
    // E.g. 22h to 5h (crosses midnight)
    return hour >= nightStart || hour < nightEnd
  }
  // E.g. 0h to 6h
  return hour >= nightStart && hour < nightEnd
}

/**
 * Parts of [start, end) inside the night band, by the clock (local time; a band like 22h-5h crosses
 * midnight). Contiguous parts are merged; chronological order.
 */
export const nightIntervals = (start: Date, end: Date, nightStart: number, nightEnd: number): Array<[Date, Date]> => {
  const out: Array<[Date, Date]> = []
  const push = (a: number, b: number) => {
    const from = Math.max(a, start.getTime())
    const to = Math.min(b, end.getTime())
    if (to <= from) return
    const last = out[out.length - 1]
    if (last && last[1].getTime() === from) last[1] = new Date(to)
    else out.push([new Date(from), new Date(to)])
  }
  let day = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  while (day < end) {
    const at = (h: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h).getTime()
    if (nightStart > nightEnd) {
      push(at(0), at(nightEnd))
      push(at(nightStart), at(24))
    } else {
      push(at(nightStart), at(nightEnd))
    }
    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
  }
  return out
}

/** Night hours worked: the length of `nightIntervals`. */
export const calculateNightHours = (start: Date, end: Date, nightStart: number, nightEnd: number): number =>
  nightIntervals(start, end, nightStart, nightEnd).reduce((h, [a, b]) => h + (b.getTime() - a.getTime()) / HOUR_MS, 0)

/**
 * Calculates one work record within a single day using the detailed config.
 * Assumes start and end fall on the same day; use calculateRecord for periods
 * crossing midnight.
 */
const calculateSingleDayRecord = (
  start: Date,
  end: Date,
  config: Config,
  onlyOvertime: boolean,
  workloadOverride?: number,
): WorkRecord => {
  const diffMs = end.getTime() - start.getTime()
  const workedHours = diffMs / HOUR_MS

  // Base hourly value
  const hourlyValue =
    config.salaryType === 'hourly' ? config.salaryValue : config.salaryValue / config.monthlyHours

  const dayType = determineDayType(start, config.holidays, config.freeSaturdays)

  // Sunday/holiday/free Saturday have no normal workload: a covered allowance still applies to the
  // premium rules of those days (all worked hours are premium hours), like regular_shifts.
  const premiumDay = dayType === 'sunday' || dayType === 'holiday' || dayType === 'free-saturday'
  const dailyWorkload =
    workloadOverride !== undefined && !premiumDay
      ? workloadOverride
      : onlyOvertime
        ? 0
        : getDailyWorkload(dayType, config)

  const overtimeHours = Math.max(0, workedHours - dailyWorkload)
  const normalHours = workedHours - overtimeHours

  const nightHours = calculateNightHours(start, end, config.nightStart, config.nightEnd)

  // Split night hours between normal and overtime (proportionally)
  const normalNightHours =
    normalHours > 0 && nightHours > 0
      ? Math.min(nightHours, normalHours * (nightHours / workedHours))
      : 0
  const overtimeNightHours = nightHours - normalNightHours

  const normalDaytimeHours = normalHours - normalNightHours
  const overtimeDaytimeHours = overtimeHours - overtimeNightHours

  const applyNight =
    (dayType === 'weekday' && config.nightWeekdays) ||
    (dayType === 'saturday' && config.nightSaturday) ||
    (dayType === 'free-saturday' && config.nightSaturday) ||
    ((dayType === 'sunday' || dayType === 'holiday') && config.nightSundayHoliday)

  let normalValue = 0
  let overtimeValue = 0
  let nightValue = 0
  let sundayValue = 0
  let holidayValue = 0

  if (dayType === 'sunday' || dayType === 'holiday') {
    // SUNDAYS AND HOLIDAYS
    normalValue = workedHours * hourlyValue

    // Sunday/holiday premium over all hours
    overtimeValue = workedHours * hourlyValue * (config.overtimeSundayHolidayPercent / 100)

    if (applyNight && nightHours > 0) {
      if (config.premiumsSummed) {
        // Summed: night premium over the night hours
        nightValue = nightHours * hourlyValue * (config.nightPercent / 100)
      } else {
        // Cascade: night premium applied over the value already including the Sunday/holiday premium
        const hourlyWithSundayHoliday =
          hourlyValue * (1 + config.overtimeSundayHolidayPercent / 100)
        nightValue = nightHours * hourlyWithSundayHoliday * (config.nightPercent / 100)
      }
    }

    if (dayType === 'sunday') {
      sundayValue = overtimeValue
    } else {
      holidayValue = overtimeValue
    }
  } else if (dayType === 'free-saturday') {
    // FREE SATURDAY
    normalValue = workedHours * hourlyValue

    // 50% premium over all hours (free Saturday)
    overtimeValue = workedHours * hourlyValue * 0.5

    if (applyNight && nightHours > 0) {
      if (config.premiumsSummed) {
        nightValue = nightHours * hourlyValue * (config.nightPercent / 100)
      } else {
        const hourlyWithOvertime = hourlyValue * 1.5
        nightValue = nightHours * hourlyWithOvertime * (config.nightPercent / 100)
      }
    }
  } else {
    // WORKING DAYS (WEEKDAYS AND REGULAR SATURDAY)

    // Normal daytime hours: base value
    normalValue = normalDaytimeHours * hourlyValue

    // Normal night hours: base value + night premium
    if (normalNightHours > 0) {
      const baseNormalNightValue = normalNightHours * hourlyValue
      normalValue += baseNormalNightValue

      if (applyNight) {
        nightValue = baseNormalNightValue * (config.nightPercent / 100)
      }
    }

    // Daytime overtime
    if (overtimeDaytimeHours > 0) {
      overtimeValue += overtimeDaytimeHours * hourlyValue * (1 + config.overtimeDaytimePercent / 100)
    }

    // Night overtime
    if (overtimeNightHours > 0) {
      const baseOvertimeNightValue = overtimeNightHours * hourlyValue

      if (applyNight) {
        if (config.premiumsSummed) {
          // SUMMED: overtimeNightPercent already is the total (night premium not added again)
          overtimeValue += baseOvertimeNightValue * (1 + config.overtimeNightPercent / 100)
        } else {
          // CASCADE: night premium applies over the overtime value
          const overtimeHourValue = baseOvertimeNightValue * (1 + config.overtimeNightPercent / 100)
          overtimeValue += overtimeHourValue
          nightValue += overtimeHourValue * (config.nightPercent / 100)
        }
      } else {
        // No night premium, overtime only
        overtimeValue += baseOvertimeNightValue * (1 + config.overtimeNightPercent / 100)
      }
    }
  }

  const totalValue = normalValue + overtimeValue + nightValue

  return {
    id: `${start.getTime()}-${end.getTime()}`,
    start,
    end,
    dayType,
    workedHours,
    overtimeHours,
    nightHours,
    normalValue,
    overtimeValue,
    nightValue,
    sundayValue,
    holidayValue,
    totalValue,
  }
}

/**
 * Splits a work period crossing midnight into one record per day, applying the
 * rules of each day. Returns a single record when it does not cross midnight.
 */
export const calculateRecord = (
  start: Date,
  end: Date,
  config: Config,
  onlyOvertime: boolean,
  coveredHours?: number,
): WorkRecord | WorkRecord[] => {
  const startDate = new Date(start)
  const endDate = new Date(end)

  const startDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
  const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate())

  if (startDay.getTime() === endDay.getTime()) {
    return calculateSingleDayRecord(start, end, config, coveredHours !== undefined ? false : onlyOvertime, coveredHours)
  }

  const records: WorkRecord[] = []
  let currentStart = new Date(start)
  // Covered workload still available; each segment consumes up to what is left.
  let allowance = coveredHours

  while (currentStart < end) {
    const currentDay = new Date(
      currentStart.getFullYear(),
      currentStart.getMonth(),
      currentStart.getDate(),
    )
    const nextMidnight = new Date(currentDay.getTime() + 24 * HOUR_MS)

    const currentEnd = nextMidnight < end ? nextMidnight : end

    records.push(
      calculateSingleDayRecord(currentStart, currentEnd, config, allowance !== undefined ? false : onlyOvertime, allowance),
    )
    if (allowance !== undefined) {
      allowance = Math.max(0, allowance - (currentEnd.getTime() - currentStart.getTime()) / HOUR_MS)
    }

    currentStart = nextMidnight
  }

  return records.length === 1 ? records[0] : records
}
