// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/** Thresholds of the schedule resolution (spec "Resolução da jornada"). Every tolerance lives here. */

/** A gap up to this many hours is a pause (same expediente, no doubt). */
export const PAUSE_MAX_H = 2
/** A gap of this many hours or more is a rest (new expediente, no doubt). */
export const REST_MIN_H = 8
/** A return within this many minutes of a scheduled shift start counts as a new expediente. */
export const SHIFT_START_MATCH_MIN = 60
/** Tolerance, in minutes, on both edges of the scheduled shift for the outside-shift rule. */
export const OUTSIDE_SHIFT_TOLERANCE_MIN = 15

/** Expediente lengths used for days without a day plan (outside the resolved period). */
export const DEFAULT_WEEKDAY_HOURS = 9
export const DEFAULT_SATURDAY_HOURS = 7
