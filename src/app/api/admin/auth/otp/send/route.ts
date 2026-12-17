import { NextRequest, NextResponse } from "next/server";
import { findActiveAdminByPhone } from "@/lib/adminAuth";
import {
  pgFetchPublicRemoteConfig,
  pgGetServerSmsApiKey,
} from "@/lib/postgres";
import {
  checkOtpSendCooldown,
  createOtpChallenge,
  generateNumericOtp,
  maskPhoneNumber,
  normalizeIranMobile,
  recordOtpSendRate,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

const SMS_IR_VERIFY_URL = "https://api.sms.ir/v1/send/verify";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mobile?: unknown;
    };
    const mobile = normalizeIranMobile(String(body.mobile ?? ""));
    if (!mobile) {
      return NextResponse.json(
        { ok: false, message: "شماره موبایل معتبر وارد کنید." },
        { status: 400 }
      );
    }

    const admin = await findActiveAdminByPhone(mobile);
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "این شماره موبایل برای هیچ مدیر فعالی ثبت نشده است.",
        },
        { status: 403 }
      );
    }

    const config = await pgFetchPublicRemoteConfig();
    const cooldown = checkOtpSendCooldown(
      `admin:${mobile}`,
      config.smsResendCooldownSeconds
    );
    if (!cooldown.allowed) {
      return NextResponse.json(
        {
          ok: false,
          message: `لطفاً ${cooldown.retryAfterSeconds} ثانیه صبر کنید.`,
        },
        { status: 429 }
      );
    }

    const apiKey = await pgGetServerSmsApiKey();
    if (!apiKey) {
      return NextResponse.json(
        {
          ok: false,
          message: "کلید پیامک در سرور (SMS_IR_API_KEY) تنظیم نشده است.",
        },
        { status: 503 }
      );
    }

    const code = generateNumericOtp(config.smsOtpLength);
    const templateId =
      Number.isInteger(config.smsTemplateId) && config.smsTemplateId > 0
        ? config.smsTemplateId
        : 759122;
    const paramName = config.smsOtpParamName.trim() || "Code";

    const upstream = await fetch(SMS_IR_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-KEY": apiKey,
      },
      body: JSON.stringify({
        mobile,
        templateId,
        parameters: [{ name: paramName, value: code }],
      }),
      cache: "no-store",
    });

    const upstreamData = (await upstream.json().catch(() => ({}))) as {
      status?: number;
      message?: string;
    };
    if (!upstream.ok || upstreamData.status !== 1) {
      return NextResponse.json(
        {
          ok: false,
          message: upstreamData.message || "ارسال پیامک تایید مدیر انجام نشد.",
        },
        { status: 502 }
      );
    }

    recordOtpSendRate(`admin:${mobile}`);

    const challenge = await createOtpChallenge({
      mobile,
      code,
      ttlSeconds: config.smsOtpExpirySeconds,
      maxAttempts: config.smsMaxAttempts,
    });

    return NextResponse.json({
      ok: true,
      verificationId: challenge.verificationId,
      challengeToken: challenge.challengeToken,
      maskedPhone: maskPhoneNumber(mobile),
      expiresInSeconds: config.smsOtpExpirySeconds,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در ارسال کد پیامکی مدیر." },
      { status: 500 }
    );
  }
}
