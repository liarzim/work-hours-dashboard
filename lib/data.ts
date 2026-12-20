import "server-only";
import type {
  DayRecord,
  EmploymentTerm,
  MonthData,
  ReportInput,
  ReserveBucket,
  ReserveSummary,
  StandardSettings,
  VacationAdjustment,
  MissingReportItem,
  MissingReportsResponse,
  MissingReportType,
  OvertimeBucket,
  OvertimeDayBucket,
  OvertimeSummary,
} from "./types";
import { HEBREW_DAYS } from "./types";
import { computeMonthSummary } from "./calc";
import * as mock from "./mock";
import { currentMode } from "./config";
import { createSupabaseServerClient } from "./supabase/server";
import { deriveDayRecord, sanitizeRawReport } from "./derive";
import { daysInMonth, isoToDdmmyyyy, todayIso, getDayOfWeekFromIso } from "./date";
import { DEFAULT_HOLIDAYS_LIST, DEFAULT_HOLIDAY_DATES } from "./holidays";
export { DEFAULT_HOLIDAYS_LIST, DEFAULT_HOLIDAY_DATES };

export const DEFAULT_EMPLOYMENT_TERM: EmploymentTerm = {
  id: "default",
  name: "חודשי עם שעות נוספות (ברירת מחדל)",
  employmentType: "monthly_overtime",
  startDate: "2019-01-01",
  endDate: null,
  jobScopePct: 100,
  dailyStandardSunWed: 9.0,
  dailyStandardThu: 8.5,
  overtimeEligible: true,
  hourlyRate: null,
  notes: "",
};

const MERKAVA_META_REGEX = /\s*\[MERKAVA:(\{.*?\})\]\s*$/;

function decodeTermBreakMeta(rawNotes?: string | null): {
  cleanNotes: string;
  breakDeductionEnabled?: boolean;
  breakThresholdHours?: number;
  breakDurationMinutes?: number;
  breakSplitMode?: EmploymentTerm["breakSplitMode"];
  breakPayBasis?: EmploymentTerm["breakPayBasis"];
} {
  const text = rawNotes || "";
  const match = text.match(MERKAVA_META_REGEX);
  if (!match) return { cleanNotes: text };
  try {
    const parsed = JSON.parse(match[1]);
    return {
      cleanNotes: text.replace(MERKAVA_META_REGEX, "").trim(),
      breakDeductionEnabled: Boolean(parsed.e),
      breakThresholdHours: parsed.t != null ? Number(parsed.t) : 6,
      breakDurationMinutes: parsed.d != null ? Number(parsed.d) : 30,
      breakSplitMode: parsed.s || "complement",
      breakPayBasis: parsed.p || "actual",
    };
  } catch {
    return { cleanNotes: text };
  }
}

function encodeTermBreakMeta(term: EmploymentTerm): string | null {
  const baseNotes = (term.notes || "").replace(MERKAVA_META_REGEX, "").trim();
  if (!term.breakDeductionEnabled) {
    return baseNotes || null;
  }
  const meta = JSON.stringify({
    e: 1,
    t: term.breakThresholdHours ?? 6,
    d: term.breakDurationMinutes ?? 30,
    s: term.breakSplitMode ?? "complement",
    p: term.breakPayBasis ?? "actual",
  });
  return baseNotes ? `${baseNotes} [MERKAVA:${meta}]` : `[MERKAVA:${meta}]`;
}

export function mapDbTermToEmploymentTerm(row: any): EmploymentTerm {
  const meta = decodeTermBreakMeta(row.notes);
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name ?? "תנאי העסקה",
    employmentType: row.employment_type ?? "monthly_overtime",
    startDate: row.start_date,
    endDate: row.end_date || null,
    jobScopePct: Number(row.job_scope_pct ?? 100),
    dailyStandardSunWed: Number(row.daily_standard_sun_wed ?? 9.0),
    dailyStandardThu: Number(row.daily_standard_thu ?? 8.5),
    overtimeEligible: Boolean(row.overtime_eligible ?? true),
    hourlyRate: row.hourly_rate != null ? Number(row.hourly_rate) : null,
    breakDeductionEnabled: meta.breakDeductionEnabled ?? false,
    breakThresholdHours: meta.breakThresholdHours ?? 6,
    breakDurationMinutes: meta.breakDurationMinutes ?? 30,
    breakSplitMode: meta.breakSplitMode ?? "complement",
    breakPayBasis: meta.breakPayBasis ?? "actual",
    notes: meta.cleanNotes,
  };
}

export function findActiveTermForDate(terms: EmploymentTerm[], dateIso: string): EmploymentTerm {
  if (!terms || terms.length === 0) return DEFAULT_EMPLOYMENT_TERM;
  const cleanDate = (dateIso || "").slice(0, 10);
  // Look for term active on this date, matching from most recent startDate
  for (let i = terms.length - 1; i >= 0; i--) {
    const t = terms[i];
    const tStart = (t.startDate || "").slice(0, 10);
    const tEnd = t.endDate ? t.endDate.slice(0, 10) : null;
    if (tStart <= cleanDate) {
      if (!tEnd || tEnd >= cleanDate) {
        return t;
      }
    }
  }
  // If date is beyond latest term, use the latest term (or terms[0] if before all)
  return terms[terms.length - 1] || terms[0] || DEFAULT_EMPLOYMENT_TERM;
}

export function findActiveTermForMonth(terms: EmploymentTerm[], year: number, month: number): EmploymentTerm {
  const monthMidDate = `${year}-${String(month).padStart(2, "0")}-15`;
  return findActiveTermForDate(terms, monthMidDate);
}

/**
 * Retrieve the authenticated user from Supabase.
 * Throws an error if not logged in.
 */
async function getAuthenticatedUser() {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new Error("משתמש לא מחובר");
  }
  return user;
}

export { currentMode };

