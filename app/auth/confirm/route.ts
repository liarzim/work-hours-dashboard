import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * GET /auth/confirm — verifies a Supabase token_hash (e.g. password recovery)
 * server-side, establishes a session cookie, and redirects safely to `next`.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const rawNext = searchParams.get("next") ?? "/";

  const safeNext =
    typeof rawNext === "string" &&
    rawNext.startsWith("/") &&
    !rawNext.startsWith("//") &&
    !rawNext.startsWith("/\\")
      ? rawNext
      : "/";

  if (token_hash && type) {
    try {
      const supabase = createSupabaseServerClient();
      const { error } = await supabase.auth.verifyOtp({
        type,
        token_hash,
      });
      if (!error) {
        return NextResponse.redirect(`${origin}${safeNext}`);
      }
      console.error("OTP verification error:", error.message);
    } catch (err) {
      console.error("OTP verification exception:", err);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=invalid_recovery_link`);
}
