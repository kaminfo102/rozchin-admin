import { NextRequest, NextResponse } from "next/server";
import { isServerPersistenceConfigured } from "@/lib/firestoreServer";
import {
  IncomingProfilePrefs,
  SuspendedAccountError,
  authenticateUserRequest,
  resolveOrCreatePhoneUser,
  signSessionJwt,
  verifyOtpChallenge,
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

    const body = (await req.json().catch(() => ({}))) as {
      challengeToken?: unknown;
      verificationId?: unknown;
      mobile?: unknown;
      code?: unknown;
      profile?: IncomingProfilePrefs;
    };

    const verify = await verifyOtpChallenge({
      challengeToken: String(body.challengeToken ?? ""),
      verificationId: String(body.verificationId ?? ""),
      rawMobile: String(body.mobile ?? ""),
      rawCode: String(body.code ?? ""),
    });

    if (!verify.ok) {
      const status =
        verify.code === "TOO_MANY_ATTEMPTS"
          ? 429
          : verify.code === "EXPIRED_OR_MISSING"
            ? 410
            : 400;
      return NextResponse.json(
        {
          ok: false,
          code: verify.code,
          message: verify.message,
        },
        { status }
      );
    }

    // Preserve active session if user is linking a phone number to an existing account
    let existingSessionUid: string | null = null;
    if (req.headers.get("authorization")?.startsWith("Bearer ")) {
      const auth = await authenticateUserRequest(req, {
        checkModeration: false,
      });
      if (auth.ok) {
        existingSessionUid = auth.claims.sub;
      }
    }

    const resolved = await resolveOrCreatePhoneUser({
      normalizedMobile: verify.mobile,
      prefs: body.profile,
      existingSessionUid,
    });

    const { token, expiresAtMillis } = signSessionJwt({
      sub: resolved.user.userId,
      provider: "PHONE",
      email: resolved.user.email,
      phone: resolved.user.phoneNumber,
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      isNewAccount: resolved.isNewAccount,
      user: resolved.user,
    });
  } catch (err) {
    if (err instanceof SuspendedAccountError) {
      return NextResponse.json(
        {
          ok: false,
          code: "SUSPENDED",
          message: err.message,
          adminNote: err.adminNote,
        },
        { status: 403 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "تایید کد و ایجاد نشست ناموفق بود. دوباره تلاش کنید.",
      },
      { status: 500 }
    );
  }
}
