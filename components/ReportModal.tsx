"use client";

import { ChangeEvent, FormEvent, useEffect, useState, useMemo } from "react";
import { DayRecord, ReportInput, ReportShift } from "@/lib/types";
import { SaveIcon, XIcon, PlusIcon, TrashIcon } from "./Icons";
import { getClassifications, getOrderTypes, getHolidays, getHolidayForDate, HolidaySetting } from "@/lib/settingsStore";
import { isoToDdmmyyyy, getDayOfWeekFromIso } from "@/lib/date";

interface Props {
  /** Existing record when editing, null for a fresh report. */
  record: DayRecord | null;
  defaultDate: string; // ISO
  onClose: () => void;
  onSave: (input: ReportInput) => Promise<void>;
}

/** Sheet stores "7:05"; <input type="time"> requires "07:05". */
function padTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t ?? "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

function formatTimeInput(value: string, prevValue: string = ""): string {
  if (!value) return "";

  // When backspacing over an auto-inserted colon (e.g. "16:" -> "16"), delete the preceding hour digit too ("1")
  if (prevValue.endsWith(":") && value === prevValue.slice(0, -1)) {
    return value.slice(0, -1);
  }
  if (value.endsWith(":") && value.length < prevValue.length) {
    return value;
  }

  // Extract only digits
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";

  // 1 digit: if 3..9 or manual colon, auto-pad with 0 and add colon (e.g. '8' -> '08:')
  if (digits.length === 1) {
    const first = parseInt(digits[0], 10);
    if ((first >= 3 && first <= 9) || value.includes(":")) {
      return `0${first}:`;
    }
    return digits;
  }

  // 2 digits: hours (00 - 23)
  let hh = digits.slice(0, 2);
  let hhInt = parseInt(hh, 10);
  if (isNaN(hhInt) || hhInt > 23) hh = "23";

  if (digits.length === 2) {
    return `${hh}:`;
  }

  // 3 digits: minutes tens (0 - 5)
  if (digits.length === 3) {
    let m1 = parseInt(digits[2], 10);
    if (isNaN(m1)) m1 = 0;
    if (m1 > 5) m1 = 5;
    return `${hh}:${m1}`;
  }

  // 4+ digits: minutes (00 - 59)
  let mm = digits.slice(2, 4);
  let mmInt = parseInt(mm, 10);
  if (isNaN(mmInt) || mmInt > 59) mm = "59";
  return `${hh}:${mm}`;
}



function handleTimeInputChange(
  e: ChangeEvent<HTMLInputElement>,
  prevValue: string,
  onChange: (val: string) => void
) {
  const inputEl = e.currentTarget;
  const formatted = formatTimeInput(inputEl.value, prevValue);
  // Synchronously update DOM value and move caret to the end (after ':') BEFORE React reconciles selection
  inputEl.value = formatted;
  const endPos = formatted.length;
  try {
    inputEl.setSelectionRange(endPos, endPos);
  } catch {}
  onChange(formatted);
  requestAnimationFrame(() => {
    try {
      if (document.activeElement === inputEl) {
        inputEl.setSelectionRange(endPos, endPos);
      }
    } catch {}
  });
}

function AbsenceInput({
  label,
  value,
  onChange,
  step = 0.5,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  step?: number;
}) {
  return (
    <div className="flex-1">
      <label className="mb-1.5 block text-xs font-medium text-slate-500">{label}</label>
      <input
        type="number"
        min={0}
        max={1}
        step={step}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="ltr-field w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
      />
    </div>
  );
}

