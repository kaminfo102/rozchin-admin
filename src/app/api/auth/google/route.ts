import { NextRequest, NextResponse } from "next/server";
import {
  fsFetchPublicRemoteConfig,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import {
  IncomingProfilePrefs,
  SuspendedAccountError,
  authenticateUserRequest,
  resolveOrCreateGoogleUser,
  signSessionJwt,
  verifyGoogleIdTokenServerSide,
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
    if (!config.googleSignInEnabled) {
      return NextResponse.json(
        {
          ok: false,
          code: "GOOGLE_SIGNIN_DISABLED",
          message: "ورود با حساب گوگل در حال حاضر از پنل غیرفعال است.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      idToken?: unknown;
      profile?: IncomingProfilePrefs;
    };

    const idToken = String(body.idToken ?? "").trim();
    if (!idToken) {
      return NextResponse.json(
        {
          ok: false,
          code: "MISSING_TOKEN",
          message: "توکن تایید گوگل ارسال نشده است.",
        },
        { status: 400 }
      );
    }

    const googleIdentity = await verifyGoogleIdTokenServerSide(idToken);

    let existingSessionUid: string | null = null;
    if (req.headers.get("authorization")?.startsWith("Bearer ")) {
      const auth = await authenticateUserRequest(req, {
        checkModeration: false,
      });
      if (auth.ok) {
        existingSessionUid = auth.claims.sub;
      }
    }

    const resolved = await resolveOrCreateGoogleUser({
      googleIdentity,
      prefs: body.profile,
      existingSessionUid,
    });

    const { token, expiresAtMillis } = signSessionJwt({
      sub: resolved.user.userId,
      provider: "GOOGLE",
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
        code: "GOOGLE_VERIFY_FAILED",
        message:
          err instanceof Error
            ? err.message
            : "بررسی توکن گوگل در سرور ناموفق بود.",
      },
      { status: 401 }
    );
  }
}
