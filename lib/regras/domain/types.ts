// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
/** Currencies handled by the payroll (PYG has no decimals). */
export type Currency = "BRL" | "PYG" | "USD";
export type Section = "main" | "reception" | "external_overtime";
export type Regime = "Paraguay" | "Brasil";
/** Used only by the constancias ("la señora" / "el señor"). */
export type Gender = "F" | "M";
/** 'goon': sections, EMPRESAS block, advertising; 'simple': one-table layout (ATL style). */
export type PayrollLayout = "goon" | "simple";
/** Page orientation of the printed payroll document. */
export type PageOrientation = "landscape" | "portrait";

export interface SectionLabels {
  reception: string;
  externalOvertime: string;
  advertising: string;
}

/** Defaults copied into every new PayrollDoc of the payer. */
export interface PayerDocDefaults {
  layout: PayrollLayout;
  /** 'goon': EMPRESAS block text; 'simple': the payer display name ("EMPRESA:"). */
  companiesText: string;
  sectionLabels: SectionLabels;
}

export interface Payer {
  id: string;
  name: string;
  taxId: string;
  phone: string;
  email: string;
  address: string;
  addressLine2: string;
  docDefaults: PayerDocDefaults;
  /** Constancia data (absent = not informed). Exact legal name printed in the constancia text. */
  legalName?: string;
  city?: string;
  representativeName?: string;
  representativeRole?: string;
  representativeDocument?: string;
}

/** Registry fields used only by the constancias (never printed on payrolls or receipts). */
export const CONSTANCIA_EMPLOYEE_FIELDS = ["hireDate", "gender", "nationality"] as const;
export const CONSTANCIA_PAYER_FIELDS = ["legalName", "city", "representativeName", "representativeRole", "representativeDocument"] as const;

export interface Employee {
  id: string;
  /** As shown on the payroll sheet. */
  name: string;
  /** As shown on the employee list. */
  registryName?: string;
  /** Identity document as registered (free text). */
  document: string;
  role: string;
  currency: Currency;
  /** 0 when only overtime is paid (external_overtime section). */
  salary: number;
  section: Section;
  /** Salary payer: the employee gets a salary line in this payer's payroll document. */
  payerId: string;
  /** Overtime payer; null = same as `payerId`. A different payer gets an overtime-only line. */
  overtimePayerId: string | null;
  regime: Regime;
  /** Monthly base for the hourly value (manual override); null = the salary-payer salary. */
  overtimeBaseSalary: number | null;
  /** Learned from overtime files (normalized). */
  aliases: { names: string[]; documents: string[] };
  active: boolean;
  /** Fixed personal schedule; replaces the global base for this person. Unset/null = "Comercial" (global base). */
  schedule?: BaseSchedule | null;
  /** Constancia data (absent = not informed): 'YYYY-MM-DD'. */
  hireDate?: string | null;
  gender?: Gender | null;
  /** Spanish adjective as printed ("paraguaya"). */
  nationality?: string | null;
}

/** One holiday of the global list; `date` is 'YYYY-MM-DD'. */
export interface Holiday {
  date: string;
  name: string;
}

export interface WorkDay {
  /** 'HH:MM' */
  start: string;
  /** 'HH:MM' */
  end: string;
  /** Workday length (break included). */
  hours: number;
}

/** Global default schedule (Sunday is off). */
export interface BaseSchedule {
  weekday: WorkDay;
  saturday: WorkDay;
}

/** Shift template of an event ("07:00–19:00"); `end <= start` ends the next day. */
export interface ShiftTemplate {
  id: string;
  /** 'HH:MM' */
  start: string;
  /** 'HH:MM' */
  end: string;
}

export interface ScheduleEvent {
  id: string;
  name: string;
  /** 'YYYY-MM-DD' */
  startDate: string;
  /** 'YYYY-MM-DD' */
  endDate: string;
  /** Shift templates of the "Escala do evento" screen (copied to every month the event touches); absent = none. */
  templates?: ShiftTemplate[];
}

/** At most one per employee per day; no entry = base schedule. `end <= start` ends the next day. */
export interface ScheduleEntry {
  employeeId: string;
  /** 'YYYY-MM-DD' */
  date: string;
  kind: "off" | "shift";
  /** 'HH:MM' (shift only) */
  start?: string;
  /** 'HH:MM' (shift only) */
  end?: string;
  eventId?: string;
  note?: string;
}

/** Schedule of one month (stored at `schedule/<period>`). */
export interface MonthSchedule {
  events: ScheduleEvent[];
  entries: ScheduleEntry[];
  revision: number;
}

export interface OvertimeEntry {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  hours: number;
  description: string;
  /** Covered workload (0-24h) of this entry; when set it is calculated as a working day. */
  normalHours?: number;
}

export interface OvertimeFile {
  fileName: string;
  name: string;
  cpf: string;
  entries: OvertimeEntry[];
}

/** start/end = local ISO "YYYY-MM-DDTHH:MM". */
export type RecordEdit =
  | { kind: "change"; recordId: string; start: string; end: string; original: { start: string; end: string } }
  | { kind: "add"; recordId: string; start: string; end: string }
  | { kind: "remove"; recordId: string; original: { start: string; end: string } };

