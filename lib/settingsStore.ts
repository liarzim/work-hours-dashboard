"use client";

import { HolidaySetting, DEFAULT_HOLIDAYS } from "./holidays";
export type { HolidaySetting };
export { DEFAULT_HOLIDAYS };

export const DEFAULT_CLASSIFICATIONS = [
  "עבודה",
  "חופש",
  "מחלה",
  "מילואים",
  "חג",
  "ערב חג",
  "סופ\"ש",
  "עבודה במילואים",
];

export const DEFAULT_ORDER_TYPES = [
  "מילואים רגילים",
  "צו 8",
];

export function getClassifications(): string[] {
  if (typeof window === "undefined") return DEFAULT_CLASSIFICATIONS;
  try {
    const val = localStorage.getItem("work-hours-classifications");
    return val ? JSON.parse(val) : DEFAULT_CLASSIFICATIONS;
  } catch {
    return DEFAULT_CLASSIFICATIONS;
  }
}

export function saveClassifications(list: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-classifications", JSON.stringify(list));
}

export function getOrderTypes(): string[] {
  if (typeof window === "undefined") return DEFAULT_ORDER_TYPES;
  try {
    const val = localStorage.getItem("work-hours-ordertypes");
    return val ? JSON.parse(val) : DEFAULT_ORDER_TYPES;
  } catch {
    return DEFAULT_ORDER_TYPES;
  }
}

export function saveOrderTypes(list: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-ordertypes", JSON.stringify(list));
}

export function getHolidays(): HolidaySetting[] {
  if (typeof window === "undefined") return DEFAULT_HOLIDAYS;
  try {
    const val = localStorage.getItem("work-hours-holidays");
    return val ? JSON.parse(val) : DEFAULT_HOLIDAYS;
  } catch {
    return DEFAULT_HOLIDAYS;
  }
}

export function saveHolidays(list: HolidaySetting[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-holidays", JSON.stringify(list));
}

export function getHolidayForDate(dateIso: string): HolidaySetting | undefined {
  const holidays = getHolidays();
  return holidays.find((h) => h.date === dateIso);
}

export async function syncHolidaysFromHebcal(
  year: number,
  mode: "work" | "all" = "work"
): Promise<{ count: number; added: number; holidays: HolidaySetting[] }> {
  const res = await fetch(`/api/holidays?year=${year}&mode=${mode}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "שגיאה בסנכרון חגים מ-Hebcal");

  const fetched: HolidaySetting[] = json.holidays || [];
  const current = getHolidays();
  const dateMap = new Map<string, HolidaySetting>();

  for (const h of current) {
    dateMap.set(h.date, h);
  }

  let added = 0;
  for (const h of fetched) {
    if (!dateMap.has(h.date)) {
      added++;
    }
    dateMap.set(h.date, h);
  }

  const merged = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  saveHolidays(merged);

  return {
    count: fetched.length,
    added,
    holidays: merged,
  };
}

export const DEFAULT_HOLIDAY_NAMES = [
  "ערב פסח",
  "פסח א'",
  "שביעי של פסח",
  "ערב שבועות",
  "שבועות",
  "ערב ראש השנה",
  "ראש השנה א'",
  "ראש השנה ב'",
  "ערב יום כיפור",
  "יום כיפור",
  "ערב סוכות",
  "סוכות א'",
  "שמיני עצרת / שמחת תורה",
  "יום העצמאות",
  "יום הזיכרון",
  "פורים",
  "חנוכה",
];

export function getHolidayNames(): string[] {
  if (typeof window === "undefined") return DEFAULT_HOLIDAY_NAMES;
  try {
    const val = localStorage.getItem("work-hours-holidaynames");
    return val ? JSON.parse(val) : DEFAULT_HOLIDAY_NAMES;
  } catch {
    return DEFAULT_HOLIDAY_NAMES;
  }
}

export function saveHolidayNames(list: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-holidaynames", JSON.stringify(list));
}

export const DEFAULT_NON_WORKING_DAYS = [5, 6]; // Friday & Saturday

export function getNonWorkingDays(): number[] {
  if (typeof window === "undefined") return DEFAULT_NON_WORKING_DAYS;
  try {
    const val = localStorage.getItem("work-hours-non-working-days");
    return val ? JSON.parse(val) : DEFAULT_NON_WORKING_DAYS;
  } catch {
    return DEFAULT_NON_WORKING_DAYS;
  }
}

export function saveNonWorkingDays(days: number[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-non-working-days", JSON.stringify(days));
}

export interface ChartPalette {
  work: string;
  vacation: string;
  reserve: string;
  sick: string;
  holiday: string;
  missing: string;
  weekend: string;
}

export const DEFAULT_CHART_PALETTE: ChartPalette = {
  work: "#2563eb",
  vacation: "#a855f7",
  reserve: "#10b981",
  sick: "#f59e0b",
  holiday: "#06b6d4",
  missing: "#eab308",
  weekend: "#cbd5e1",
};

export function getChartPalette(): ChartPalette {
  if (typeof window === "undefined") return DEFAULT_CHART_PALETTE;
  try {
    const val = localStorage.getItem("work-hours-chart-palette");
    return val ? { ...DEFAULT_CHART_PALETTE, ...JSON.parse(val) } : DEFAULT_CHART_PALETTE;
  } catch {
    return DEFAULT_CHART_PALETTE;
  }
}

export function saveChartPalette(palette: ChartPalette): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-chart-palette", JSON.stringify(palette));
  window.dispatchEvent(new Event("storage"));
}

export type VacationDisplayMode = "days" | "hours" | "both";

export function getVacationDisplayMode(): VacationDisplayMode {
  if (typeof window === "undefined") return "both";
  try {
    const val = localStorage.getItem("work-hours-vacation-display-mode");
    if (val === "days" || val === "hours" || val === "both") return val;
    return "both";
  } catch {
    return "both";
  }
}

export function saveVacationDisplayMode(mode: VacationDisplayMode): void {
  if (typeof window === "undefined") return;
  localStorage.setItem("work-hours-vacation-display-mode", mode);
  window.dispatchEvent(new Event("storage"));
}

export function getVacationHoursPerDay(): number {
  if (typeof window === "undefined") return 9.0;
  try {
    const val = parseFloat(localStorage.getItem("work-hours-vacation-hours-per-day") || "");
    if (!isNaN(val) && val > 0 && val <= 24) return val;
    return 9.0;
  } catch {
    return 9.0;
  }
}

export function saveVacationHoursPerDay(hours: number): void {
  if (typeof window === "undefined") return;
  const clamped = Math.max(1, Math.min(24, Math.round(hours * 100) / 100));
  localStorage.setItem("work-hours-vacation-hours-per-day", String(clamped));
  window.dispatchEvent(new Event("storage"));
}

export function formatVacationValue(
  days: number,
  mode: VacationDisplayMode,
  hoursPerDay: number,
  compact = false
): string {
  const safeDays = Number.isFinite(days) ? days : 0;
  const hrs = Math.round(safeDays * hoursPerDay * 10) / 10;
  if (mode === "days") return `${safeDays.toFixed(1)} ימים`;
  if (mode === "hours") return compact ? `${hrs.toFixed(1)} ש׳` : `${hrs.toFixed(1)} שעות`;
  return `${safeDays.toFixed(1)} ימים (${hrs.toFixed(1)} ש׳)`;
}


