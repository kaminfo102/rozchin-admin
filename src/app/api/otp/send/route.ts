import { NextRequest, NextResponse } from "next/server";

const SMS_IR_VERIFY_URL = "https://api.sms.ir/v1/send/verify";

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

/**
 * Optional HTTPS SMS relay endpoint when the Admin Panel is deployed to Vercel/HTTPS.
 * Configure `SMS_IR_API_KEY` in the web host's environment variables and set `smsGatewayUrl`
 * in Admin Panel to `https://<your-domain>/api/otp/send` to rotate SMS keys without an APK rebuild.
 */
export async function POST(req: NextRequest) {
  try {
    const serverApiKey = process.env.SMS_IR_API_KEY?.trim() || "";
    if (!serverApiKey) {
      return NextResponse.json(
        { status: -1, message: "Server SMS_IR_API_KEY is not configured." },
        { status: 503 }
      );
    }

    const body = (await req.json()) as {
      mobile?: unknown;
      templateId?: unknown;
      parameters?: unknown;
    };

    const mobile = normalizeIranMobile(String(body.mobile ?? ""));
    if (!mobile) {
      return NextResponse.json(
        { status: -1, message: "Invalid Iran mobile number." },
        { status: 400 }
      );
    }

    const templateId = Number(body.templateId);
    if (!Number.isInteger(templateId) || templateId < 1 || templateId > 99999999) {
      return NextResponse.json(
        { status: -1, message: "Invalid templateId." },
        { status: 400 }
      );
    }

    const rawParams = Array.isArray(body.parameters) ? body.parameters.slice(0, 3) : [];
    const parameters = rawParams
      .filter((p): p is { name?: unknown; value?: unknown } => typeof p === "object" && p !== null)
      .map((p) => ({
        name: String(p.name ?? "").trim().slice(0, 32),
        value: String(p.value ?? "").trim().slice(0, 64),
      }))
      .filter((p) => p.name.length > 0 && p.value.length > 0);

    if (parameters.length === 0) {
      return NextResponse.json(
        { status: -1, message: "OTP parameters are required." },
        { status: 400 }
      );
    }

    const upstream = await fetch(SMS_IR_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-KEY": serverApiKey,
      },
      body: JSON.stringify({ mobile, templateId, parameters }),
      cache: "no-store",
    });

    const data = await upstream.json().catch(() => ({
      status: -1,
      message: `Upstream HTTP ${upstream.status}`,
    }));
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { status: -1, message: "SMS relay failed." },
      { status: 500 }
    );
  }
}
