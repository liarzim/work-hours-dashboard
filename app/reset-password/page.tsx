"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { ShieldIcon, ArrowLeftIcon } from "@/components/Icons";

function evaluateStrength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (!pw) {
    return { width: "0%", color: "bg-transparent", label: "יש להזין לפחות 8 תווים" };
  }
  if (score <= 1) {
    return { width: "25%", color: "bg-red-500", label: "חלשה — מומלץ לשלב אותיות ומספרים" };
  }
  if (score === 2) {
    return { width: "50%", color: "bg-amber-500", label: "בינונית — כדאי להוסיף סימן מיוחד או אות גדולה" };
  }
  if (score === 3) {
    return { width: "75%", color: "bg-brand-500", label: "טובה" };
  }
  return { width: "100%", color: "bg-emerald-500", label: "חזקה מאוד" };
}

export default function ResetPasswordPage() {
  const router = useRouter();
  const supabase = createSupabaseClient();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      if (!data?.user) {
        router.replace("/login?error=invalid_recovery_link");
        return;
      }
      setCheckingSession(false);
    });
    return () => {
      active = false;
    };
  }, [router, supabase]);

  const strength = evaluateStrength(password);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("הסיסמה חייבת להכיל לפחות 8 תווים.");
      return;
    }
    if (password !== confirmPassword) {
      setError("הסיסמאות אינן תואמות.");
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) {
        throw updateError;
      }

      // Invalidate all active sessions globally for security, then prompt fresh login
      await supabase.auth.signOut({ scope: "global" });
      router.replace("/login?reset=success");
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "שגיאה בעדכון הסיסמה. ייתכן שפג תוקף הקישור.");
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4" style={{ direction: "rtl" }}>
        <div className="text-sm font-medium text-slate-500">מאמת קישור איפוס...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 sm:px-6 lg:px-8" style={{ direction: "rtl" }}>
      <div className="w-full max-w-md space-y-6 rounded-3xl border border-slate-100 bg-white p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-100">
            <ShieldIcon className="h-8 w-8" />
          </div>
          <h2 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
            הגדרת סיסמה חדשה
          </h2>
          <p className="mt-1.5 text-sm text-slate-500">
            בחר סיסמה חזקה לחשבונך. לאחר השמירה כל ההתחברויות הקודמות ינותקו.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-600">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-500">סיסמה חדשה</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              placeholder="לפחות 8 תווים"
            />
            <div className="mt-2 space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${strength.color}`}
                  style={{ width: strength.width }}
                />
              </div>
              <p className="text-xs text-slate-500">{strength.label}</p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500">אימות סיסמה חדשה</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              placeholder="הזן שוב את הסיסמה"
            />
            {confirmPassword.length > 0 && (
              <p
                className={`mt-1 text-xs ${
                  password === confirmPassword ? "text-emerald-600" : "text-red-500"
                }`}
              >
                {password === confirmPassword ? "הסיסמאות תואמות" : "הסיסמאות אינן תואמות"}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-brand-700 disabled:opacity-60"
          >
            {loading ? "מעדכן סיסמה..." : "שמור סיסמה חדשה"}
            <ArrowLeftIcon className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