export interface ConferenceAdjustment {
  employeeId: string;
  edits: RecordEdit[];
  /** Gap key = `${prevRecordId}>${nextRecordId}`. */
  gapDecisions: Record<string, "pause" | "new_shift">;
  /** Keys of non-gap doubts the management closed ("ciente"); [] when absent in older stores. */
  acknowledged: string[];
  /**
   * Keys of `outside_shift` doubts answered "faz parte da jornada do dia" (split jornada: the group
   * gets the rest of the day's expediente instead of 0h). Absent in older stores (= []); never also in `acknowledged`.
   */
  partOfDay?: string[];
  note: string;
}

export interface PayrollLine {
  employeeId: string;
  included: boolean;
  /** Snapshot taken when the line is created; editable on the payroll. */
  currency: Currency;
  section: Section;
  /** 0 on an overtime-only line (the salary is paid by another payer's document). */
  salary: number;
  /** Server-derived: this document is the employee's salary payer (otherwise the salary is always 0). */
  paysSalary: boolean;
  /**
   * Bonus of the month in the line currency, typed on the payroll (starts at 0 every month; not in the
   * registry). Not part of the overtime hourly base. Always 0 when `!paysSalary`. Older stores: absent = 0.
   */
  bonus: number;
  /** Server-derived: this document is the employee's overtime payer (overtime is computed here). */
  paysOvertime: boolean;
  overtimeHours: number;
  /** Calculated overtime total, night premium included. */
  overtimeCalculated: number;
  /** Night-premium part of `overtimeCalculated` (ruling R16); kept even when an override is set. */
  nightPremiumCalculated: number;
  /** Manual override; null = use calculated. */
  overtimeOverride: number | null;
  overtimeNote: string;
  /** Server-derived: the period's overtime files the calculated value comes from (empty when !paysOvertime). */
  overtimeFiles: string[];
}

export interface AdvertisingLine {
  id: string;
  description: string;
  detail: string;
  currency: Currency;
  amount: number;
}

export interface PendingMatch {
  fileName: string;
  name: string;
  cpf: string;
  hours: number;
  candidates: { employeeId: string; score: number; reason: string }[];
}

/** One payroll document of a period, for one payer (stored at `payroll/<period>/<payerId>`). */
/** Receipt registry (spec docs/superpowers/specs/2026-12-02-registro-recibos-design.md). */
export type ReceiptStatus = "active" | "cancelled";

/** One receipt number, pinned to (period, payerId, employeeId); never reused. */
export interface ReceiptEntry {
  /** 1..MAX_RECEIPT_NUMBER, printed with 7 digits. */
  number: number;
  period: string;
  payerId: string;
  employeeId: string;
  /** Up to the last 4 digits of the document at issue ('' when it has none). */
  documentTail: string;
  currency: Currency;
  /** Receipt total (salary + overtime + night premium + bonus) at the last issue. */
  amount: number;
  status: ReceiptStatus;
  /** ISO timestamps. */
  firstIssuedAt: string;
  lastIssuedAt: string;
  /** Amounts replaced by later issues, oldest first. */
  previous: { amount: number; currency: Currency; issuedAt: string }[];
  /** Imported from a generation made before the registry existed; never cleared. */
  legacy?: true;
}

export interface ReceiptRegistry {
  nextNumber: number;
  entries: ReceiptEntry[];
}

export interface PayrollDoc {
  /** 'YYYY-MM' */
  period: string;
  payerId: string;
  layout: PayrollLayout;
  title: string;
  /** 'goon': EMPRESAS block text; 'simple': the payer display name ("EMPRESA:"). */
  companiesText: string;
  sectionLabels: SectionLabels;
  /** Page orientation of the PDF; absent = the layout's default ('goon' landscape, 'simple' portrait). */
  orientation?: PageOrientation;
  /** Brand banner (GoOn) at the top of every page, any layout; absent = no banner. */
  banner?: boolean;
  /**
   * PDF/XLSX and receipts print the bonus summed into the salary (no Bônus column, no Bonificación
   * row); absent = separate. Presentation only: overtime, totals and the on-screen page are unchanged.
   */
  bonusInSalary?: boolean;
  /** 'YYYY-MM-DD' */
  issueDate: string;
  firstReceiptNumber: number;
  lines: PayrollLine[];
  advertising: AdvertisingLine[];
  /** Incremented on every server write; writes must send the current value. */
  revision: number;
}

/** Month-level state shared by every payroll document of the period (stored at `period/<period>`). */
export interface PeriodState {
  /** 'YYYY-MM' */
  period: string;
  /** File name -> imported timesheet file. */
  files: Record<string, OvertimeFile>;
  /** Employee id -> linked file names (sorted). */
  links: Record<string, string[]>;
  pending: PendingMatch[];
  /** File names the user chose to ignore. */
  ignored: string[];
  /** Employee id -> conference adjustment. */
  adjustments: Record<string, ConferenceAdjustment>;
  revision: number;
}