export async function getMonthData(
  year: number,
  month: number,
  force = false
): Promise<MonthData> {
  const mode = currentMode();
  if (mode === "mock") {
    const records = mock.mockReadMonth(year, month);
    const settings = mock.mockReadSettings();
    const standardDays =
      settings.years[String(year)]?.[month - 1] || fallbackStandardDays(records);
    const summary = computeMonthSummary(year, month, records, standardDays);
    const all = mock.mockAllRecords();
    const info = {
      tabs: ["mock"],
      totalRecords: all.length,
      firstDate: all[0]?.date ?? "",
      lastDate: all[all.length - 1]?.date ?? "",
    };
    return { records, summary, mode: "mock", info };
  }

  // Live Supabase Mode - Fetch user once
  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const lastDay = daysInMonth(year, month);
  const startDateYtd = `${year}-01-01`;
  const endDateMonth = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  const endDateYear = `${year}-12-31`;

  // 1. Prepare parallel query promises
  const profilePromise = supabase
    .from("profiles")
    .select("annual_vacation_quota")
    .eq("id", userId)
    .single();

  const standardsPromise = supabase
    .from("workday_standards")
    .select("*")
    .eq("user_id", userId);

  const reportsPromise = supabase
    .from("reports")
    .select("*")
    .eq("user_id", userId)
    .gte("date", startDateYtd)
    .lte("date", endDateYear)
    .order("date", { ascending: true });

  const priorVacationsPromise = supabase
    .from("reports")
    .select("vacation_days, date")
    .eq("user_id", userId)
    .lt("date", startDateYtd)
    .gt("vacation_days", 0);

  const countPromise = supabase
    .from("reports")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);

  const firstReportPromise = supabase
    .from("reports")
    .select("date")
    .eq("user_id", userId)
    .order("date", { ascending: true })
    .limit(1);

  const lastReportPromise = supabase
    .from("reports")
    .select("date")
    .eq("user_id", userId)
    .order("date", { ascending: false })
    .limit(1);

  const termsPromise = Promise.resolve(
    supabase
      .from("employment_terms")
      .select("*")
      .eq("user_id", userId)
      .order("start_date", { ascending: true })
  )
    .then((res: any) => (res?.error ? { data: [] } : res))
    .catch(() => ({ data: [] }));

  // 2. Fetch all data concurrently in parallel
  const [
    profileRes,
    standardsRes,
    reportsRes,
    countRes,
    firstReportRes,
    lastReportRes,
    priorVacationsRes,
    termsRes
  ] = await Promise.all([
    profilePromise,
    standardsPromise,
    reportsPromise,
    countPromise,
    firstReportPromise,
    lastReportPromise,
    priorVacationsPromise,
    termsPromise
  ]);

  if (reportsRes.error) throw new Error("שגיאה בטעינת הדיווחים מהמסד");

  const terms: EmploymentTerm[] = (termsRes?.data && termsRes.data.length > 0)
    ? termsRes.data.map(mapDbTermToEmploymentTerm)
    : [DEFAULT_EMPLOYMENT_TERM];

  const annualVacationQuota = profileRes.data?.annual_vacation_quota ?? 22.0;

  // Calculate firstYear and firstMonth from database
  const firstReportDate = firstReportRes.data?.[0]?.date ?? "";
  const firstYear = firstReportDate ? parseInt(firstReportDate.slice(0, 4), 10) : year;
  const firstMonth = firstReportDate ? parseInt(firstReportDate.slice(5, 7), 10) : 1;

  // Calculate vacation days used in all years strictly prior to current year
  let usedBeforeSelectedYear = 0;
  const priorVacations = priorVacationsRes.data || [];
  if (firstReportDate && firstYear < year) {
    for (const r of priorVacations) {
      usedBeforeSelectedYear += Number(r.vacation_days || 0);
    }
  }

  // Monthly accrual rate (e.g. 1.75 days per month)
  const monthlyAccrualRate = annualVacationQuota / 12;

  // Read vacation balance checkpoints (opening balance / cash-out resets) from auth user_metadata
  const rawAdjustments = Array.isArray(user.user_metadata?.vacation_adjustments)
    ? (user.user_metadata.vacation_adjustments as VacationAdjustment[])
    : [];
  const sortedAdjustments = [...rawAdjustments]
    .filter((a) => a && typeof a.effectiveMonth === "string" && /^\d{4}-\d{2}$/.test(a.effectiveMonth))
    .sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));

  const viewedMonthIso = `${year}-${String(month).padStart(2, "0")}`;
  let activeAdj: VacationAdjustment | null = null;
  for (const adj of sortedAdjustments) {
    if (adj.effectiveMonth <= viewedMonthIso) {
      activeAdj = adj;
    }
  }

  let effectiveAccumulatedQuota = 0;
  let adjStartDate = "";
  let adjUsedBeforeYear = 0;

  if (activeAdj) {
    const [adjY, adjM] = activeAdj.effectiveMonth.split("-").map(Number);
    const monthsAfterAdj = (year - adjY) * 12 + (month - adjM);
    effectiveAccumulatedQuota = activeAdj.balanceDays + monthsAfterAdj * monthlyAccrualRate;
    adjStartDate = `${activeAdj.effectiveMonth}-01`;
    if (adjY < year) {
      for (const r of priorVacations) {
        const d = (r.date || "").slice(0, 10);
        if (d >= adjStartDate) {
          adjUsedBeforeYear += Number(r.vacation_days || 0);
        }
      }
    }
  } else {
    // Total months elapsed since starting of data to the currently viewed month inclusive
    const elapsedMonths = (year - firstYear) * 12 + (month - firstMonth) + 1;
    effectiveAccumulatedQuota = elapsedMonths * monthlyAccrualRate;
  }

  // Process standards to find standardDays
  const years: Record<string, number[]> = {};
  if (standardsRes.data && standardsRes.data.length > 0) {
    for (const s of standardsRes.data) {
      years[String(s.year)] = [
        s.m1, s.m2, s.m3, s.m4, s.m5, s.m6,
        s.m7, s.m8, s.m9, s.m10, s.m11, s.m12
      ];
    }
  }
  const standardDays = years[String(year)]?.[month - 1] || defaultStandardDays(year, month);

  // 3. Build YTD vacation days mapping
  const vacationDaysMap = new Map<string, number>();
  const reportsMap = new Map<string, any>();
  const dbReports = reportsRes.data;
  if (dbReports) {
    for (const r of dbReports) {
      const cleanDate = r.date.slice(0, 10);
      vacationDaysMap.set(cleanDate, Number(r.vacation_days || 0));
      // Only keep records of the specific month in reportsMap
      if (cleanDate.startsWith(`${year}-${String(month).padStart(2, "0")}`)) {
        const existing = reportsMap.get(cleanDate);
        if (!existing || (existing.date?.includes("T") && ! r.date?.includes("T"))) {
          reportsMap.set(cleanDate, { ...r, date: cleanDate });
        }
      }
    }
  }

  // Calculate YTD running sum for every single day in the month (DST-immune calendar loop)
  let runningSum = 0;
  let adjRunningSum = 0;
  const ytdUsedMap = new Map<string, number>();
  const adjUsedMap = new Map<string, number>();

  for (let m = 1; m <= month; m++) {
    const maxD = m === month ? lastDay : daysInMonth(year, m);
    for (let d = 1; d <= maxD; d++) {
      const iso = `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const vDays = vacationDaysMap.get(iso) ?? 0;
      runningSum += vDays;
      ytdUsedMap.set(iso, runningSum);
      if (activeAdj && iso >= adjStartDate) {
        adjRunningSum += vDays;
      }
      adjUsedMap.set(iso, adjRunningSum);
    }
  }

  // Calculate total vacation used for the entire year (including future months)
  let totalVacationUsedAllYear = runningSum;
  for (let m = month; m <= 12; m++) {
    const startD = m === month ? lastDay + 1 : 1;
    const maxD = daysInMonth(year, m);
    for (let d = startD; d <= maxD; d++) {
      const iso = `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      totalVacationUsedAllYear += vacationDaysMap.get(iso) ?? 0;
    }
  }

  // 4. Generate fully populated list of DayRecord for the selected month
  const records: DayRecord[] = [];
  const rowsToHeal: { id: string; classification: string; notes: string | null }[] = [];

  for (let d = 1; d <= lastDay; d++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    let dbRow = reportsMap.get(iso);
    const ytdUsed = ytdUsedMap.get(iso) ?? 0;
    const adjUsed = adjUsedMap.get(iso) ?? 0;

    // Total used since starting of data (or since active adjustment checkpoint) up to this day
    const totalUsedForCalc = activeAdj ? adjUsedBeforeYear + adjUsed : usedBeforeSelectedYear + ytdUsed;
    const activeTermForDay = findActiveTermForDate(terms, iso);

    const dow = getDayOfWeekFromIso(iso);
    const isWeekend = dow === 5 || dow === 6;
    const holiday = DEFAULT_HOLIDAYS_LIST.find((h) => h.date === iso);

    if (dbRow) {
      const origClass = dbRow.classification ?? "";
      dbRow = sanitizeRawReport(dbRow);
      if (dbRow.id && origClass !== dbRow.classification) {
        rowsToHeal.push({
          id: dbRow.id,
          classification: dbRow.classification,
          notes: dbRow.notes ?? null,
        });
      }
      records.push(deriveDayRecord(dbRow, effectiveAccumulatedQuota, totalUsedForCalc, month, activeTermForDay));
    } else {
      let autoClassification = "";
      let autoNotes: string | null = null;
      if (holiday) {
        autoClassification = holiday.category;
        autoNotes = holiday.name;
      } else if (isWeekend) {
        autoClassification = 'סופ"ש';
      } else {
        autoClassification = "";
      }

      const defaultRaw = {
        date: iso,
        entry: null,
        exit: null,
        vacation_days: 0,
        sick_days: 0,
        reserve_days: 0,
        classification: autoClassification,
        notes: autoNotes,
        unique_notes: null,
        order_type: null,
      };
      records.push(deriveDayRecord(defaultRaw, effectiveAccumulatedQuota, totalUsedForCalc, month, activeTermForDay));
    }
  }

  if (rowsToHeal.length > 0) {
    Promise.all(
      rowsToHeal.map((item) =>
        supabase
          .from("reports")
          .update({ classification: item.classification, notes: item.notes })
          .eq("id", item.id)
          .eq("user_id", userId)
      )
    ).catch((err) => console.warn("Background classification heal warning:", err));
  }

  const activeMonthTerm = findActiveTermForMonth(terms, year, month);
  const summary = computeMonthSummary(year, month, records, standardDays, [5, 6], activeMonthTerm);
  summary.annualVacationQuota = annualVacationQuota;
  summary.activeVacationAdjustment = activeAdj;

  // Year-end estimate calculation (honors latest adjustment up to Dec of the viewed year)
  const yearEndMonthIso = `${year}-12`;
  let yearEndAdj: VacationAdjustment | null = null;
  for (const adj of sortedAdjustments) {
    if (adj.effectiveMonth <= yearEndMonthIso) {
      yearEndAdj = adj;
    }
  }
  if (yearEndAdj) {
    const [yAdjY, yAdjM] = yearEndAdj.effectiveMonth.split("-").map(Number);
    const monthsAfterAdjYearEnd = (year - yAdjY) * 12 + (12 - yAdjM);
    const yAdjStart = `${yearEndAdj.effectiveMonth}-01`;
    let usedFromAdjToYearEnd = 0;
    if (yAdjY < year) {
      for (const r of priorVacations) {
        const d = (r.date || "").slice(0, 10);
        if (d >= yAdjStart) usedFromAdjToYearEnd += Number(r.vacation_days || 0);
      }
    }
    vacationDaysMap.forEach((vDays, iso) => {
      if (iso >= yAdjStart) usedFromAdjToYearEnd += vDays;
    });
    const yearEndQuota = yearEndAdj.balanceDays + monthsAfterAdjYearEnd * monthlyAccrualRate;
    summary.estimatedVacationBalanceYearEnd = Math.round((yearEndQuota - usedFromAdjToYearEnd) * 10) / 10;
  } else {
    const elapsedMonthsYearEnd = (year - firstYear) * 12 + (12 - firstMonth) + 1;
    const totalAccumulatedQuotaYearEnd = elapsedMonthsYearEnd * monthlyAccrualRate;
    const totalUsedYearEnd = usedBeforeSelectedYear + totalVacationUsedAllYear;
    summary.estimatedVacationBalanceYearEnd = Math.round((totalAccumulatedQuotaYearEnd - totalUsedYearEnd) * 10) / 10;
  }

  const count = countRes.count ?? countRes.data?.length ?? 0;
  const firstDate = firstReportRes.data?.[0]?.date ?? "";
  const lastDate = lastReportRes.data?.[0]?.date ?? "";

  const info = {
    tabs: ["database"],
    totalRecords: count,
    firstDate,
    lastDate,
  };

  return { records, summary, mode: "live", info };
}

