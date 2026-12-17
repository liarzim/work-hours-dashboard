import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_REQUESTS = 5;

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const entry = rateLimitStore.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (entry.count >= RATE_LIMIT_MAX_REQUESTS) {
    return true;
  }
  entry.count += 1;
  return false;
}

function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "unknown";
}

function buildResetEmailHtml(resetUrl: string): string {
  return `
    <div dir="rtl" style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background: #ffffff; color: #0f172a;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">איפוס סיסמה — ניהול דיווח שעות</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #475569;">
        התקבלה בקשה לאיפוס הסיסמה בחשבונך. אם לא ביקשת זאת, ניתן להתעלם מהודעה זו — הסיסמה שלך לא תשתנה.
      </p>
      <div style="margin: 24px 0;">
        <a href="${resetUrl}" style="display: inline-block; padding: 12px 24px; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 14px; border-radius: 10px;">
          אפס סיסמה עכשיו
        </a>
      </div>
      <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
        קישור זה הוא חד-פעמי ומוגבל בזמן. מטעמי אבטחה, אין להעביר הודעה זו לאף גורם אחר.
      </p>
    </div>
  `;
}

async function sendRecoveryEmail(to: string, resetUrl: string): Promise<void> {
  const subject = "איפוס סיסמה — ניהול דיווח שעות";
  const html = buildResetEmailHtml(resetUrl);
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER || "noreply@liarzi.com";

  // Option 1: Resend API (recommended for Vercel)
  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Resend error (${res.status}): ${text}`);
    }
    return;
  }

  // Option 2: Nodemailer SMTP (e.g., Gmail App Password)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from,
      to,
      subject,
      html,
    });
    return;
  }

  console.warn(
    "Password reset requested, but neither RESEND_API_KEY nor SMTP_USER/SMTP_PASS is configured."
  );
}

const GENERIC_SUCCESS_MESSAGE =
  "אם קיים חשבון המשויך לכתובת זו, נשלח אליו בדקות הקרובות מייל עם קישור לאיפוס הסיסמה.";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!rawEmail || !EMAIL_REGEX.test(rawEmail)) {
      return NextResponse.json(
        { error: "נא להזין כתובת אימייל תקינה" },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(request);
    if (isRateLimited(`ip:${clientIp}`) || isRateLimited(`email:${rawEmail}`)) {
      return NextResponse.json(
        { error: "נשלחו יותר מדי בקשות בזמן קצר. נא להמתין מספר דקות ולנסות שוב." },
        { status: 429 }
      );
    }

    const { origin } = new URL(request.url);
    const appOrigin = process.env.NEXT_PUBLIC_APP_URL || origin;

    const supabaseAdmin = createSupabaseAdminClient();
    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "recovery",
      email: rawEmail,
      options: {
        redirectTo: `${appOrigin}/reset-password`,
      },
    });

    if (error) {
      // Do not leak whether the user exists or not
      console.warn("Recovery link generation note:", error.message);
      return NextResponse.json({ ok: true, message: GENERIC_SUCCESS_MESSAGE });
    }

    const hashedToken = data?.properties?.hashed_token;
    if (hashedToken) {
      const resetUrl = `${appOrigin}/auth/confirm?token_hash=${encodeURIComponent(
        hashedToken
      )}&type=recovery&next=/reset-password`;
      await sendRecoveryEmail(rawEmail, resetUrl);
    }

    return NextResponse.json({ ok: true, message: GENERIC_SUCCESS_MESSAGE });
  } catch (err) {
    console.error("Forgot password error:", err);
    return NextResponse.json({ ok: true, message: GENERIC_SUCCESS_MESSAGE });
  }
}
