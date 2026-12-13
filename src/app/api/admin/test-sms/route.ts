import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_EMAIL, FIREBASE_WEB_API_KEY, FIRESTORE_DATABASE_ID, PROJECT_ID } from "@/lib/firebase";

function normalizeIranMobile(raw: string): string | null {
  const ascii = raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s\-()]/g, "");

  let local = ascii;
  if (ascii.startsWith("+98")) local = "0" + ascii.slice(3);
  else if (ascii.startsWith("0098")) local = "0" + ascii.slice(4);
  else if (ascii.startsWith("98") && ascii.length === 12) local = "0" + ascii.slice(2);
  else if (ascii.startsWith("9") && ascii.length === 10) local = "0" + ascii;

  return /^09\d{9}$/.test(local) ? local : null;
}

function validateSmsGatewayUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "api.sms.ir" || host.endsWith(".sms.ir")) {
      return parsed;
    }
    if (parsed.pathname === "/api/otp/send" || parsed.pathname === "/api/auth/otp/send") {
      return new URL("https://api.sms.ir/v1/send/verify");
    }
    return null;
  } catch {
    return null;
  }
}

async function verifyAdminIdToken(
  idToken: string
): Promise<{ email: string } | null> {
  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      cache: "no-store",
    }
  );
  if (!lookupRes.ok) return null;
  const data = (await lookupRes.json()) as {
    users?: Array<{ email?: string; emailVerified?: boolean }>;
  };
  const user = data.users?.[0];
  if (!user?.email || user.emailVerified !== true) return null;
  const normalizedEmail = user.email.trim().toLowerCase();
  if (normalizedEmail === ADMIN_EMAIL.toLowerCase()) {
    return { email: normalizedEmail };
  }

  // Check super-admin-managed Firestore RBAC allowlist with caller's ID token
  const allowRes = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/admin_allowlist/${encodeURIComponent(user.email)}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    }
  );
  if (!allowRes.ok) return null;
  const docJson = (await allowRes.json()) as {
    fields?: { active?: { booleanValue?: boolean } };
  };
  if (docJson.fields?.active?.booleanValue === true) {
    return { email: normalizedEmail };
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!idToken) {
      return NextResponse.json(
        { ok: false, message: "نشست احراز هویت معتبر نیست." },
        { status: 401 }
      );
    }

    const admin = await verifyAdminIdToken(idToken);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "شما مجوز ارسال پیامک تستی ندارید." },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const mobile = normalizeIranMobile(String(body.mobile ?? ""));
    if (!mobile) {
      return NextResponse.json(
        { ok: false, message: "شماره موبایل معتبر نیست (مثال: 09123456789)." },
        { status: 400 }
      );
    }

    const templateId = Number(body.templateId);
    if (!Number.isInteger(templateId) || templateId < 1 || templateId > 99999999) {
      return NextResponse.json(
        { ok: false, message: "کد قالب sms.ir نامعتبر است." },
        { status: 400 }
      );
    }

    const paramName = String(body.paramName ?? "Code").trim();
    if (!paramName || paramName.length > 32) {
      return NextResponse.json(
        { ok: false, message: "نام پارامتر کد نامعتبر است." },
        { status: 400 }
      );
    }

    const otpLength = Math.min(8, Math.max(4, Math.trunc(Number(body.otpLength) || 6)));
    const gatewayUrl = validateSmsGatewayUrl(
      String(body.gatewayUrl ?? "https://api.sms.ir/v1/send/verify")
    );
    if (!gatewayUrl) {
      return NextResponse.json(
        {
          ok: false,
          message: "فقط درگاه رسمی HTTPS با دامنه sms.ir برای ارسال تستی مجاز است.",
        },
        { status: 400 }
      );
    }

    const apiKey =
      String(body.apiKey ?? "").trim() ||
      process.env.SMS_IR_API_KEY?.trim() ||
      "";
    if (!apiKey || apiKey.length > 200) {
      return NextResponse.json(
        { ok: false, message: "کلید API پیامک sms.ir وارد نشده است." },
        { status: 400 }
      );
    }

    const minVal = 10 ** (otpLength - 1);
    const maxVal = 10 ** otpLength - 1;
    const testCode = String(crypto.randomInt(minVal, maxVal + 1));

    const smsRes = await fetch(gatewayUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-KEY": apiKey,
      },
      body: JSON.stringify({
        mobile,
        templateId,
        parameters: [{ name: paramName, value: testCode }],
      }),
      cache: "no-store",
    });

    const smsJson = (await smsRes.json().catch(() => ({}))) as {
      status?: number;
      message?: string;
    };

    if (smsRes.ok && smsJson.status === 1) {
      return NextResponse.json({
        ok: true,
        message: `پیامک تستی (${otpLength} رقمی) توسط ${admin.email} به ${mobile} ارسال شد.`,
      });
    }

    return NextResponse.json(
      {
        ok: false,
        message: smsJson.message || `خطا از درگاه پیامک (HTTP ${smsRes.status})`,
      },
      { status: 502 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطای داخلی سرور هنگام تست پیامک." },
      { status: 500 }
    );
  }
}