function fallbackStandardDays(records: DayRecord[]): number {
  return records.filter((r) => r.dailyStandard > 0).length;
}

function defaultStandardDays(year: number, month: number): number {
  let count = 0;
  const days = daysInMonth(year, month);
  for (let d = 1; d <= days; d++) {
    const dow = new Date(year, month - 1, d, 12, 0, 0).getDay();
    if (dow !== 5 && dow !== 6) count++;
  }
  return count;
}

export async function getReserveSummary(force = false): Promise<ReserveSummary> {
  const mode = currentMode();
  let all: { date: string; reserve_days: number; notes: string | null; order_type: string | null }[] = [];

  if (mode === "mock") {
    all = mock.mockAllRecords()
      .filter((r) => r.reserveDays > 0)
      .map((r) => ({
        date: r.date,
        reserve_days: r.reserveDays,
        notes: r.notes || null,
        order_type: r.orderType || null,
      }));
  } else {
    const user = await getAuthenticatedUser();
    const userId = user.id;
    const supabase = createSupabaseServerClient();

    const { data: dbData, error } = await supabase
      .from("reports")
      .select("date, reserve_days, notes, order_type")
      .eq("user_id", userId)
      .gt("reserve_days", 0)
      .order("date", { ascending: true })
      .range(0, 4999);

    if (error) throw new Error("שגיאה באחזור נתוני מילואים");
    all = dbData || [];
  }

  const perYear = new Map<number, ReserveBucket>();
  const perMonth = new Map<number, Map<number, ReserveBucket>>();

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const isTzav8 = (notes: string) => /צו\s*8/.test(notes ?? "");

  for (const r of all || []) {
    const year = parseInt(r.date.slice(0, 4), 10);
    const month = parseInt(r.date.slice(5, 7), 10);
    const tzav8 = isTzav8(r.notes || "") || r.order_type === "צו 8";
    const days = Number(r.reserve_days || 0);

    let y = perYear.get(year);
    if (!y) perYear.set(year, (y = { key: year, tzav8: 0, regular: 0 }));
    if (tzav8) y.tzav8 = round2(y.tzav8 + days);
    else y.regular = round2(y.regular + days);

    let ms = perMonth.get(year);
    if (!ms) perMonth.set(year, (ms = new Map()));
    let m = ms.get(month);
    if (!m) ms.set(month, (m = { key: month, tzav8: 0, regular: 0 }));
    if (tzav8) m.tzav8 = round2(m.tzav8 + days);
    else m.regular = round2(m.regular + days);
  }

  const years = Array.from(perYear.values()).sort((a, b) => a.key - b.key);
  const months: Record<string, ReserveBucket[]> = {};
  perMonth.forEach((ms, year) => {
    months[String(year)] = Array.from(ms.values()).sort((a, b) => a.key - b.key);
  });

  return { years, months };
}