export default function ReportModal({ record, defaultDate, onClose, onSave }: Props) {
  const [date, setDate] = useState(record?.date ?? defaultDate);
  const initialClassification = useMemo(() => {
    const raw = record?.classification || "";
    const clean = raw.replace(/""/g, '"').replace(/^["']|["']$/g, "").trim();
    const dStr = record?.date ?? defaultDate;
    const dow = getDayOfWeekFromIso(dStr);
    const isWeekend = dow === 5 || dow === 6;
    if (clean === "סופש" || clean === "סופשבוע" || clean === 'סופ"ש') {
      return isWeekend ? 'סופ"ש' : "עבודה";
    }
    if (!clean) {
      return "עבודה";
    }
    return clean;
  }, [record?.classification, record?.date, defaultDate]);
  const [classification, setClassification] = useState(initialClassification);
  const [entry, setEntry] = useState(padTime(record?.entry ?? ""));
  const [exit, setExit] = useState(padTime(record?.exit ?? ""));
  const [vacation, setVacation] = useState(record?.vacationDays ? String(record.vacationDays) : "");
  const [sick, setSick] = useState(record?.sickDays ? String(record.sickDays) : "");
  const [reserve, setReserve] = useState(record?.reserveDays ? String(record.reserveDays) : "");

  // Daily standard for absence hours conversion & "complete to standard"
  const dailyStandard = useMemo(() => {
    if (record?.dailyStandard && record.dailyStandard > 0) return record.dailyStandard;
    const dow = getDayOfWeekFromIso(date);
    if (dow === 5 || dow === 6) return 0;
    return dow === 4 ? 8.5 : 9.0;
  }, [record?.dailyStandard, date]);

  type AbsenceCompletionType = "sick" | "vacation" | "reserve";

  const initialCompletion = useMemo<{
    open: boolean;
    type: AbsenceCompletionType;
    hours: string;
  }>(() => {
    const std = record?.dailyStandard && record.dailyStandard > 0
      ? record.dailyStandard
      : (record?.date && getDayOfWeekFromIso(record.date) === 4 ? 8.5 : 9.0);
    const hasHours = Boolean(record?.entry || record?.exit || (record?.shifts && record.shifts.length > 0));
    if (record?.sickDays && record.sickDays > 0 && (hasHours || record.sickDays < 1)) {
      return { open: true, type: "sick", hours: String(Math.round(record.sickDays * std * 100) / 100) };
    }
    if (record?.vacationDays && record.vacationDays > 0 && (hasHours || record.vacationDays < 1)) {
      return { open: true, type: "vacation", hours: String(Math.round(record.vacationDays * std * 100) / 100) };
    }
    if (record?.reserveDays && record.reserveDays > 0 && (hasHours || record.reserveDays < 1)) {
      return { open: true, type: "reserve", hours: String(Math.round(record.reserveDays * std * 100) / 100) };
    }
    return { open: false, type: "sick", hours: "" };
  }, [record]);

  const [completionOpen, setCompletionOpen] = useState(initialCompletion.open);
  const [completionType, setCompletionType] = useState<AbsenceCompletionType>(initialCompletion.type);
  const [completionHours, setCompletionHours] = useState<string>(initialCompletion.hours);
  const [completeToStandard, setCompleteToStandard] = useState(false);

  const absenceMeta: Record<AbsenceCompletionType, { label: string; bg: string; border: string; text: string; badge: string; accent: string }> = {
    sick: { label: "מחלה", bg: "bg-rose-50/60", border: "border-rose-200/90", text: "text-rose-700", badge: "bg-rose-100 text-rose-800", accent: "accent-rose-600" },
    vacation: { label: "חופש", bg: "bg-amber-50/60", border: "border-amber-200/90", text: "text-amber-700", badge: "bg-amber-100 text-amber-800", accent: "accent-amber-600" },
    reserve: { label: "מילואים", bg: "bg-indigo-50/60", border: "border-indigo-200/90", text: "text-indigo-700", badge: "bg-indigo-100 text-indigo-800", accent: "accent-indigo-600" },
  };
  const activeMeta = absenceMeta[completionType];
  const [notes, setNotes] = useState(record?.notes ?? "");
  const [uniqueNotes, setUniqueNotes] = useState(record?.uniqueNotes ?? "");
  const [orderType, setOrderType] = useState(record?.orderType || "מילואים רגילים");
  const initialShifts = useMemo(() => {
    if (record?.shifts && record.shifts.length > 0) {
      return record.shifts.map((s) => ({
        entry: padTime(s.entry),
        exit: padTime(s.exit),
        description: s.description || "",
      }));
    }
    return [];
  }, [record]);

  const [shifts, setShifts] = useState<ReportShift[]>(initialShifts);

  const addShift = () => {
    setShifts((prev) => [
      ...prev,
      { entry: "08:00", exit: "12:00", description: `מקטע ${prev.length + 1}` },
    ]);
  };

  const removeShift = (idx: number) => {
    setShifts((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateShift = (idx: number, field: keyof ReportShift, val: string) => {
    setShifts((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: val };
      return next;
    });
  };

  // Convert complete HH:mm to minutes
  const toMin = (t: string) => {
    if (!t || !t.includes(":")) return 0;
    const [hStr, mStr] = t.split(":");
    const h = Number(hStr);
    const m = mStr ? Number(mStr) : 0;
    if (isNaN(h) || isNaN(m)) return 0;
    return h * 60 + m;
  };

  // Detect overlapping or inverted segments
  const shiftWarnings = useMemo(() => {
    if (shifts.length === 0) return [];
    const warnings: string[] = [];
    const intervals: { idx: number; start: number; end: number }[] = [];
    shifts.forEach((s, idx) => {
      if (s.entry && s.exit && s.entry.length >= 4 && s.exit.length >= 4) {
        const start = toMin(s.entry);
        const end = toMin(s.exit);
        if (end <= start) {
          warnings.push(`במקטע ${idx + 1} שעת היציאה (${s.exit}) מוקדמת או שווה לשעת הכניסה (${s.entry})`);
        } else {
          intervals.push({ idx: idx + 1, start, end });
        }
      }
    });
    for (let i = 0; i < intervals.length; i++) {
      for (let j = i + 1; j < intervals.length; j++) {
        const a = intervals[i];
        const b = intervals[j];
        if (Math.max(a.start, b.start) < Math.min(a.end, b.end)) {
          warnings.push(`קיימת חפיפת שעות בין מקטע ${a.idx} למקטע ${b.idx}`);
        }
      }
    }
    return warnings;
  }, [shifts]);

  // Live total hours calculation
  const computedTotalHours = useMemo(() => {
    if (shifts.length > 0) {
      let totalMins = 0;
      for (const s of shifts) {
        if (s.entry && s.exit) {
          const diff = toMin(s.exit) - toMin(s.entry);
          if (diff > 0) totalMins += diff;
        }
      }
      const hrs = totalMins / 60;
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      return { decimal: Math.round(hrs * 100) / 100, text: `${h}:${String(m).padStart(2, "0")}` };
    }
    if (entry && exit) {
      const diff = toMin(exit) - toMin(entry);
      if (diff > 0) {
        const hrs = diff / 60;
        const h = Math.floor(diff / 60);
        const m = diff % 60;
        return { decimal: Math.round(hrs * 100) / 100, text: `${h}:${String(m).padStart(2, "0")}` };
      }
    }
    return { decimal: 0, text: "0:00" };
  }, [shifts, entry, exit]);

  const applyAbsenceDayValue = (type: AbsenceCompletionType, dayStr: string) => {
    if (type === "sick") setSick(dayStr);
    else if (type === "vacation") setVacation(dayStr);
    else setReserve(dayStr);
  };

  // Remaining hours needed to complete daily standard
  const remainingToStandardHours = useMemo(() => {
    if (dailyStandard <= 0) return 0;
    return Math.max(0, Math.round((dailyStandard - computedTotalHours.decimal) * 100) / 100);
  }, [dailyStandard, computedTotalHours.decimal]);

  // Auto-sync completionHours & matching absence field when "Complete to standard" checkbox is active
  useEffect(() => {
    if (!completionOpen || !completeToStandard || dailyStandard <= 0) return;
    const hrs = remainingToStandardHours;
    setCompletionHours(hrs > 0 ? String(hrs) : "");
    const days = hrs > 0 ? Math.min(1, Math.round((hrs / dailyStandard) * 100) / 100) : 0;
    applyAbsenceDayValue(completionType, days > 0 ? String(days) : "");
  }, [completionOpen, completeToStandard, remainingToStandardHours, dailyStandard, completionType]);

  const handleCompletionTypeChange = (nextType: AbsenceCompletionType) => {
    setCompletionType(nextType);
    // Transfer current hours to the newly selected absence type
    const parsed = parseFloat(completionHours);
    if (!isNaN(parsed) && parsed > 0 && dailyStandard > 0) {
      // Clear previous type's value if it was set by completion
      applyAbsenceDayValue(completionType, "");
      const days = Math.min(1, Math.round((parsed / dailyStandard) * 100) / 100);
      applyAbsenceDayValue(nextType, String(days));
    }
  };

  const handleCompletionHoursChange = (val: string) => {
    setCompleteToStandard(false);
    setCompletionHours(val);
    const parsed = parseFloat(val);
    if (!val || isNaN(parsed) || parsed <= 0 || dailyStandard <= 0) {
      applyAbsenceDayValue(completionType, "");
      return;
    }
    const days = Math.min(1, Math.round((parsed / dailyStandard) * 100) / 100);
    applyAbsenceDayValue(completionType, String(days));
  };

  const handleAbsenceDaysDirectChange = (type: AbsenceCompletionType, val: string) => {
    applyAbsenceDayValue(type, val);
    if (completionType === type) {
      setCompleteToStandard(false);
      const parsed = parseFloat(val);
      if (!val || isNaN(parsed) || parsed <= 0 || dailyStandard <= 0) {
        setCompletionHours("");
      } else {
        setCompletionHours(String(Math.round(parsed * dailyStandard * 100) / 100));
      }
    }
  };

  const parsedCompletionHours = completionHours ? parseFloat(completionHours) || 0 : 0;
  const parsedCompletionDays =
    completionType === "sick"
      ? parseFloat(sick) || 0
      : completionType === "vacation"
        ? parseFloat(vacation) || 0
        : parseFloat(reserve) || 0;

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const classificationsList = useMemo(() => {
    const list = [...getClassifications()];
    if (classification && !list.includes(classification)) {
      list.push(classification);
    }
    return list;
  }, [classification]);
  const orderTypesList = useMemo(() => getOrderTypes(), []);

  // Auto-detect holiday for current date
  const holidayInfo = useMemo(() => (date ? getHolidayForDate(date) : undefined), [date]);

  // Auto-detect holiday dates when date changes (for new reports only)
  useEffect(() => {
    if (!record && holidayInfo) {
      setClassification(holidayInfo.category);
      setNotes((prev) => (prev ? prev : holidayInfo.name));
    }
  }, [date, record, holidayInfo]);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date) {
      setError("יש לבחור תאריך");
      return;
    }
    setSaving(true);
    try {
      const effectiveEntry = shifts.length > 0 ? (shifts[0]?.entry || entry || undefined) : (entry || undefined);
      const effectiveExit = shifts.length > 0 ? (shifts[shifts.length - 1]?.exit || exit || undefined) : (exit || undefined);
      const validShifts = shifts.filter((s) => s.entry && s.exit);

      await onSave({
        date,
        entry: effectiveEntry,
        exit: effectiveExit,
        shifts: validShifts.length > 0 ? validShifts : undefined,
        classification,
        vacationDays: vacation ? parseFloat(vacation) : 0,
        sickDays: sick ? parseFloat(sick) : 0,
        reserveDays: reserve ? parseFloat(reserve) : 0,
        notes: notes || undefined,
        uniqueNotes: uniqueNotes || undefined,
        orderType: (classification === "מילואים" || (reserve && parseFloat(reserve) > 0)) ? orderType : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "שגיאה בשמירת הדיווח");
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={record ? "עריכת דיווח" : "דיווח חדש"}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-4 sm:px-6 py-4 shrink-0">
          <h2 className="text-base font-bold text-slate-900">
            {record ? "עריכת דיווח" : "דיווח חדש"}
          </h2>
          <button onClick={onClose} aria-label="סגירה" className="text-slate-400 hover:text-slate-600">
            <XIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-4 sm:px-6 py-5 overflow-y-auto flex-1">
          {holidayInfo && (
            <div className="flex items-center gap-2 rounded-xl bg-purple-50 border border-purple-200 px-3.5 py-2.5 text-xs text-purple-900">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-200/70 text-[11px]">
                🗓️
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold">מועד מוגדר:</span>
                <span className="font-semibold text-purple-800">{holidayInfo.name}</span>
                <span className="rounded-md bg-purple-200/60 px-1.5 py-0.5 text-[10px] font-bold text-purple-800">
                  {holidayInfo.category}
                </span>
              </div>
            </div>
          )}

          {/* Date + classification */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">תאריך</label>
              <input
                type={record ? "text" : "date"}
                value={record ? isoToDdmmyyyy(date) : date}
                onChange={(e) => {
                  if (!record) setDate(e.target.value);
                }}
                disabled={Boolean(record)}
                className="w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">סיווג</label>
              <select
                value={classification}
                onChange={(e) => setClassification(e.target.value)}
                className="w-full appearance-none rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
              >
                {classificationsList.map((c) => (
                  <option key={c} value={c}>
                    {c === 'סופ"ש' ? "סופשבוע" : c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(classification === "מילואים" || (reserve && parseFloat(reserve) > 0)) && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">סוג צו מילואים</label>
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value)}
                className="w-full appearance-none rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
              >
                {orderTypesList.map((ot) => (
                  <option key={ot} value={ot}>{ot}</option>
                ))}
              </select>
            </div>
          )}

          {/* Working hours block */}
          <div className="rounded-2xl bg-brand-50/60 p-4 border border-brand-100/80">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-brand-700 whitespace-nowrap">שעות עבודה (פורמט 24H)</p>
              {computedTotalHours.decimal > 0 && (
                <span className="shrink-0 whitespace-nowrap rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs tabular-nums">
                  סה״כ: {computedTotalHours.text} ({computedTotalHours.decimal} שע׳)
                </span>
              )}
            </div>

            {shifts.length > 0 ? (
              <div className="space-y-3">
                {shifts.map((s, idx) => {
                  const segDiff = s.entry && s.exit ? Math.max(0, toMin(s.exit) - toMin(s.entry)) : 0;
                  const segH = Math.floor(segDiff / 60);
                  const segM = segDiff % 60;
                  const segDec = Math.round((segDiff / 60) * 100) / 100;
                  const segDurationText = segDiff > 0 ? `${segH}:${String(segM).padStart(2, "0")} (${segDec} שע׳)` : null;

                  return (
                    <div key={idx} className="relative rounded-xl border border-brand-200/90 bg-white p-3 shadow-xs transition hover:border-brand-300">
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-brand-100 text-[11px] font-extrabold text-brand-700">
                            {idx + 1}
                          </span>
                          <input
                            type="text"
                            value={s.description || `מקטע ${idx + 1}`}
                            placeholder={`מקטע ${idx + 1}`}
                            onChange={(e) => updateShift(idx, "description", e.target.value)}
                            className="w-24 text-xs font-bold text-slate-700 bg-transparent border-none outline-none focus:text-brand-700"
                          />
                          {segDurationText && (
                            <span className="rounded-md bg-brand-50 border border-brand-200 px-1.5 py-0.5 text-[10px] font-bold text-brand-700">
                              {segDurationText}
                            </span>
                          )}
                        </div>
                        {shifts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeShift(idx)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                            title="מחיקת מקטע"
                          >
                            <TrashIcon className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">כניסה</label>
                          <input
                            type="text"
                            dir="ltr"
                            value={s.entry}
                            placeholder="08:00"
                            inputMode="numeric"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => handleTimeInputChange(e, s.entry, (val) => updateShift(idx, "entry", val))}
                            className="ltr-field w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-brand-700 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-1 focus:ring-brand-200"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-500">יציאה</label>
                          <input
                            type="text"
                            dir="ltr"
                            value={s.exit}
                            placeholder="12:00"
                            inputMode="numeric"
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => handleTimeInputChange(e, s.exit, (val) => updateShift(idx, "exit", val))}
                            className="ltr-field w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-brand-700 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-1 focus:ring-brand-200"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                {shiftWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 space-y-0.5">
                    {shiftWarnings.map((w, i) => (
                      <p key={i}>⚠️ {w}</p>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={addShift}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand-300 bg-white/70 py-2 text-xs font-bold text-brand-600 hover:bg-brand-50/50 hover:border-brand-400 transition"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  <span>הוסף מקטע עבודה נוסף</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">כניסה</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={entry}
                    placeholder="08:00"
                    inputMode="numeric"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => handleTimeInputChange(e, entry, setEntry)}
                    className="ltr-field w-full rounded-xl border border-transparent bg-white px-3 py-2.5 text-sm font-bold text-brand-700 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">יציאה</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={exit}
                    placeholder="17:00"
                    inputMode="numeric"
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => handleTimeInputChange(e, exit, setExit)}
                    className="ltr-field w-full rounded-xl border border-transparent bg-white px-3 py-2.5 text-sm font-bold text-brand-700 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                </div>
              </div>
            )}

            {((entry && !exit) || (!entry && exit)) && shifts.length === 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50/90 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                <span className="text-sm">⚠️</span>
                <span>
                  {entry && !exit
                    ? 'הוזנה שעת כניסה בלבד ללא שעת יציאה. הדיווח יישמר כ"דיווח חסר חלקי - יציאה".'
                    : 'הוזנה שעת יציאה בלבד ללא שעת כניסה. הדיווח יישמר כ"דיווח חסר חלקי - כניסה".'}
                </span>
              </div>
            )}

            {/* Balanced Action Bar below time inputs */}
            <div className="mt-3 pt-3 border-t border-brand-100/90 flex flex-wrap items-center gap-2">
              {shifts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const firstEntry = shifts[0]?.entry || entry;
                    const lastExit = shifts[shifts.length - 1]?.exit || exit;
                    setEntry(firstEntry);
                    setExit(lastExit);
                    setShifts([]);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-800 transition bg-white/90 border border-brand-200 rounded-xl px-3 py-2 shadow-xs whitespace-nowrap cursor-pointer"
                >
                  <span>חזרה למשמרת רציפה</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShifts([
                      { entry: entry || "08:00", exit: exit ? (toMin(exit) > toMin(entry || "08:00") + 240 ? "12:00" : exit) : "12:00", description: "מקטע 1" },
                      { entry: "12:30", exit: exit || "17:00", description: "מקטע 2" },
                    ]);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-brand-600 hover:bg-white transition bg-white/80 border border-brand-200 rounded-xl px-3 py-2 shadow-xs whitespace-nowrap cursor-pointer"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  <span>פיצול למקטעים</span>
                </button>
              )}

              {dailyStandard > 0 && (
                <button
                  type="button"
                  onClick={() => setCompletionOpen((prev) => !prev)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition border rounded-xl px-3 py-2 shadow-xs whitespace-nowrap cursor-pointer ${
                    completionOpen
                      ? "bg-rose-600 text-white border-rose-600 hover:bg-rose-700"
                      : "bg-white/80 text-rose-600 border-rose-200 hover:bg-rose-50"
                  }`}
                >
                  <PlusIcon className={`w-3.5 h-3.5 transition-transform ${completionOpen ? "rotate-45" : ""}`} />
                  <span>{completionOpen ? "סגור השלמה" : "השלמה להיעדרות"}</span>
                </button>
              )}
            </div>
          </div>

          {/* Collapsible generic absence completion card (hidden by default until user clicks "+ השלמה להיעדרות") */}
          {dailyStandard > 0 && completionOpen && (
            <div className={`rounded-2xl ${activeMeta.bg} p-4 border ${activeMeta.border} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p className={`text-xs font-bold ${activeMeta.text}`}>השלמת שעות — {activeMeta.label}</p>
                  <span className={`rounded-md bg-white border ${activeMeta.border} px-2 py-0.5 text-[10px] font-bold ${activeMeta.text} tabular-nums`}>
                    תקן יומי: {dailyStandard.toFixed(1)} ש׳
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {parsedCompletionHours > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCompleteToStandard(false);
                        setCompletionHours("");
                        applyAbsenceDayValue(completionType, "");
                      }}
                      className={`text-[11px] font-semibold ${activeMeta.text} hover:underline cursor-pointer`}
                    >
                      נקה {activeMeta.label}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCompletionOpen(false)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    הסתר
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    סוג השלמה
                  </label>
                  <select
                    dir="rtl"
                    value={completionType}
                    onChange={(e) => handleCompletionTypeChange(e.target.value as AbsenceCompletionType)}
                    className={`w-full rounded-xl border ${activeMeta.border} bg-white px-2.5 py-2 text-xs font-bold ${activeMeta.text} outline-none`}
                  >
                    <option value="sick">מחלה</option>
                    <option value="vacation">חופש</option>
                    <option value="reserve">מילואים</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    שעות {activeMeta.label} (ידני)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={dailyStandard}
                    step={0.25}
                    inputMode="decimal"
                    dir="rtl"
                    placeholder={`למשל: ${remainingToStandardHours > 0 ? remainingToStandardHours : dailyStandard}`}
                    value={completionHours}
                    onChange={(e) => handleCompletionHoursChange(e.target.value)}
                    className={`w-full rounded-xl border ${activeMeta.border} bg-white px-3 py-2 text-sm font-bold ${activeMeta.text} text-right outline-none tabular-nums`}
                  />
                </div>

                <label className={`sm:col-span-5 flex items-center gap-2.5 rounded-xl border ${activeMeta.border} bg-white px-3 py-2 cursor-pointer select-none transition hover:bg-white/80`}>
                  <input
                    type="checkbox"
                    checked={completeToStandard}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCompleteToStandard(checked);
                      if (checked && remainingToStandardHours > 0) {
                        setCompletionHours(String(remainingToStandardHours));
                        applyAbsenceDayValue(
                          completionType,
                          String(Math.min(1, Math.round((remainingToStandardHours / dailyStandard) * 100) / 100))
                        );
                      }
                    }}
                    className={`h-4 w-4 ${activeMeta.accent} rounded cursor-pointer`}
                  />
                  <div className="leading-tight">
                    <span className="text-xs font-bold text-slate-800 block">השלמה לתקן יומי</span>
                    <span className={`text-[11px] ${activeMeta.text} tabular-nums`}>
                      {remainingToStandardHours > 0
                        ? `יושלם: ${remainingToStandardHours} ש׳ ${activeMeta.label}`
                        : "היום כבר מלא"}
                    </span>
                  </div>
                </label>
              </div>

              {parsedCompletionHours > 0 && (
                <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 border ${activeMeta.border} px-3 py-2 text-[11px] tabular-nums`}>
                  <span className="text-slate-600">
                    עבודה: <strong className="text-brand-700">{computedTotalHours.decimal.toFixed(2)} ש׳</strong>
                    {" + "}
                    {activeMeta.label}: <strong className={activeMeta.text}>{parsedCompletionHours.toFixed(2)} ש׳</strong>
                    {" = "}
                    <strong className="text-slate-900">
                      {(computedTotalHours.decimal + parsedCompletionHours).toFixed(2)} / {dailyStandard.toFixed(1)} ש׳
                    </strong>
                  </span>
                  <span className={`rounded-md ${activeMeta.badge} px-1.5 py-0.5 font-bold`}>
                    {parsedCompletionDays.toFixed(2)} יום {activeMeta.label}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Full-day absences */}
          <div className="flex gap-4">
            <AbsenceInput label="חופש" value={vacation} onChange={(v) => handleAbsenceDaysDirectChange("vacation", v)} step={0.01} />
            <AbsenceInput label="מחלה" value={sick} onChange={(v) => handleAbsenceDaysDirectChange("sick", v)} step={0.01} />
            <AbsenceInput label="מילואים" value={reserve} onChange={(v) => handleAbsenceDaysDirectChange("reserve", v)} step={0.01} />
          </div>

          {/* Notes area */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">הערות</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="רישום הערות נוספות..."
                rows={3}
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">הערות ייחודיות</label>
              <textarea
                value={uniqueNotes}
                onChange={(e) => setUniqueNotes(e.target.value)}
                placeholder="רישום הערות ייחודיות..."
                rows={3}
                maxLength={500}
                className="w-full rounded-xl border border-slate-200 bg-slate-100/70 px-3 py-2 text-sm outline-none transition focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
            >
              <SaveIcon />
              {saving ? "שומר..." : "שמירה"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-500 hover:bg-slate-100"
            >
              ביטול
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}