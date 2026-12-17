import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAdminByPassword,
  findActiveAdminByPhone,
  signAdminJwt,
} from "@/lib/adminAuth";
import { pgLogAdminAction } from "@/lib/postgres";
import { verifyOtpChallenge } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: unknown;
      email?: unknown;
      password?: unknown;
      mobile?: unknown;
      code?: unknown;
      challengeToken?: unknown;
      verificationId?: unknown;
    };

    const mode = String(body.mode ?? "password");

    if (mode === "otp") {
      const verify = await verifyOtpChallenge({
        challengeToken: String(body.challengeToken ?? ""),
        verificationId: String(body.verificationId ?? ""),
        rawMobile: String(body.mobile ?? ""),
        rawCode: String(body.code ?? ""),
      });

      if (!verify.ok) {
        return NextResponse.json(
          { ok: false, message: verify.message },
          { status: 401 }
        );
      }

      const principal = await findActiveAdminByPhone(verify.mobile);
      if (!principal) {
        return NextResponse.json(
          { ok: false, message: "حساب مدیر فعالی برای این شماره یافت نشد." },
          { status: 403 }
        );
      }

      const { token, expiresAtMillis } = signAdminJwt(principal);
      await pgLogAdminAction({
        actorEmail: principal.email,
        action: "ADMIN_LOGIN_OTP",
        target: principal.email,
        summary: "ورود مدیر به پنل از طریق کد پیامکی تایید شد.",
        severity: "INFO",
      });

      return NextResponse.json({
        ok: true,
        accessToken: token,
        expiresAtMillis,
        admin: principal,
      });
    }

    const email = String(body.email ?? "");
    const password = String(body.password ?? "");
    const principal = await authenticateAdminByPassword(email, password);
    if (!principal) {
      return NextResponse.json(
        { ok: false, message: "ایمیل یا رمز عبور مدیریت نادرست است." },
        { status: 401 }
      );
    }

    const { token, expiresAtMillis } = signAdminJwt(principal);
    await pgLogAdminAction({
      actorEmail: principal.email,
      action: "ADMIN_LOGIN_PASSWORD",
      target: principal.email,
      summary: "ورود مدیر به پنل با ایمیل و رمز عبور انجام شد.",
      severity: "INFO",
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      admin: principal,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا هنگام بررسی اطلاعات ورود." },
      { status: 500 }
    );
  }
}
