import type { DayRecord, MonthSummary, EmploymentTerm } from "./types";
import { round1, todayIso, currentIsraelHour } from "./date";

const DEFAULT_DAILY_HOURS = 9;

/**
 * Pure KPI computation for one month of records.
 * targetHours = standard work days (from settings) * dailyStandard (from active employment term).
 */
export function computeMonthSummary(
  year: number,
  month: number,
  records: DayRecord[],
  standardWorkDays: number,
  nonWorkingDays: number[] = [5, 6],
  activeTerm?: EmploymentTerm
): MonthSummary {
  const isHourlyNoTarget = activeTerm?.employmentType === "hourly" && (activeTerm.dailyStandardSunWed === 0);
  const baseDailyHours = activeTerm?.dailyStandardSunWed ?? DEFAULT_DAILY_HOURS;
  const scopeRatio = (activeTerm?.jobScopePct ?? 100) / 100;
  const effectiveDailyStandard = baseDailyHours * scopeRatio;

  const targetHours = isHourlyNoTarget
    ? 0
    : round1(standardWorkDays * effectiveDailyStandard);

  const reportedHours = round1(
    records.reduce((s, r) => s + (r.totalHoursDecimal || 0), 0)
  );
  const actualReportedHours = round1(
    records.reduce((s, r) => s + (r.actualHoursDecimal ?? r.totalHoursDecimal ?? 0), 0)
  );
  const netAfterBreakHours = round1(
    records.reduce((s, r) => s + (r.netAfterBreakDecimal ?? r.totalHoursDecimal ?? 0), 0)
  );
  const totalBreakDeductedHours = round1(
    records.reduce((s, r) => s + ((r.breakDeductedMinutes ?? 0) / 60), 0)
  );

  const remainingHours = isHourlyNoTarget
    ? 0
    : round1(Math.max(targetHours - reportedHours, 0));

  const todayStr = todayIso();
  const [curY, curM, curD] = todayStr.split("-").map(Number);




  let remainingWorkdays = 0;
  let targetHoursToDate = 0;
  let reportedHoursToDate = 0;
  let workdaysToDate = 0;

  if (year < curY || (year === curY && month < curM)) {
    remainingWorkdays = 0;
    targetHoursToDate = targetHours;
    reportedHoursToDate = reportedHours;
    workdaysToDate = standardWorkDays;
  } else if (year > curY || (year === curY && month > curM)) {
    const totalDays = new Date(year, month, 0).getDate();
    for (let d = 1; d <= totalDays; d++) {
      const dow = new Date(year, month - 1, d, 12, 0, 0).getDay();
      if (!nonWorkingDays.includes(dow)) remainingWorkdays++;
    }
    targetHoursToDate = 0;
    reportedHoursToDate = reportedHours;
    workdaysToDate = 0;
  } else {
    const totalDays = new Date(year, month, 0).getDate();

    const todayRecord = records.find((r) => r.date === todayStr);
    const todayCompleted = Boolean(todayRecord && todayRecord.entry && todayRecord.exit);
    // Today counts as a remaining workday only if it is not yet completed
    // AND the current time is before 17:00 (workday cutoff).
    const isAfter17 = currentIsraelHour() >= 17;
    const todayStillOpen = !todayCompleted && !isAfter17;
    const startD = todayStillOpen ? curD : curD + 1;
    const cutoffDay = todayStillOpen ? curD - 1 : curD;

    for (let d = startD; d <= totalDays; d++) {
      const dow = new Date(year, month - 1, d, 12, 0, 0).getDay();
      if (!nonWorkingDays.includes(dow)) remainingWorkdays++;
    }

    const cutoffIso = `${year}-${String(month).padStart(2, "0")}-${String(Math.max(0, cutoffDay)).padStart(2, "0")}`;
    let stdToDateSum = 0;
    let repToDateSum = 0;
    let wdToDateCount = 0;
    if (cutoffDay >= 1) {
      for (const r of records) {
        if (r.date <= cutoffIso) {
          repToDateSum += r.totalHoursDecimal || 0;
          if ((r.dailyStandard || 0) > 0) {
            stdToDateSum += r.dailyStandard || 0;
            wdToDateCount++;
          }
        }
      }
    }
    targetHoursToDate = isHourlyNoTarget ? 0 : round1(stdToDateSum);
    reportedHoursToDate = round1(repToDateSum);
    workdaysToDate = wdToDateCount;
  }

  const balanceToDate = isHourlyNoTarget ? 0 : round1(reportedHoursToDate - targetHoursToDate);
  const netFullMonth = isHourlyNoTarget ? 0 : round1(reportedHours - targetHours);

  const monthlyNetOvertimeHours = isHourlyNoTarget ? 0 : round1(Math.max(netFullMonth, 0));
  const deficitHoursThisMonth = isHourlyNoTarget ? 0 : round1(Math.max(-netFullMonth, 0));
  const monthlyNetOvertimeToDate = isHourlyNoTarget ? 0 : round1(Math.max(balanceToDate, 0));
  const deficitHoursToDate = isHourlyNoTarget ? 0 : round1(Math.max(-balanceToDate, 0));

  const forecastHoursPerDay =
    remainingWorkdays > 0 ? round1(remainingHours / remainingWorkdays) : 0;

  const vacationUsedThisMonth = round1(
    records.reduce((s, r) => s + (r.vacationDays || 0), 0)
  );
  const sickDaysThisMonth = round1(
    records.reduce((s, r) => s + (r.sickDays || 0), 0)
  );
  const reserveDaysThisMonth = round1(
    records.reduce((s, r) => s + (r.reserveDays || 0), 0)
  );

  // Latest non-zero cumulative vacation balance within the month.
  let vacationBalance = 0;
  for (const r of records) {
    if (r.vacationBalance) vacationBalance = r.vacationBalance;
  }
  vacationBalance = round1(vacationBalance);

  const regularHoursThisMonth = round1(
    records.reduce((s, r) => s + (r.regularHoursDecimal ?? Math.min(r.totalHoursDecimal || 0, r.dailyStandard || 0)), 0)
  );

  const ot125HoursThisMonth = round1(
    records.reduce((s, r) => s + (r.overtime125Decimal ?? 0), 0)
  );

  const ot150HoursThisMonth = round1(
    records.reduce((s, r) => s + (r.overtime150Decimal ?? 0), 0)
  );

  const overtimeHoursThisMonth = round1(ot125HoursThisMonth + ot150HoursThisMonth);

  let overtimeAdditionPay: number | undefined = undefined;
  let overtimeFullPay: number | undefined = undefined;
  let totalEstimatedPay: number | undefined = undefined;
  let estimatedEarnings: number | undefined = undefined;

  const rate = activeTerm?.hourlyRate && activeTerm.hourlyRate > 0 ? activeTerm.hourlyRate : 0;

  if (rate > 0 && activeTerm) {
    if (activeTerm.employmentType === "hourly") {
      // Hourly worker: paid for each hour worked (regular 100%, OT 125%, OT 150%)
      const regularPay = regularHoursThisMonth * rate;
      const ot125Pay = ot125HoursThisMonth * (rate * 1.25);
      const ot150Pay = ot150HoursThisMonth * (rate * 1.50);
      
      overtimeFullPay = round1(ot125Pay + ot150Pay);
      overtimeAdditionPay = overtimeFullPay;
      totalEstimatedPay = round1(regularPay + overtimeFullPay);
      estimatedEarnings = totalEstimatedPay;
    } else if (activeTerm.employmentType === "monthly_overtime") {
      // Monthly contract with overtime:
      // Base monthly salary covers regular standard hours (100%).
      // Overtime addition: 25% extra on first 2 hours, 50% extra on 3rd hour+
      const addition25 = ot125HoursThisMonth * (rate * 0.25);
      const addition50 = ot150HoursThisMonth * (rate * 0.50);
      overtimeAdditionPay = round1(addition25 + addition50);

      // Full value of the overtime component (125% and 150%)
      const full125 = ot125HoursThisMonth * (rate * 1.25);
      const full150 = ot150HoursThisMonth * (rate * 1.50);
      overtimeFullPay = round1(full125 + full150);

      estimatedEarnings = overtimeAdditionPay;
    } else if (activeTerm.employmentType === "global") {
      // Global contract: no daily overtime increments
      overtimeAdditionPay = 0;
      overtimeFullPay = 0;
      estimatedEarnings = 0;
    } else {
      // Custom
      const addition25 = ot125HoursThisMonth * (rate * 0.25);
      const addition50 = ot150HoursThisMonth * (rate * 0.50);
      overtimeAdditionPay = round1(addition25 + addition50);
      overtimeFullPay = round1(ot125HoursThisMonth * (rate * 1.25) + ot150HoursThisMonth * (rate * 1.50));
      estimatedEarnings = overtimeAdditionPay;
    }
  }

  return {
    year,
    month,
    targetHours,
    targetHoursToDate,
    reportedHours,
    reportedHoursToDate,
    workdaysToDate,
    balanceToDate,
    deficitHoursThisMonth,
    deficitHoursToDate,
    monthlyNetOvertimeHours,
    monthlyNetOvertimeToDate,
    actualReportedHours,
    netAfterBreakHours,
    totalBreakDeductedHours,
    remainingHours,
    remainingWorkdays,
    forecastHoursPerDay,
    approxRemainingDays: round1(remainingHours / DEFAULT_DAILY_HOURS),
    vacationUsedThisMonth,
    sickDaysThisMonth,
    reserveDaysThisMonth,
    vacationBalance,
    standardWorkDays,
    activeEmploymentTerm: activeTerm,
    regularHoursThisMonth,
    overtimeHoursThisMonth,
    ot125HoursThisMonth,
    ot150HoursThisMonth,
    overtimeAdditionPay,
    overtimeFullPay,
    totalEstimatedPay,
    estimatedEarnings,
  };
}