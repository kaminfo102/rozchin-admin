import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { pgGetServerSmsApiKey, pgLogAdminAction } from "@/lib/postgres";
import { normalizeIranMobile } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

function validateSmsGatewayUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "api.sms.ir" || host.endsWith(".sms.ir")) {
      return parsed;
    }
    if (
      parsed.pathname === "/api/otp/send" ||
      parsed.pathname === "/api/auth/otp/send"
    ) {
      return new URL("https://api.sms.ir/v1/send/verify");
    }
    return null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست احراز هویت مدیریت معتبر نیست." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const mobile = normalizeIranMobile(String(body.mobile ?? ""));
    if (!mobile) {
      return NextResponse.json(
        { ok: false, message: "شماره موبایل معتبر نیست (مثال: 09123456789)." },
        { status: 400 }
      );
    }

    const templateId = Number(body.templateId);
    if (
      !Number.isInteger(templateId) ||
      templateId < 1 ||
      templateId > 99999999
    ) {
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

    const otpLength = Math.min(
      8,
      Math.max(4, Math.trunc(Number(body.otpLength) || 6))
    );
    const gatewayUrl = validateSmsGatewayUrl(
      String(body.gatewayUrl ?? "https://api.sms.ir/v1/send/verify")
    );
    if (!gatewayUrl) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "فقط درگاه رسمی HTTPS با دامنه sms.ir برای ارسال تستی مجاز است.",
        },
        { status: 400 }
      );
    }

    const bodyKey = String(body.apiKey ?? "").trim();
    const apiKey = bodyKey || (await pgGetServerSmsApiKey());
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
      await pgLogAdminAction({
        actorEmail: admin.email,
        action: "TEST_SMS_DISPATCH",
        target: mobile,
        summary: `پیامک تستی با قالب ${templateId} ارسال شد.`,
        severity: "INFO",
      });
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
