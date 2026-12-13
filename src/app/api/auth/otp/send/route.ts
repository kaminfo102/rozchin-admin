import { NextRequest, NextResponse } from "next/server";
import {
  fsFetchPublicRemoteConfig,
  getServerSmsApiKey,
} from "@/lib/firestoreServer";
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
        {
          ok: false,
          code: "INVALID_PHONE",
          message: "شماره موبایل واردشده معتبر نیست.",
        },
        { status: 400 }
      );
    }

    const config = await fsFetchPublicRemoteConfig();
    if (!config.phoneOtpEnabled) {
      return NextResponse.json(
        {
          ok: false,
          code: "PHONE_OTP_DISABLED",
          message:
            config.smsDisabledMessage.trim() ||
            "ورود با شماره موبایل در حال حاضر غیرفعال است.",
        },
        { status: 403 }
      );
    }

    const cooldown = checkOtpSendCooldown(
      mobile,
      config.smsResendCooldownSeconds
    );
    if (!cooldown.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          retryAfterSeconds: cooldown.retryAfterSeconds,
          message: `لطفاً ${cooldown.retryAfterSeconds} ثانیه صبر کنید و سپس دوباره تلاش کنید.`,
        },
        { status: 429 }
      );
    }

    const apiKey = await getServerSmsApiKey();
    if (!apiKey || apiKey === "YOUR_SMS_IR_API_KEY") {
      return NextResponse.json(
        {
          ok: false,
          code: "SMS_UNCONFIGURED",
          message: "سرویس ارسال پیامک در سرور پیکربندی نشده است.",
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
          code: "SMS_GATEWAY_ERROR",
          message:
            upstreamData.message ||
            "ارسال پیامک تایید انجام نشد. لطفاً لحظاتی دیگر تلاش کنید.",
        },
        { status: upstream.ok ? 502 : upstream.status }
      );
    }

    recordOtpSendRate(mobile);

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
      normalizedMobile: mobile,
      maskedPhone: maskPhoneNumber(mobile),
      expiresInSeconds: config.smsOtpExpirySeconds,
      resendCooldownSeconds: config.smsResendCooldownSeconds,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "خطای غیرمنتظره در ارسال کد تایید رخ داد.",
      },
      { status: 500 }
    );
  }
}
