"use client";

import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import * as XLSX from "xlsx";
import { UploadIcon, XIcon } from "./Icons";

interface Props {
  onClose: () => void;
}

export default function ImportModal({ onClose }: Props) {
  const { mutate } = useSWRConfig();
  const [importing, setImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !importing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, importing]);

  const csvTemplate =
    "תאריך,כניסה,יציאה,סיווג,חופש,מחלה,מילואים,הערות,הערות ייחודיות\n" +
    "01/07/2026,07:30,16:30,עבודה,0,0,0,יום עבודה רגיל,משרד ראשי\n" +
    "02/07/2026,,,חופש,1,0,0,יום חופש שנתי,חופשה משפחתית\n" +
    "03/07/2026,,,מילואים,0,0,1,צו 8 פעילות מבצעית,אימון גדודי\n";
  const csvTemplateUrl = "data:text/csv;charset=utf-8,\uFEFF" + encodeURIComponent(csvTemplate);

  async function processFile(file: File) {
    setImporting(true);
    setImportMessage(null);
    setImportError(null);

    const lowerName = file.name.toLowerCase();
    const isExcel = lowerName.endsWith(".xls") || lowerName.endsWith(".xlsx");
    const reader = new FileReader();

    reader.onload = async (e) => {
      try {
        let rows: any[] = [];

        if (isExcel) {
          const dataBytes = e.target?.result;
          const workbook = XLSX.read(dataBytes, {
            type: "array",
            cellDates: false,
            raw: false,
            dateNF: "dd/mm/yyyy",
          });
          const firstSheet = workbook.SheetNames[0];
          rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], {
            header: 1,
            raw: false,
            dateNF: "dd/mm/yyyy",
          });
        } else {
          const text = e.target?.result as string;
          const workbook = XLSX.read(text, { type: "string", raw: true });
          const firstSheet = workbook.SheetNames[0];
          rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], {
            header: 1,
            raw: true,
          });
        }

        if (!rows.length) throw new Error("הקובץ ריק");

        const res = await fetch("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? "ייבוא נכשל");

        setImportMessage(
          `הייבוא הושלם בהצלחה! נקלטו ${json.count || json.imported} רשומות (כולל הערות ייחודיות).`
        );
        await mutate((key) => typeof key === "string" && key.startsWith("/api/reports"));
        await mutate("/api/reports/missing");
        await mutate("/api/overtime");
        await mutate("/api/reserve");
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "שגיאה בייבוא הנתונים");
      } finally {
        setImporting(false);
      }
    };

    reader.onerror = () => {
      setImportError("שגיאה בקריאת הקובץ מהמכשיר");
      setImporting(false);
    };

    if (isExcel) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file, "UTF-8");
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      processFile(file);
      event.target.value = "";
    }
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (importing) return;
    const file = event.dataTransfer.files?.[0];
    if (file) processFile(file);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ייבוא היסטוריית דיווחים (Excel / CSV)"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
              <UploadIcon className="h-4 w-4" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-800">
              ייבוא היסטוריית דיווחים (Excel / CSV)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            aria-label="סגירה"
            className="text-slate-400 hover:text-slate-600 disabled:opacity-40 cursor-pointer"
          >
            <XIcon />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            תוכל להעלות קובץ CSV או Excel כדי לייבא את כל דיווח השעות ההיסטורי שלך. המערכת מזהה
            אוטומטית כותרות עמודות (תאריך, כניסה, יציאה, סיווג, חופש, מחלה, מילואים, הערות, הערות
            ייחודיות) וכן את הגיליון הישן.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 border border-dashed border-slate-200">
            <div className="text-right">
              <p className="text-xs font-bold text-slate-700">רוצה להשתמש בתבנית נקייה?</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                הורד את קובץ ה-CSV המובנה ומלא את השעות.
              </p>
            </div>
            <a
              href={csvTemplateUrl}
              download="attendance_template.csv"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-brand-600 hover:bg-slate-50 shadow-sm whitespace-nowrap"
            >
              הורד תבנית CSV
            </a>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              if (!importing) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition ${
              isDragging
                ? "border-brand-500 bg-brand-50/60"
                : "border-slate-300 bg-slate-50/50 hover:border-brand-400 hover:bg-slate-50"
            }`}
          >
            <UploadIcon className="h-8 w-8 text-slate-400 mb-2" />
            <span className="text-sm font-bold text-slate-700">
              בחר קובץ CSV או Excel להעלאה
            </span>
            <span className="text-xs text-slate-400 mt-1">
              תומך ב-CSV, XLS, XLSX (גרור לכאן או לחץ לדפדוף)
            </span>
            <input
              type="file"
              accept=".csv,.xls,.xlsx"
              disabled={importing}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {importing && (
            <p className="text-center text-xs font-semibold text-brand-600 animate-pulse">
              מייבא נתונים... נא לא לסגור את החלון
            </p>
          )}

          {importMessage && (
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3.5 text-xs font-medium text-emerald-700 leading-normal">
              {importMessage}
            </div>
          )}

          {importError && (
            <div className="rounded-xl border border-red-100 bg-red-50/70 p-3.5 text-xs font-medium text-red-600">
              {importError}
            </div>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              {importMessage ? "סיום וסגירה" : "סגירה"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
