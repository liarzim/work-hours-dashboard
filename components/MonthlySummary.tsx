"use client";

import { MonthSummary } from "@/lib/types";

function Row({
  label,
  value,
  sub,
  className = "bg-slate-50",
  onClick,
  isClickable,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  className?: string;
  onClick?: () => void;
  isClickable?: boolean;
}) {
  return (
    <div
      onClick={onClick}
      className={`flex items-center justify-between rounded-xl px-4 py-2.5 transition ${className} ${
        isClickable
          ? "cursor-pointer hover:bg-indigo-50/80 hover:ring-1 hover:ring-indigo-200"
          : ""
      }`}
    >
      <div>
        <span className="text-sm text-slate-600 block">{label}</span>
        {sub && <span className="text-[11px] text-slate-400 block">{sub}</span>}
      </div>
      <div className="text-left font-bold text-brand-700 text-sm tabular-nums">{value}</div>
    </div>
  );
}

interface Props {
  summary: MonthSummary;
  targetViewMode?: "todate" | "full";
  onOpenOvertimeModal?: () => void;
}

export default function MonthlySummary({
  summary,
  targetViewMode = "todate",
  onOpenOvertimeModal,
}: Props) {
  const term = summary.activeEmploymentTerm;
  const isHourly = term?.employmentType === "hourly";
  const isHourlyNoTarget = isHourly && term?.dailyStandardSunWed === 0;
  const rate = term?.hourlyRate || 0;
  const isToDate = targetViewMode === "todate";

  const targetToDate = summary.targetHoursToDate ?? summary.targetHours;
  const workdaysToDate = summary.workdaysToDate ?? summary.standardWorkDays;

  // Monthly net offset overtime & deficit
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

  const canOpenOtModal = ((summary.overtimeHoursThisMonth || 0) > 0 || otHours > 0) && Boolean(onOpenOvertimeModal);

  return (
    <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-card space-y-2.5">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-sm font-bold text-slate-800">סיכום סטטוס חודשי</h2>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 px-2 py-0.5 rounded-full">
            {isToDate ? "עד היום" : "חודש מלא"}
          </span>
          {canOpenOtModal && (
            <button
              type="button"
              onClick={onOpenOvertimeModal}
              className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 transition flex items-center gap-1 cursor-pointer"
            >
              <span>פירוט ש&quot;נ ⏱️</span>
            </button>
          )}
        </div>
      </div>

      <Row
        label="יעד שעות"
        sub={`חודש מלא (${summary.standardWorkDays} ימי עבודה)`}
        value={`${summary.targetHours.toFixed(1)} ש'`}
      />

      {!isHourlyNoTarget && (
        <Row
          label={<span className="text-brand-700 font-semibold">תקן עד היום</span>}
          sub={
            <span className="text-brand-600/80">
              {workdaysToDate} ימי עבודה
            </span>
          }
          value={<span className="text-brand-700 font-extrabold">{targetToDate.toFixed(1)} ש'</span>}
          className={`bg-brand-50/70 border border-brand-100 ${!isToDate ? "opacity-60" : ""}`}
        />
      )}

      <Row
        label={term?.breakDeductionEnabled ? "דווח בפועל (ללא קיזוז)" : "דווח בפועל"}
        value={`${(summary.actualReportedHours ?? summary.reportedHours).toFixed(1)} ש'`}
      />
      {term?.breakDeductionEnabled && (
        <>
          <Row
            label="פחות קיזוז הפסקות (מרכב&quot;ה)"
            sub="חל מ-6 ש׳ (כולל התחשבות בפיצול)"
            value={
              <span className="text-amber-700 font-bold">
                -{(summary.totalBreakDeductedHours ?? 0).toFixed(1)} ש'
              </span>
            }
          />
          <Row
            label="נטו במרכב&quot;ה (אחרי קיזוז)"
            value={
              <span className="text-brand-700 font-extrabold">
                {(summary.netAfterBreakHours ?? summary.reportedHours).toFixed(1)} ש'
              </span>
            }
          />
        </>
      )}
      <Row label="יתרה להשלמה" value={`${summary.remainingHours.toFixed(1)} ש'`} />

      {/* Monthly Net Overtime Row */}
      <Row
        label="שעות נוספות"
        sub={
          otHours > 0 ? (
            <span className="text-indigo-600">
              עודף חודשי נקי (לאחר קיזוז)
            </span>
          ) : (
            "לא נצברו ש\"נ נטו"
          )
        }
        value={
          <span className={otHours > 0 ? "text-indigo-700 font-extrabold" : "text-slate-400 font-normal"}>
            {otHours.toFixed(1)} ש'
          </span>
        }
        className="bg-indigo-50/50 border border-indigo-100"
        onClick={canOpenOtModal ? onOpenOvertimeModal : undefined}
        isClickable={canOpenOtModal}
      />

      {/* Deficit Row RIGHT AFTER Overtime */}
      {!isHourlyNoTarget && (
        <Row
          label="חוסר שעות"
          sub={
            deficitHours > 0 ? (
              <span className="text-rose-600">חוסר חודשי נקי (לאחר קיזוז)</span>
            ) : (
              "מאוזן — אין חוסר"
            )
          }
          value={
            <span className={deficitHours > 0 ? "text-rose-600 font-extrabold" : "text-slate-400 font-normal"}>
              {deficitHours.toFixed(1)} ש'
            </span>
          }
          className="bg-rose-50/50 border border-rose-100"
        />
      )}

      {/* Overtime / Earnings Pay Estimate */}
      <Row
        label={isHourly ? "שכר משוער כולל" : 'תוספת ש"נ לתלוש'}
        sub={
          rate > 0 ? (
            <span>לפי ערך שעה ₪{rate}</span>
          ) : (
            <span className="text-amber-600 font-medium">לא הוגדר ערך שעה בחוזה</span>
          )
        }
        value={
          rate > 0 ? (
            <span className="text-emerald-700 font-extrabold">
              ₪{(isHourly ? summary.totalEstimatedPay : summary.overtimeAdditionPay || 0)?.toLocaleString()}
            </span>
          ) : (
            <span className="text-slate-300 font-normal">—</span>
          )
        }
        onClick={canOpenOtModal ? onOpenOvertimeModal : undefined}
        isClickable={canOpenOtModal}
      />

      <div className="rounded-xl bg-brand-600 px-4 py-4 text-white mt-2">
        <p className="text-xs font-medium text-brand-100">תחזית המשך עבודה:</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">
          {summary.forecastHoursPerDay.toFixed(1)}{" "}
          <span className="text-base font-semibold">שעות/יום</span>
        </p>
        <p className="mt-1 text-xs text-brand-100">
          נותרו {summary.remainingWorkdays} ימי עבודה פוטנציאליים
        </p>
      </div>
    </section>
  );
}
