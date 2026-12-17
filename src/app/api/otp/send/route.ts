import { NextRequest, NextResponse } from "next/server";
import { pgGetServerSmsApiKey } from "@/lib/postgres";
import { normalizeIranMobile } from "@/lib/serverAuth";

const SMS_IR_VERIFY_URL = "https://api.sms.ir/v1/send/verify";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const serverApiKey = await pgGetServerSmsApiKey();
    if (!serverApiKey) {
      return NextResponse.json(
        { status: -1, message: "Server SMS_IR_API_KEY is not configured." },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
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
