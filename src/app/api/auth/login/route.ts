import { NextRequest, NextResponse } from "next/server";
import {
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
} from "@/lib/postgres";
import {
  hashEmailCredId,
  mapUserRowToPublicDto,
  normalizeEmail,
  signSessionJwt,
  verifyPasswordScrypt,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "SERVER_UNCONFIGURED",
          message: "پیکربندی پایگاه‌داده در سرور تکمیل نشده است (DATABASE_URL).",
        },
        { status: 503 }
      );
    }

    const config = await pgFetchPublicRemoteConfig();
    if (!config.emailAuthEnabled) {
      return NextResponse.json(
        {
          ok: false,
          code: "EMAIL_AUTH_DISABLED",
          message: "ورود با ایمیل در حال حاضر غیرفعال است.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      email?: unknown;
      password?: unknown;
    };

    const email = normalizeEmail(String(body.email ?? ""));
    const rawPassword = String(body.password ?? "");
    if (!email || rawPassword.length < 1) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CREDENTIALS",
          message: "ایمیل یا رمز عبور نامعتبر است.",
        },
        { status: 400 }
      );
    }

    const emailCredId = hashEmailCredId(email);
    const credRes = await pgQuery(
      "SELECT user_id, password_hash FROM auth_credentials WHERE cred_id = $1 LIMIT 1",
      [emailCredId]
    );
    const credRow = credRes.rows[0];
    const storedHash =
      typeof credRow?.password_hash === "string" ? credRow.password_hash : "";
    const userId =
      typeof credRow?.user_id === "string" ? credRow.user_id : "";

    if (!credRow || !userId || !verifyPasswordScrypt(rawPassword, storedHash)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CREDENTIALS",
          message: "ایمیل یا رمز عبور اشتباه است.",
        },
        { status: 401 }
      );
    }

    const userRes = await pgQuery(
      "SELECT * FROM users WHERE user_id = $1 LIMIT 1",
      [userId]
    );
    const userRow = userRes.rows[0];
    if (!userRow) {
      return NextResponse.json(
        {
          ok: false,
          code: "ACCOUNT_NOT_FOUND",
          message: "اطلاعات حساب یافت نشد.",
        },
        { status: 404 }
      );
    }

    if (userRow.account_status === "SUSPENDED") {
      return NextResponse.json(
        {
          ok: false,
          code: "SUSPENDED",
          message: "دسترسی این حساب کاربری توسط مدیریت محدود شده است.",
          adminNote:
            typeof userRow.admin_note === "string" ? userRow.admin_note : null,
        },
        { status: 403 }
      );
    }

    await pgQuery(
      "UPDATE users SET last_active_at = NOW(), updated_at = NOW() WHERE user_id = $1",
      [userId]
    );

    const userDto = mapUserRowToPublicDto(userId, "EMAIL", userRow);
    const { token, expiresAtMillis } = signSessionJwt({
      sub: userId,
      provider: "EMAIL",
      email: userDto.email,
      phone: userDto.phoneNumber,
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      isNewAccount: false,
      user: userDto,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "خطا هنگام ورود با ایمیل رخ داد.",
      },
      { status: 500 }
    );
  }
}
