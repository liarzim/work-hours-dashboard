"use client";

import { useEffect, useState } from "react";
import { MonthSummary } from "@/lib/types";
import { AlertTriangleIcon, BriefcaseIcon, ClockIcon, TrendIcon, UmbrellaIcon } from "./Icons";
import { useMissingReports } from "@/lib/client";
import {
  VacationDisplayMode,
  formatVacationValue,
  getVacationDisplayMode,
  getVacationHoursPerDay,
  saveVacationDisplayMode,
} from "@/lib/settingsStore";

function Card({
  title,
  value,
  sub,
  icon,
  iconBg,
  valueClass = "text-slate-900",
  onClick,
}: {
  title: string;
  value: React.ReactNode;
  sub: React.ReactNode;
  icon: React.ReactNode;
  iconBg: string;
  valueClass?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`rounded-2xl border border-slate-100 bg-white p-5 shadow-card ${
        onClick
          ? "cursor-pointer transition hover:border-amber-300 hover:shadow-md hover:ring-2 hover:ring-amber-100/80"
          : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <p className="text-sm text-slate-500">{title}</p>
          <p className={`text-2xl font-bold leading-tight ${valueClass}`}>{value}</p>
        </div>
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
          {icon}
        </span>
      </div>
      <div className="mt-3 text-xs text-slate-400">{sub}</div>
    </div>
  );
}

interface Props {
  summary: MonthSummary;
  targetViewMode?: "todate" | "full";
  onOpenMissingModal?: () => void;
  onOpenOvertimeModal?: () => void;
}

export default function KpiCards({
  summary,
  targetViewMode = "todate",
  onOpenMissingModal,
  onOpenOvertimeModal,
}: Props) {
  const { data: missingData, isLoading } = useMissingReports();
  const missingCount = missingData?.count ?? 0;

  const [vacMode, setVacMode] = useState<VacationDisplayMode>("both");
  const [vacHoursPerDay, setVacHoursPerDay] = useState<number>(9.0);

  useEffect(() => {
    const syncPrefs = () => {
      setVacMode(getVacationDisplayMode());
      setVacHoursPerDay(getVacationHoursPerDay());
    };
    syncPrefs();
    window.addEventListener("storage", syncPrefs);
    return () => window.removeEventListener("storage", syncPrefs);
  }, []);

  const handleVacModeChange = (mode: VacationDisplayMode) => {
    setVacMode(mode);
    saveVacationDisplayMode(mode);
  };

  const showEstimation =
    summary.estimatedVacationBalanceYearEnd !== undefined &&
    summary.estimatedVacationBalanceYearEnd !== summary.vacationBalance;

  const isToDate = targetViewMode === "todate";
  const isHourlyNoTarget =
    summary.activeEmploymentTerm?.employmentType === "hourly" &&
    summary.activeEmploymentTerm.dailyStandardSunWed === 0;

  const displayReported = isToDate
    ? summary.reportedHoursToDate ?? summary.reportedHours
    : summary.actualReportedHours ?? summary.reportedHours;

  const displayTarget = isToDate
    ? summary.targetHoursToDate ?? summary.targetHours
    : summary.targetHours;

  const pct =
    displayTarget > 0 ? Math.min(100, Math.round((displayReported / displayTarget) * 100)) : 0;

  const balanceToDate = summary.balanceToDate ?? displayReported - displayTarget;

  // Monthly net offset overtime & deficit (surplus/deficit days cancel each other out)
  const otHours = isHourlyNoTarget
    ? summary.overtimeHoursThisMonth || 0
    : isToDate
      ? summary.monthlyNetOvertimeToDate ?? 0
      : summary.monthlyNetOvertimeHours ?? 0;

  const deficitHours = isHourlyNoTarget
    ? 0
    : isToDate
      ? summary.deficitHoursToDate ?? 0
      : summary.deficitHoursThisMonth ?? 0;

  const chipCls = (active: boolean) =>
    `px-1.5 py-0.5 rounded border text-[10px] font-semibold cursor-pointer transition ${
      active
        ? "bg-amber-500 text-white border-amber-500"
        : "bg-slate-50 text-slate-500 border-slate-200 hover:text-slate-800"
    }`;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <Card
        title={
          isToDate
            ? summary.activeEmploymentTerm?.breakDeductionEnabled
              ? "שעות שדווחו בפועל (עד היום)"
              : "שעות שדווחו (עד היום)"
            : summary.activeEmploymentTerm?.breakDeductionEnabled
              ? "שעות שדווחו בפועל"
              : "שעות שדווחו"
        }
        value={`${displayReported.toFixed(1)} שעות`}
        sub={
          <div className="space-y-1.5">
            {summary.activeEmploymentTerm?.breakDeductionEnabled && (
              <div className="text-[11px] font-semibold text-brand-700 bg-brand-50 rounded-md px-1.5 py-0.5 inline-block">
                מרכב&quot;ה (אחרי קיזוז): {(summary.netAfterBreakHours ?? summary.reportedHours).toFixed(1)} ש׳
                {(summary.totalBreakDeductedHours ?? 0) > 0 && (
                  <span className="text-amber-700 mr-1">
                    (-{(summary.totalBreakDeductedHours ?? 0).toFixed(1)} הפסקה)
                  </span>
                )}
              </div>
            )}
            <div className="tabular-nums text-slate-500 font-medium">
              {isHourlyNoTarget
                ? "עובד שעתי (ללא יעד)"
                : isToDate
                  ? `מתוך תקן עד היום: ${displayTarget.toFixed(1)} ש׳ (${pct}%)`
                  : `מתוך יעד של ${displayTarget.toFixed(1)} ש׳ (${pct}%)`}
            </div>
            {!isHourlyNoTarget && displayTarget > 0 && (
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isToDate
                      ? balanceToDate >= 0
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                      : "bg-brand-600"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            <div className="pt-0.5 space-y-0.5 tabular-nums">
              <div
                className={`text-[11px] font-semibold flex items-center justify-between ${
                  otHours > 0 ? "text-indigo-600" : "text-slate-400"
                }`}
              >
                <span>⏱️ שעות נוספות (חודשי)</span>
                <span>
                  {otHours.toFixed(1)} ש׳
                  {otHours > 0 && summary.activeEmploymentTerm?.hourlyRate ? (
                    <span className="text-emerald-600 mr-1">
                      {summary.activeEmploymentTerm.employmentType === "hourly"
                        ? `(₪${(summary.overtimeFullPay || 0).toLocaleString()})`
                        : `(₪${(summary.overtimeAdditionPay || 0).toLocaleString()})`}
                    </span>
                  ) : null}
                </span>
              </div>
              {!isHourlyNoTarget && (
                <div
                  className={`text-[11px] font-semibold flex items-center justify-between ${
                    deficitHours > 0 ? "text-rose-600" : "text-slate-400"
                  }`}
                >
                  <span>⚠️ חוסר שעות</span>
                  <span>{deficitHours.toFixed(1)} ש׳</span>
                </div>
              )}
            </div>
          </div>
        }
        icon={<ClockIcon className="h-5 w-5 text-brand-600" />}
        iconBg="bg-brand-50"
        onClick={(summary.overtimeHoursThisMonth || 0) > 0 ? onOpenOvertimeModal : undefined}
      />
      <Card
        title={isToDate && !isHourlyNoTarget ? "הפרש עד היום" : "שעות שנותרו"}
        value={
          isToDate && !isHourlyNoTarget
            ? `${balanceToDate > 0 ? "+" : ""}${balanceToDate.toFixed(1)} שעות`
            : `${summary.remainingHours.toFixed(1)} שעות`
        }
        valueClass={
          isToDate && !isHourlyNoTarget
            ? balanceToDate > 0
              ? "text-emerald-600"
              : balanceToDate < 0
                ? "text-rose-600"
                : "text-slate-900"
            : "text-slate-900"
        }
        sub={
          isToDate && !isHourlyNoTarget
            ? balanceToDate === 0
              ? "מאוזן בדיוק מול התקן עד היום"
              : balanceToDate > 0
                ? `עודף מצטבר (${summary.workdaysToDate ?? 0} ימי עבודה)`
                : `חוסר מצטבר (${summary.workdaysToDate ?? 0} ימי עבודה)`
            : `כ- ${summary.forecastHoursPerDay.toFixed(1)} ליום`
        }
        icon={<TrendIcon className="h-5 w-5 text-emerald-600" />}
        iconBg="bg-emerald-50"
      />
      <Card
        title="יתרת חופשה לניצול"
        value={
          <span className={vacMode === "both" ? "text-lg" : "text-2xl"}>
            {formatVacationValue(summary.vacationBalance, vacMode, vacHoursPerDay)}
          </span>
        }
        valueClass="text-red-600"
        sub={
          <div className="space-y-0.5 tabular-nums">
            {summary.annualVacationQuota !== undefined && (
              <p>
                מכסה:{" "}
                <span className="text-slate-600 font-semibold">
                  {formatVacationValue(summary.annualVacationQuota, vacMode, vacHoursPerDay, true)}
                </span>
              </p>
            )}
            <p>
              נוצלו החודש:{" "}
              <span className="text-slate-600 font-semibold">
                {formatVacationValue(summary.vacationUsedThisMonth, vacMode, vacHoursPerDay, true)}
              </span>
            </p>
            {showEstimation && (
              <p className="font-semibold text-amber-600 pt-0.5">
                הערכה לסוף השנה:{" "}
                {formatVacationValue(
                  summary.estimatedVacationBalanceYearEnd ?? 0,
                  vacMode,
                  vacHoursPerDay,
                  true
                )}
              </p>
            )}
            {summary.activeVacationAdjustment && (
              <p
                className="text-[10px] font-medium text-brand-700 bg-brand-50 rounded-md px-1.5 py-0.5 inline-block"
                title={`מקור: ${summary.activeVacationAdjustment.reason || "עדכון יתרה"} (${summary.activeVacationAdjustment.inputValue} ${summary.activeVacationAdjustment.unit === "hours" ? "שעות" : "ימים"})`}
              >
                יתרה מעודכנת מ-{summary.activeVacationAdjustment.effectiveMonth.split("-").reverse().join("/")}
              </p>
            )}
            <div className="pt-1.5 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => handleVacModeChange("days")}
                className={chipCls(vacMode === "days")}
              >
                ימים
              </button>
              <button
                type="button"
                onClick={() => handleVacModeChange("hours")}
                className={chipCls(vacMode === "hours")}
              >
                שעות
              </button>
              <button
                type="button"
                onClick={() => handleVacModeChange("both")}
                className={chipCls(vacMode === "both")}
              >
                גם וגם
              </button>
            </div>
          </div>
        }
        icon={<UmbrellaIcon className="h-5 w-5 text-amber-500" />}
        iconBg="bg-amber-50"
      />
      <Card
        title="מילואים / מחלה"
        value={`${summary.reserveDaysThisMonth} / ${summary.sickDaysThisMonth}`}
        sub="ימי היעדרות החודש"
        icon={<BriefcaseIcon className="h-5 w-5 text-indigo-500" />}
        iconBg="bg-indigo-50"
      />
      <Card
        title="דיווחים חסרים"
        value={isLoading ? "טוען..." : `${missingCount} ימים`}
        valueClass={missingCount > 0 ? "text-amber-600 font-extrabold" : "text-emerald-600"}
        sub={
          missingCount > 0 ? (
            <div className="space-y-2">
              <span className="font-medium text-amber-700 block">
                כולל חודשים קודמים • לחץ לעדכון ⚡
              </span>
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                <span
                  className="rounded-md bg-rose-50 px-1.5 py-0.5 font-bold text-rose-700 border border-rose-200"
                  title="ללא שעת כניסה וללא שעת יציאה"
                >
                  מלא: {missingData?.breakdown?.full ?? 0}
                </span>
                <span
                  className="rounded-md bg-amber-50 px-1.5 py-0.5 font-bold text-amber-800 border border-amber-300"
                  title="הוזנה יציאה אך חסרה כניסה"
                >
                  חסר כניסה: {missingData?.breakdown?.missingEntry ?? 0}
                </span>
                <span
                  className="rounded-md bg-blue-50 px-1.5 py-0.5 font-bold text-blue-700 border border-blue-200"
                  title="הוזנה כניסה אך חסרה יציאה"
                >
                  חסר יציאה: {missingData?.breakdown?.missingExit ?? 0}
                </span>
              </div>
            </div>
          ) : (
            <span className="text-emerald-600 font-medium">
              מעולה! אין דיווחים חסרים
            </span>
          )
        }
        icon={
          <AlertTriangleIcon
            className={`h-5 w-5 ${
              missingCount > 0 ? "text-amber-600 animate-pulse" : "text-emerald-600"
            }`}
          />
        }
        iconBg={missingCount > 0 ? "bg-amber-100" : "bg-emerald-50"}
        onClick={onOpenMissingModal}
      />
    </div>
  );
}
