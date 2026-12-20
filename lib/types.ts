export interface ReportShift {
  entry: string; // כניסה HH:mm
  exit: string; // יציאה HH:mm
  description?: string; // תיאור מקטע (למשל: "נתוני שעון - נוכחות", "עבודה מחוץ לאתר")
}

/** One journal row = one calendar date. Mirrors the 31-column sheet schema (A:AE). */
export interface DayRecord {
  /** 1-based row index in the sheet (header = row 1). */
  rowIndex: number;
  /** Tab (sheet) name this record lives in; "" = default/first tab. */
  tab: string;
  /** ISO date yyyy-mm-dd */
  date: string;
  /** dd/mm/yyyy as stored in the sheet */
  dateDisplay: string;
  entry: string; // כניסה HH:mm
  exit: string; // יציאה HH:mm
  shifts?: ReportShift[]; // מקטעי עבודה מפוצלים באותו יום
  totalHours: string; // סה"כ שעות HH:mm
  totalHoursDecimal: number; // תרגום שעות לעשרוני (לפי בסיס השכר בחוזה)
  actualHoursDecimal?: number; // שעות שבוצעו בפועל (ללא קיזוז הפסקה)
  breakDeductedMinutes?: number; // דקות הפסקה שקוזזו (מרכב"ה)
  netAfterBreakDecimal?: number; // שעות אחרי קיזוז הפסקה (מרכב"ה)
  breakDeductionReason?: string; // הסבר קצר לקיזוז / פטור
  dailyStandard: number; // תקן יומי (עשרוני)
  overtimeDecimal: number; // שעות נוספות עשרוני
  regularHoursDecimal?: number; // שעות רגילות (עד תקן)
  overtime125Decimal?: number; // ש"נ 125% (שעתיים ראשונות)
  overtime150Decimal?: number; // ש"נ 150% (מעבר לשעתיים / סופ"ש)
  vacationDays: number; // ימי חופש
  reserveDays: number; // ימי מילואים
  sickDays: number; // ימי מחלה
  classification: string; // סיווג
  notes: string; // הערות
  uniqueNotes: string; // הערות ייחודיות
  orderType: string; // סוג צו
  dayName: string; // יום
  vacationBalance: number; // יתרת חופשה
  monthlyStandardHours: number; // תקן שעות חודשי
}

export interface MonthSummary {
  year: number;
  month: number; // 1-12
  targetHours: number; // יעד שעות
  targetHoursToDate?: number; // תקן שעות מצטבר עד היום
  reportedHours: number; // דווח בפועל (לפי בסיס החוזה)
  reportedHoursToDate?: number; // שעות שדווחו עד היום
  workdaysToDate?: number; // ימי עבודה שחלפו עד היום
  balanceToDate?: number; // הפרש מצטבר עד היום (חיובי = עודף, שלילי = חוסר)
  deficitHoursThisMonth?: number; // חוסר שעות נקי לחודש מלא (אחרי קיזוז)
  deficitHoursToDate?: number; // חוסר שעות נקי עד היום (אחרי קיזוז)
  monthlyNetOvertimeHours?: number; // שעות נוספות נקיות לחודש מלא (אחרי קיזוז)
  monthlyNetOvertimeToDate?: number; // שעות נוספות נקיות עד היום (אחרי קיזוז)
  actualReportedHours?: number; // סה"כ שעות שבוצעו בפועל (ללא קיזוז)
  netAfterBreakHours?: number; // סה"כ שעות אחרי קיזוז הפסקה (מרכב"ה)
  totalBreakDeductedHours?: number; // סה"כ שעות הפסקה שקוזזו
  remainingHours: number; // יתרה להשלמה
  remainingWorkdays: number; // ימי עבודה פוטנציאליים שנותרו
  forecastHoursPerDay: number; // תחזית שעות/יום
  approxRemainingDays: number; // כ-X ימים (יתרה חלקי תקן יומי ממוצע)
  vacationUsedThisMonth: number;
  sickDaysThisMonth: number;
  reserveDaysThisMonth: number;
  vacationBalance: number; // יתרת חופשה לניצול
  annualVacationQuota?: number; // מכסת חופשה שנתית (בימים)
  activeVacationAdjustment?: VacationAdjustment | null; // עדכון יתרה פעיל (פתיחה / המרה לכסף)
  standardWorkDays: number; // תקן ימי עבודה לחודש (מהגדרות)
  estimatedVacationBalanceYearEnd?: number; // הערכה לאחר חופשות עתידיות
  activeEmploymentTerm?: EmploymentTerm; // תנאי העסקה שבתוקף בחודש זה
  regularHoursThisMonth?: number; // סה"כ שעות רגילות
  overtimeHoursThisMonth?: number; // סה"כ שעות נוספות שבוצעו החודש
  ot125HoursThisMonth?: number; // סה"כ שעות נוספות 125%
  ot150HoursThisMonth?: number; // סה"כ שעות נוספות 150%
  overtimeAdditionPay?: number; // תוספת שעות נוספות נטו לתלוש (תוספת 25% ו-50% לעובד חודשי)
  overtimeFullPay?: number; // שווי שעות נוספות מלא (125% ו-150%)
  totalEstimatedPay?: number; // שכר כולל משוער לחודש (שעות רגילות + ש"נ)
  estimatedEarnings?: number; // תאימות לאחור
}