export async function getOvertimeSummary(force = false): Promise<OvertimeSummary> {
  const mode = currentMode();
  let records: DayRecord[] = [];

  if (mode === "mock") {
    records = mock.mockAllRecords();
  } else {
    const user = await getAuthenticatedUser();
    const userId = user.id;
    const supabase = createSupabaseServerClient();
    const terms = await getEmploymentTerms();

    // PostgREST limits single requests to 1000 rows (PGRST_MAX_ROWS).
    // Fetch all records in parallel chunks of 1000 to avoid sequential latency and pagination cutoffs.
    const CHUNK_SIZE = 1000;
    const offsets = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000];
    const chunkPromises = offsets.map((from) =>
      supabase
        .from("reports")
        .select("date, entry, exit, shifts, classification")
        .eq("user_id", userId)
        .order("date", { ascending: true })
        .range(from, from + CHUNK_SIZE - 1)
    );

    const chunkResults = await Promise.all(chunkPromises);
    const allDbData: any[] = [];
    for (const res of chunkResults) {
      if (res.error) {
        console.error("Error fetching overtime reports chunk:", res.error);
        throw new Error("שגיאה באחזור נתוני שעות נוספות");
      }
      if (res.data && res.data.length > 0) {
        allDbData.push(...res.data);
      }
    }

    // Deduplicate reports by cleanDate (YYYY-MM-DD), prioritizing records with reported hours
    const dedupedMap = new Map<string, any>();
    for (const r of allDbData) {
      const cleanDate = (r.date || "").slice(0, 10);
      if (!cleanDate) continue;
      const existing = dedupedMap.get(cleanDate);
      if (!existing) {
        dedupedMap.set(cleanDate, { ...r, date: cleanDate });
      } else {
        const hasHours = (row: any) =>
          Boolean(row.entry || row.exit || (Array.isArray(row.shifts) && row.shifts.length > 0));
        if (!hasHours(existing) && hasHours(r)) {
          dedupedMap.set(cleanDate, { ...r, date: cleanDate });
        } else if (existing.date?.includes("T") && !r.date?.includes("T")) {
          dedupedMap.set(cleanDate, { ...r, date: cleanDate });
        }
      }
    }

    dedupedMap.forEach((r, cleanDate) => {
      const month = parseInt(cleanDate.slice(5, 7), 10);
      const term = findActiveTermForDate(terms, cleanDate);
      records.push(deriveDayRecord(r, 0, 0, month, term));
    });
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  const perYear = new Map<number, OvertimeBucket>();
  const perMonth = new Map<number, Map<number, OvertimeBucket>>();
  const recMap = new Map<string, DayRecord>();

  for (const r of records) {
    const cleanDate = (r.date || "").slice(0, 10);
    recMap.set(cleanDate, r);
    let ot125 = r.overtime125Decimal || 0;
    let ot150 = r.overtime150Decimal || 0;
    if (ot125 === 0 && ot150 === 0 && (r.overtimeDecimal || 0) > 0) {
      ot125 = Math.min(r.overtimeDecimal, 2.0);
      ot150 = Math.max(0, Math.round((r.overtimeDecimal - 2.0) * 100) / 100);
    }
    const year = parseInt(cleanDate.slice(0, 4), 10);
    const month = parseInt(cleanDate.slice(5, 7), 10);

    let y = perYear.get(year);
    if (!y) perYear.set(year, (y = { key: year, ot125: 0, ot150: 0, total: 0 }));
    y.ot125 = round2(y.ot125 + ot125);
    y.ot150 = round2(y.ot150 + ot150);
    y.total = round2(y.ot125 + y.ot150);

    let ms = perMonth.get(year);
    if (!ms) perMonth.set(year, (ms = new Map()));
    let m = ms.get(month);
    if (!m) ms.set(month, (m = { key: month, ot125: 0, ot150: 0, total: 0 }));
    m.ot125 = round2(m.ot125 + ot125);
    m.ot150 = round2(m.ot150 + ot150);
    m.total = round2(m.ot125 + m.ot150);
  }

  const currentY = new Date().getFullYear();
  if (!perYear.has(currentY)) {
    perYear.set(currentY, { key: currentY, ot125: 0, ot150: 0, total: 0 });
  }

  const years = Array.from(perYear.values()).sort((a, b) => b.key - a.key);

  const months: Record<string, OvertimeBucket[]> = {};
  perMonth.forEach((ms, y) => {
    const mList: OvertimeBucket[] = [];
    for (let m = 1; m <= 12; m++) {
      const bucket = ms.get(m) || { key: m, ot125: 0, ot150: 0, total: 0 };
      mList.push(bucket);
    }
    months[String(y)] = mList;
  });

  for (const y of years) {
    if (!months[String(y.key)]) {
      const mList: OvertimeBucket[] = [];
      for (let m = 1; m <= 12; m++) {
        mList.push({ key: m, ot125: 0, ot150: 0, total: 0 });
      }
      months[String(y.key)] = mList;
    }
  }

  const days: Record<string, OvertimeDayBucket[]> = {};
  for (const y of years) {
    for (let m = 1; m <= 12; m++) {
      const monthKey = `${y.key}-${m}`;
      const numDays = daysInMonth(y.key, m);
      const dayList: OvertimeDayBucket[] = [];

      let currentWeek = 1;
      const weekRanges = new Map<number, { start: number; end: number }>();

      for (let d = 1; d <= numDays; d++) {
        const dateIso = `${y.key}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const dow = getDayOfWeekFromIso(dateIso);
        if (d > 1 && dow === 0) {
          currentWeek++;
        }

        const range = weekRanges.get(currentWeek) || { start: d, end: d };
        range.end = d;
        weekRanges.set(currentWeek, range);

        const rec = recMap.get(dateIso);
        let ot125 = rec?.overtime125Decimal || 0;
        let ot150 = rec?.overtime150Decimal || 0;
        const recOt = rec?.overtimeDecimal || 0;
        if (ot125 === 0 && ot150 === 0 && recOt > 0) {
          ot125 = Math.min(recOt, 2.0);
          ot150 = Math.max(0, Math.round((recOt - 2.0) * 100) / 100);
        }
        const total = round2(ot125 + ot150);

        dayList.push({
          date: dateIso,
          dayOfMonth: d,
          dayOfWeek: dow,
          dayName: HEBREW_DAYS[dow],
          weekNumber: currentWeek,
          weekLabel: "",
          ot125,
          ot150,
          total,
          isWeekend: dow === 5 || dow === 6,
        });
      }

      const weekTotals = new Map<number, number>();
      for (const item of dayList) {
        const prev = weekTotals.get(item.weekNumber) || 0;
        weekTotals.set(item.weekNumber, round2(prev + item.total));
      }

      for (const item of dayList) {
        const r = weekRanges.get(item.weekNumber);
        if (r) {
          const sDay = String(r.start).padStart(2, "0");
          const eDay = String(r.end).padStart(2, "0");
          const mm = String(m).padStart(2, "0");
          const wTotal = weekTotals.get(item.weekNumber) || 0;
          const totalStr = wTotal > 0 ? ` · ${wTotal} שעות` : "";
          item.weekLabel = `שבוע ${item.weekNumber} (${sDay}/${mm} - ${eDay}/${mm}${totalStr})`;
        }
      }

      days[monthKey] = dayList;
    }
  }

  return { years, months, days };
}

export async function saveReport(input: ReportInput): Promise<DayRecord | null> {
  const mode = currentMode();
  if (mode === "mock") return mock.mockWriteReport(input);

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const isAbsence = input.classification !== "עבודה" && input.classification !== "עבודה במילואים";
  const notesText = input.notes || "";
  const hasReserve = input.classification === "מילואים" || input.classification === "עבודה במילואים" || (input.reserveDays ?? 0) > 0;
  const orderType = hasReserve
    ? (input.orderType || (/צו\s*8/.test(notesText) ? "צו 8" : "מילואים רגילים"))
    : null;

  // Cleanup any legacy timestamp-formatted rows for this date to prevent duplicates/ghost data
  try {
    await supabase
      .from("reports")
      .delete()
      .eq("user_id", userId)
      .neq("date", input.date)
      .ilike("date", `${input.date}%`);
  } catch (cleanErr) {
    console.warn("Legacy timestamp cleanup warning:", cleanErr);
  }

  const { data, error } = await supabase
    .from("reports")
    .upsert(
      {
        user_id: userId,
        date: input.date,
        entry: isAbsence ? null : (input.entry || null),
        exit: isAbsence ? null : (input.exit || null),
        shifts: isAbsence ? [] : (input.shifts || []),
        vacation_days: input.vacationDays ?? 0,
        sick_days: input.sickDays ?? 0,
        reserve_days: input.reserveDays ?? 0,
        classification: input.classification,
        notes: input.notes || null,
        unique_notes: input.uniqueNotes || null,
        order_type: orderType,
      },
      { onConflict: "user_id, date" }
    )
    .select()
    .single();

  if (error) throw new Error(error.message || "שגיאה בעדכון הנתונים במסד");

  // Re-fetch to return fully derived record
  const [y, m, d] = input.date.split("-").map(Number);
  const monthData = await getMonthData(y, m);
  return monthData.records.find((r) => r.date === input.date) || null;
}

/** Clear reported work hours (entry, exit, shifts) for a single date while preserving absences/notes. */
export async function deleteReportHours(date: string): Promise<DayRecord | null> {
  const mode = currentMode();
  if (mode === "mock") {
    return mock.mockWriteReport({
      date,
      entry: "",
      exit: "",
      shifts: [],
      classification: "",
      vacationDays: 0,
      sickDays: 0,
      reserveDays: 0,
    });
  }

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const { data: existing, error: fetchError } = await supabase
    .from("reports")
    .select("*")
    .eq("user_id", userId)
    .eq("date", date)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message || "שגיאה בטעינת הדיווח למחיקה");

  if (existing) {
    const hasAbsence =
      Number(existing.vacation_days || 0) > 0 ||
      Number(existing.sick_days || 0) > 0 ||
      Number(existing.reserve_days || 0) > 0;
    const rawClass = String(existing.classification || "").trim();
    const nextClass = rawClass === "עבודה" && !hasAbsence ? "" : rawClass;

    const { error: updateError } = await supabase
      .from("reports")
      .update({
        entry: null,
        exit: null,
        shifts: [],
        classification: nextClass,
      })
      .eq("user_id", userId)
      .eq("date", date);

    if (updateError) throw new Error(updateError.message || "שגיאה במחיקת השעות");
  }

  const [y, m] = date.split("-").map(Number);
  const monthData = await getMonthData(y, m);
  return monthData.records.find((r) => r.date === date) || null;
}

export async function saveReportsBatch(
  dates: string[],
  updates: Partial<ReportInput>,
  fieldsToUpdate: string[]
): Promise<void> {
  const mode = currentMode();
  if (mode === "mock") {
    mock.mockWriteReportsBatch(dates, updates, fieldsToUpdate);
    return;
  }

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  // Load existing records from db
  const { data: dbReports, error: fetchError } = await supabase
    .from("reports")
    .select("*")
    .eq("user_id", userId)
    .in("date", dates);

  if (fetchError) throw new Error("שגיאה באחזור רשומות מהמסד");

  const reportsMap = new Map<string, any>();
  if (dbReports) {
    for (const r of dbReports) {
      const cleanDate = r.date.slice(0, 10);
      reportsMap.set(cleanDate, { ...r, date: cleanDate });
    }
  }

  const fieldsSet = new Set(fieldsToUpdate);
  const rows = dates.map((date) => {
    const existing = reportsMap.get(date) || {
      user_id: userId,
      date,
      entry: null,
      exit: null,
      vacation_days: 0,
      sick_days: 0,
      reserve_days: 0,
      classification: "",
      notes: null,
      unique_notes: null,
      order_type: null,
    };

    const row = { ...existing };

    if (fieldsSet.has("classification")) {
      row.classification = updates.classification ?? row.classification;
      const isAbsence = row.classification !== "עבודה" && row.classification !== "עבודה במילואים";
      if (isAbsence) {
        row.entry = null;
        row.exit = null;
      }
    }
    if (fieldsSet.has("entry")) {
      row.entry = updates.entry ?? null;
    }
    if (fieldsSet.has("exit")) {
      row.exit = updates.exit ?? null;
    }
    if (fieldsSet.has("vacationDays")) {
      row.vacation_days = updates.vacationDays ?? 0;
    }
    if (fieldsSet.has("sickDays")) {
      row.sick_days = updates.sickDays ?? 0;
    }
    if (fieldsSet.has("reserveDays")) {
      row.reserve_days = updates.reserveDays ?? 0;
    }
    if (fieldsSet.has("notes")) {
      row.notes = updates.notes || null;
    }
    if (fieldsSet.has("uniqueNotes")) {
      row.unique_notes = updates.uniqueNotes || null;
    }
    
    // Recalculate orderType based on classification/reserve_days rules
    const hasReserve = row.classification === "מילואים" || row.classification === "עבודה במילואים" || row.reserve_days > 0;
    if (fieldsSet.has("orderType")) {
      row.order_type = hasReserve ? (updates.orderType || null) : null;
    } else if (hasReserve && !row.order_type) {
      row.order_type = /צו\s*8/.test(row.notes || "") ? "צו 8" : "מילואים רגילים";
    } else if (!hasReserve) {
      row.order_type = null;
    }

    return row;
  });

  const { error: upsertError } = await supabase
    .from("reports")
    .upsert(rows, { onConflict: "user_id, date" });

  if (upsertError) throw new Error(upsertError.message || "שגיאה בשמירת הדיווחים במסד");
}

export async function getSettings(): Promise<StandardSettings> {
  const mode = currentMode();
  if (mode === "mock") return mock.mockReadSettings();

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const profilePromise = supabase
    .from("profiles")
    .select("annual_vacation_quota")
    .eq("id", userId)
    .single();

  const standardsPromise = supabase
    .from("workday_standards")
    .select("*")
    .eq("user_id", userId);

  const [profileRes, standardsRes] = await Promise.all([profilePromise, standardsPromise]);

  const profile = profileRes.data;
  const standards = standardsRes.data;

  const years: Record<string, number[]> = {};
  if (standards && standards.length > 0) {
    for (const s of standards) {
      years[String(s.year)] = [
        s.m1,
        s.m2,
        s.m3,
        s.m4,
        s.m5,
        s.m6,
        s.m7,
        s.m8,
        s.m9,
        s.m10,
        s.m11,
        s.m12,
      ];
    }
  }

  // Pre-populate defaults for last year, current year, and next year if missing
  const currentYearNum = new Date().getFullYear();
  const defaultYearsList = [currentYearNum - 1, currentYearNum, currentYearNum + 1];
  for (const y of defaultYearsList) {
    const yStr = String(y);
    if (!years[yStr]) {
      years[yStr] = Array.from({ length: 12 }, (_, m) => {
        let count = 0;
        const days = new Date(y, m + 1, 0).getDate();
        for (let d = 1; d <= days; d++) {
          const dow = new Date(y, m, d).getDay();
          if (dow !== 5 && dow !== 6) count++;
        }
        return count;
      });
    }
  }

  const rawAdjustments = Array.isArray(user.user_metadata?.vacation_adjustments)
    ? (user.user_metadata.vacation_adjustments as VacationAdjustment[])
    : [];
  const vacationAdjustments = [...rawAdjustments].sort((a, b) =>
    (b.effectiveMonth || "").localeCompare(a.effectiveMonth || "")
  );

  return {
    annualVacationQuota: profile?.annual_vacation_quota ?? 22.0,
    years,
    vacationAdjustments,
  };
}

export async function saveSettings(s: StandardSettings): Promise<void> {
  const mode = currentMode();
  if (mode === "mock") {
    mock.mockWriteSettings(s);
    return;
  }

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  // 1. Update Profile vacation quota
  const { error: profileError } = await supabase
    .from("profiles")
    .update({ annual_vacation_quota: s.annualVacationQuota })
    .eq("id", userId);

  if (profileError) throw new Error("שגיאה בעדכון מכסת חופשה");

  // 1b. Save vacation balance checkpoints in auth user_metadata (no DB migration required)
  if (s.vacationAdjustments !== undefined) {
    const cleaned = [...s.vacationAdjustments].sort((a, b) =>
      a.effectiveMonth.localeCompare(b.effectiveMonth)
    );
    const { error: metaError } = await supabase.auth.updateUser({
      data: { vacation_adjustments: cleaned },
    });
    if (metaError) {
      throw new Error(metaError.message || "שגיאה בשמירת עדכוני יתרת חופשה");
    }
  }

  // 2. Upsert workday standards for each year
  for (const [yearStr, months] of Object.entries(s.years)) {
    const year = parseInt(yearStr, 10);
    const { error: stdError } = await supabase
      .from("workday_standards")
      .upsert(
        {
          user_id: userId,
          year,
          m1: months[0] ?? 22,
          m2: months[1] ?? 22,
          m3: months[2] ?? 22,
          m4: months[3] ?? 22,
          m5: months[4] ?? 22,
          m6: months[5] ?? 22,
          m7: months[6] ?? 22,
          m8: months[7] ?? 22,
          m9: months[8] ?? 22,
          m10: months[9] ?? 22,
          m11: months[10] ?? 22,
          m12: months[11] ?? 22,
        },
        { onConflict: "user_id, year" }
      );

    if (stdError) throw new Error("שגיאה בעדכון ימי תקן");
  }
}

export async function getEmploymentTerms(): Promise<EmploymentTerm[]> {
  const mode = currentMode();
  if (mode === "mock") return [DEFAULT_EMPLOYMENT_TERM];

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const { data, error } = await supabase
    .from("employment_terms")
    .select("*")
    .eq("user_id", userId)
    .order("start_date", { ascending: true });

  if (error || !data || data.length === 0) {
    return [DEFAULT_EMPLOYMENT_TERM];
  }

  return data.map(mapDbTermToEmploymentTerm);
}

export async function saveEmploymentTerm(term: EmploymentTerm): Promise<EmploymentTerm> {
  const mode = currentMode();
  if (mode === "mock") return term;

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const payload: any = {
    user_id: userId,
    name: term.name || "תנאי העסקה",
    employment_type: term.employmentType,
    start_date: term.startDate,
    end_date: term.endDate || null,
    job_scope_pct: term.jobScopePct ?? 100,
    daily_standard_sun_wed: term.dailyStandardSunWed ?? 9.0,
    daily_standard_thu: term.dailyStandardThu ?? 8.5,
    overtime_eligible: term.overtimeEligible,
    hourly_rate: term.hourlyRate != null && !isNaN(Number(term.hourlyRate)) ? Number(term.hourlyRate) : null,
    notes: encodeTermBreakMeta(term),
    updated_at: new Date().toISOString(),
  };

  if (term.id && term.id !== "default") {
    payload.id = term.id;
  }

  const { data, error } = await supabase
    .from("employment_terms")
    .upsert(payload)
    .select()
    .single();

  if (error) {
    throw new Error(error.message || "שגיאה בשמירת תנאי העסקה");
  }

  return mapDbTermToEmploymentTerm(data);
}

export async function deleteEmploymentTerm(termId: string): Promise<void> {
  const mode = currentMode();
  if (mode === "mock") return;

  const user = await getAuthenticatedUser();
  const userId = user.id;
  const supabase = createSupabaseServerClient();

  const { error } = await supabase
    .from("employment_terms")
    .delete()
    .eq("id", termId)
    .eq("user_id", userId);

  if (error) {
    throw new Error(error.message || "שגיאה במחיקת תנאי העסקה");
  }
}

export async function getMissingReportsList(options?: {
  from?: string;
  to?: string;
  customHolidayDates?: string[];
  customNonWorkingDays?: number[];
}): Promise<MissingReportsResponse> {
  const mode = currentMode();

  // "to" is today (inclusive) so partial reports on today are detected
  const currentToday = todayIso();
  const to = options?.to || currentToday;

  const holidaySet = new Set<string>([
    ...DEFAULT_HOLIDAY_DATES,
    ...(options?.customHolidayDates ?? []),
  ]);
  const nonWorkingDays = options?.customNonWorkingDays ?? [5, 6];

  let from = options?.from;
  let terms: EmploymentTerm[] = [DEFAULT_EMPLOYMENT_TERM];
  const reportsMap = new Map<string, any>();

  if (mode === "mock") {
    if (!from) {
      from = `${new Date().getFullYear() - 1}-01-01`;
    }
    const all = mock.mockAllRecords();
    for (const r of all) {
      if (r.date >= from && r.date <= to) {
        reportsMap.set(r.date, {
          date: r.date,
          entry: r.entry,
          exit: r.exit,
          total_hours_decimal: r.totalHoursDecimal,
          vacation_days: r.vacationDays,
          sick_days: r.sickDays,
          reserve_days: r.reserveDays,
          classification: r.classification,
          notes: r.notes,
          unique_notes: r.uniqueNotes,
        });
      }
    }
  } else {
    const user = await getAuthenticatedUser();
    const userId = user.id;
    const supabase = createSupabaseServerClient();

    // Determine starting date if not provided
    if (!from) {
      const firstReportRes = await supabase
        .from("reports")
        .select("date")
        .eq("user_id", userId)
        .order("date", { ascending: true })
        .limit(1);

      const dbFirstDate = firstReportRes.data?.[0]?.date;
      const minCapDate = `${new Date().getFullYear() - 1}-01-01`; // Look up to 1-2 years back
      if (dbFirstDate) {
        from = dbFirstDate < minCapDate ? minCapDate : dbFirstDate;
      } else {
        from = minCapDate;
      }
    }

    const [reportsRes, termsRes] = await Promise.all([
      supabase
        .from("reports")
        .select("date, entry, exit, vacation_days, sick_days, reserve_days, classification, notes, unique_notes, order_type")
        .eq("user_id", userId)
        .gte("date", from)
        .lte("date", to)
        .order("date", { ascending: true })
        .range(0, 4999),
      supabase
        .from("employment_terms")
        .select("*")
        .eq("user_id", userId)
        .order("start_date", { ascending: true }),
    ]);

    if (reportsRes.error) {
      console.error("Error in getMissingReportsList reports query:", reportsRes.error);
      throw new Error(reportsRes.error.message || "שגיאה בטעינת דיווחים מהמסד");
    }

    if (termsRes?.data && termsRes.data.length > 0) {
      terms = termsRes.data.map(mapDbTermToEmploymentTerm);
    }

    if (reportsRes.data) {
      for (const row of reportsRes.data) {
        const cleanDate = row.date.slice(0, 10);
        const sanitized = sanitizeRawReport({ ...row, date: cleanDate });
        reportsMap.set(cleanDate, sanitized);
      }
    }
  }

  const missing: MissingReportItem[] = [];
  const [startY, startM, startD] = (from || "").split("-").map(Number);
  const [endY, endM, endD] = (to || "").split("-").map(Number);
  // Noon (12:00:00) initialization guarantees full resilience against DST jumps across days
  const curDate = new Date(startY, startM - 1, startD, 12, 0, 0);
  const endDate = new Date(endY, endM - 1, endD, 12, 0, 0);

  while (curDate <= endDate) {
    const y = curDate.getFullYear();
    const m = curDate.getMonth() + 1;
    const d = curDate.getDate();
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dow = curDate.getDay();

    curDate.setDate(curDate.getDate() + 1);

    // Skip weekend / non-working days
    if (nonWorkingDays.includes(dow)) continue;

    // Skip holidays
    if (holidaySet.has(iso)) continue;

    const row = reportsMap.get(iso);
    let rowEntry = "";
    let rowExit = "";

    if (row) {
      rowEntry = (row.entry || "").trim();
      rowExit = (row.exit || "").trim();
      const hasBothHours = Boolean(rowEntry !== "" && rowExit !== "");
      const hasAbsence = Boolean(
        Number(row.vacation_days || 0) > 0 ||
        Number(row.sick_days || 0) > 0 ||
        Number(row.reserve_days || 0) > 0
      );
      const normC = (row.classification || "").replace(/""/g, '"').replace(/^["']|["']$/g, "").trim();
      const isExcused =
        normC === "חופש" ||
        normC === "חופשה" ||
        normC === "מחלה" ||
        normC === "מילואים" ||
        normC === "עבודה במילואים" ||
        normC === "חג" ||
        normC === "ערב חג" ||
        normC === "חול המועד";

      if (hasBothHours || hasAbsence || isExcused) {
        continue;
      }
    }

    // For today: only count as missing IF a partial report exists (entry without exit, or exit without entry)
    if (iso === currentToday && !rowEntry && !rowExit) {
      continue;
    }

    const activeTerm = findActiveTermForDate(terms, iso);
    const dailyStandard = dow === 4 ? activeTerm.dailyStandardThu : activeTerm.dailyStandardSunWed;

    let missingType: MissingReportType = "full";
    if (!rowEntry && rowExit) {
      missingType = "missing_entry";
    } else if (rowEntry && !rowExit) {
      missingType = "missing_exit";
    } else {
      missingType = "full";
    }

    missing.push({
      date: iso,
      dateDisplay: isoToDdmmyyyy(iso),
      dayName: HEBREW_DAYS[dow],
      year: y,
      month: m,
      dailyStandard,
      classification: row?.classification || "",
      notes: row?.notes || "",
      uniqueNotes: row?.unique_notes || "",
      entry: rowEntry || undefined,
      exit: rowExit || undefined,
      missingType,
    });
  }

  // Sort descending: most recent missing days first
  missing.sort((a, b) => b.date.localeCompare(a.date));

  const breakdown = {
    full: missing.filter((m) => m.missingType === "full").length,
    missingEntry: missing.filter((m) => m.missingType === "missing_entry").length,
    missingExit: missing.filter((m) => m.missingType === "missing_exit").length,
  };

  return {
    count: missing.length,
    breakdown,
    missing,
  };
}
