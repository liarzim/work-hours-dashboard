"use client";

import { useState } from "react";
import { MonthData } from "@/lib/types";
import KpiCards from "./KpiCards";
import MonthlySummary from "./MonthlySummary";
import DailyChart from "./DailyChart";
import BottomChartsCarousel from "./BottomChartsCarousel";
import AlertToast from "./AlertToast";
import OvertimeModal from "./OvertimeModal";

/** yyyy-mm-dd -> dd/mm/yyyy for the info banner. */
function formatIso(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

interface Props {
  data?: MonthData;
  loading: boolean;
  year: number;
  month: number;
  onOpenMissingModal?: () => void;
}

export default function Dashboard({ data, loading, year, month, onOpenMissingModal }: Props) {
  const [overtimeModalOpen, setOvertimeModalOpen] = useState(false);
  const [targetViewMode, setTargetViewMode] = useState<"todate" | "full">("todate");
  if (loading && !data) {
    return (
      <div className="grid animate-pulse gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-slate-200/60" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="h-96 rounded-2xl bg-slate-200/60" />
          <div className="h-96 rounded-2xl bg-slate-200/60 lg:col-span-2" />
        </div>
      </div>
    );
  }

  if (!data) return null;
  const { summary, records } = data;

  return (
    <div className="space-y-4">
      {data.mode === "mock" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700">
          <span>מצב הדגמה — הנתונים אינם נשמרים בענן. כדי לשמור, יש להגדיר פרויקט ב-Supabase ולחבר את משתני הסביבה.</span>
          <div className="inline-flex rounded-lg border border-amber-200 bg-white p-0.5 text-[11px] font-semibold shadow-sm">
            <button
              type="button"
              onClick={() => setTargetViewMode("todate")}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                targetViewMode === "todate"
                  ? "bg-brand-600 text-white"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              עד היום
            </button>
            <button
              type="button"
              onClick={() => setTargetViewMode("full")}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                targetViewMode === "full"
                  ? "bg-brand-600 text-white"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              חודש מלא
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-2 text-xs text-emerald-700">
          <span>
            מחובר למסד הנתונים Supabase
            {data.info.totalRecords > 0 && (
              <span className="text-emerald-600/80">
                {" "}
                · נטענו {data.info.totalRecords.toLocaleString()} דיווחים בסך הכל
                {data.info.firstDate && data.info.lastDate && (
                  ` (${formatIso(data.info.firstDate)} — ${formatIso(data.info.lastDate)})`
                )}
              </span>
            )}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {summary.activeEmploymentTerm && (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 font-normal">תנאי העסקה לחודש זה:</span>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100/90 px-2 py-0.5 font-medium text-emerald-800 border border-emerald-200">
                  {summary.activeEmploymentTerm.name}
                  <span className="text-emerald-600">({summary.activeEmploymentTerm.jobScopePct}%)</span>
                </span>
              </div>
            )}
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold shadow-sm">
              <button
                type="button"
                onClick={() => setTargetViewMode("todate")}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  targetViewMode === "todate"
                    ? "bg-brand-600 text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                עד היום
              </button>
              <button
                type="button"
                onClick={() => setTargetViewMode("full")}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  targetViewMode === "full"
                    ? "bg-brand-600 text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                חודש מלא
              </button>
            </div>
          </div>
        </div>
      )}

      <KpiCards
        summary={summary}
        targetViewMode={targetViewMode}
        onOpenMissingModal={onOpenMissingModal}
        onOpenOvertimeModal={() => setOvertimeModalOpen(true)}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <MonthlySummary
          summary={summary}
          targetViewMode={targetViewMode}
          onOpenOvertimeModal={() => setOvertimeModalOpen(true)}
        />
        <div className="lg:col-span-2">
          <DailyChart records={records} year={year} month={month} />
        </div>
      </div>

      <BottomChartsCarousel />

      <AlertToast summary={summary} />

      <OvertimeModal
        isOpen={overtimeModalOpen}
        onClose={() => setOvertimeModalOpen(false)}
        summary={summary}
        records={records}
        year={year}
        month={month}
      />
    </div>
  );
}