export type EmploymentType = "monthly_overtime" | "global" | "hourly" | "custom";
export type BreakSplitMode = "complement" | "exempt_any" | "always_deduct";
export type BreakPayBasis = "actual" | "net";

export interface EmploymentTerm {
  id?: string;
  userId?: string;
  name: string;
  employmentType: EmploymentType;
  startDate: string; // ISO YYYY-MM-DD
  endDate?: string | null; // ISO YYYY-MM-DD or null for current
  jobScopePct: number; // 100 = 100%
  dailyStandardSunWed: number; // e.g. 9.0
  dailyStandardThu: number; // e.g. 8.5
  overtimeEligible: boolean;
  hourlyRate?: number | null; // ערך שעה ב-₪ (לשעתיים או לחודשיים עם שעות נוספות)
  breakDeductionEnabled?: boolean; // החלת כללי קיזוז הפסקה (מרכב"ה / ספקים)
  breakThresholdHours?: number; // סף שעות לתחילת קיזוז (ברירת מחדל: 6)
  breakDurationMinutes?: number; // משך הפסקת חובה בדקות (ברירת מחדל: 30)
  breakSplitMode?: BreakSplitMode; // התנהגות בדיווח מפוצל (ברירת מחדל: complement)
  breakPayBasis?: BreakPayBasis; // בסיס שעות לתשלום/ש"נ (actual = ללא קיזוז, net = אחרי קיזוז)
  notes?: string;
}

/** Diagnostics about the whole journal, shown after sync. */
export interface JournalInfo {
  tabs: string[];
  totalRecords: number;
  firstDate: string; // ISO
  lastDate: string; // ISO
}

export interface MonthData {
  records: DayRecord[];
  summary: MonthSummary;
  mode: "live" | "mock";
  info: JournalInfo;
}

export type MissingReportType = "full" | "missing_entry" | "missing_exit";

export interface MissingReportItem {
  date: string; // ISO yyyy-mm-dd
  dateDisplay: string; // dd/mm/yyyy
  dayName: string; // יום חמישי...
  year: number;
  month: number;
  dailyStandard: number;
  notes?: string;
  uniqueNotes?: string;
  classification?: string;
  entry?: string;
  exit?: string;
  missingType?: MissingReportType;
}

export interface MissingReportsResponse {
  count: number;
  breakdown?: {
    full: number;
    missingEntry: number;
    missingExit: number;
  };
  missing: MissingReportItem[];
}

/** Reserve-duty aggregation for the drill-down chart. */
export interface ReserveBucket {
  /** Year (years view) or month 1-12 (months view). */
  key: number;
  tzav8: number; // ימי מילואים בצו 8
  regular: number; // ימי מילואים רגילים
}

export interface ReserveSummary {
  years: ReserveBucket[];
  /** key = year, value = 12 monthly buckets (only months with data). */
  months: Record<string, ReserveBucket[]>;
}

/** Overtime aggregation for the drill-down chart (Year -> Month -> Week/Days). */
export interface OvertimeBucket {
  key: number;
  ot125: number;
  ot150: number;
  total: number;
}

export interface OvertimeDayBucket {
  date: string; // "2026-10-18"
  dayOfMonth: number; // 18
  dayOfWeek: number; // 0..6
  dayName: string; // "יום א׳"
  weekNumber: number; // 1..5
  weekLabel: string; // "שבוע 4 (18/10 - 24/10)"
  ot125: number;
  ot150: number;
  total: number;
  isWeekend: boolean;
}

export interface OvertimeSummary {
  years: OvertimeBucket[];
  months: Record<string, OvertimeBucket[]>; // key: year string, array of 12 months
  days: Record<string, OvertimeDayBucket[]>; // key: "year-month" (e.g. "2026-10")
}

/** Payload written back to the sheet (raw fields only — formulas do the rest). */
export interface ReportInput {
  date: string; // ISO yyyy-mm-dd
  entry?: string; // HH:mm
  exit?: string; // HH:mm
  shifts?: ReportShift[]; // מקטעי עבודה מפוצלים באותו יום
  classification: string;
  vacationDays?: number;
  reserveDays?: number;
  sickDays?: number;
  notes?: string;
  uniqueNotes?: string;
  orderType?: string;
}

export interface VacationAdjustment {
  id: string;
  effectiveMonth: string; // "YYYY-MM" — נכון לתחילת החודש
  unit: "days" | "hours";
  inputValue: number; // הערך כפי שהוזן (ימים או שעות)
  hoursPerDay: number; // מקדם המרה (למשל 9.0 שעות ליום)
  balanceDays: number; // היתרה המנורמלת בימים נכון לתחילת החודש
  reason?: string; // למשל: "יתרת פתיחה" / "המרת חופשה לכסף"
}

export interface StandardSettings {
  annualVacationQuota: number; // ימים בשנה
  /** key = year, value = 12 monthly standard work-day counts (Jan..Dec) */
  years: Record<string, number[]>;
  vacationAdjustments?: VacationAdjustment[];
}

export const CLASSIFICATIONS = [
  "עבודה",
  "חופש",
  "מחלה",
  "מילואים",
  "חג",
  "ערב חג",
  "סופ\"ש",
  "עבודה במילואים",
] as const;

export const HEBREW_MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
] as const;

export const HEBREW_DAYS = [
  "ראשון",
  "שני",
  "שלישי",
  "רביעי",
  "חמישי",
  "שישי",
  "שבת",
] as const;