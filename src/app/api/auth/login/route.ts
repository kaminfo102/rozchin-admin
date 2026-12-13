import { NextRequest, NextResponse } from "next/server";
import {
  fsFetchPublicRemoteConfig,
  fsGetDoc,
  fsPatchDoc,
  fsTimestamp,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import {
  hashEmailCredId,
  mapUserDocToPublicDto,
  normalizeEmail,
  signSessionJwt,
  verifyPasswordScrypt,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (!isServerPersistenceConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "SERVER_UNCONFIGURED",
          message:
            "پیکربندی پایگاه‌داده در سرور تکمیل نشده است (Service Account).",
        },
        { status: 503 }
      );
    }

    const config = await fsFetchPublicRemoteConfig();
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
    const credSnap = await fsGetDoc(`auth_credentials/${emailCredId}`);
    const storedHash =
      typeof credSnap?.data.passwordHash === "string"
        ? credSnap.data.passwordHash
        : "";
    const userId =
      typeof credSnap?.data.userId === "string" ? credSnap.data.userId : "";

    if (!credSnap || !userId || !verifyPasswordScrypt(rawPassword, storedHash)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CREDENTIALS",
          message: "ایمیل یا رمز عبور اشتباه است.",
        },
        { status: 401 }
      );
    }

    const userSnap = await fsGetDoc(`users/${userId}`);
    if (!userSnap) {
      return NextResponse.json(
        {
          ok: false,
          code: "ACCOUNT_NOT_FOUND",
          message: "اطلاعات حساب یافت نشد.",
        },
        { status: 404 }
      );
    }

    if (userSnap.data.accountStatus === "SUSPENDED") {
      return NextResponse.json(
        {
          ok: false,
          code: "SUSPENDED",
          message: "دسترسی این حساب کاربری توسط مدیریت محدود شده است.",
          adminNote:
            typeof userSnap.data.adminNote === "string"
              ? userSnap.data.adminNote
              : null,
        },
        { status: 403 }
      );
    }

    const nowTs = fsTimestamp();
    await fsPatchDoc(
      `users/${userId}`,
      { lastActiveAt: nowTs, updatedAt: nowTs },
      ["lastActiveAt", "updatedAt"]
    );

    const userDto = mapUserDocToPublicDto(userId, "EMAIL", userSnap.data);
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
