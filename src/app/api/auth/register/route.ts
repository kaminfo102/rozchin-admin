import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  fsFetchPublicRemoteConfig,
  fsFindUsersByField,
  fsGetDoc,
  fsPatchDoc,
  fsSetDoc,
  fsTimestamp,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import {
  IncomingProfilePrefs,
  authenticateUserRequest,
  hashEmailCredId,
  hashPasswordScrypt,
  mapUserDocToPublicDto,
  normalizeEmail,
  signSessionJwt,
  validatePassword,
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
          message: "ثبت‌نام با ایمیل در حال حاضر از پنل غیرفعال است.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
      profile?: IncomingProfilePrefs;
    };

    const email = normalizeEmail(String(body.email ?? ""));
    if (!email) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_EMAIL",
          message: "فرمت ایمیل واردشده معتبر نیست.",
        },
        { status: 400 }
      );
    }

    const rawPassword = String(body.password ?? "");
    const passError = validatePassword(rawPassword);
    if (passError) {
      return NextResponse.json(
        {
          ok: false,
          code: "WEAK_PASSWORD",
          message: passError,
        },
        { status: 400 }
      );
    }

    const emailCredId = hashEmailCredId(email);
    const existingCred = await fsGetDoc(`auth_credentials/${emailCredId}`);
    if (existingCred) {
      return NextResponse.json(
        {
          ok: false,
          code: "EMAIL_EXISTS",
          message: "این ایمیل قبلاً ثبت شده است؛ لطفاً از بخش ورود وارد شوید.",
        },
        { status: 409 }
      );
    }

    // Check if an existing authenticated phone session wants to attach this email+password
    let callerUid: string | null = null;
    if (req.headers.get("authorization")?.startsWith("Bearer ")) {
      const auth = await authenticateUserRequest(req);
      if (auth.ok) {
        callerUid = auth.claims.sub;
      }
    }

    const existingEmailUsers = await fsFindUsersByField("email", email, 1);
    if (existingEmailUsers.length > 0 && existingEmailUsers[0].id !== callerUid) {
      return NextResponse.json(
        {
          ok: false,
          code: "EMAIL_EXISTS",
          message:
            "این ایمیل قبلاً ثبت شده است. لطفاً با همان حساب وارد شوید.",
        },
        { status: 409 }
      );
    }

    const nowTs = fsTimestamp();
    const passwordHash = hashPasswordScrypt(rawPassword);
    const rawName = String(
      body.displayName ?? body.profile?.displayName ?? ""
    )
      .trim()
      .slice(0, 80);

    let userId: string;
    let userData: Record<string, unknown>;
    let isNewAccount = true;

    if (callerUid) {
      const callerSnap = await fsGetDoc(`users/${callerUid}`);
      if (callerSnap) {
        isNewAccount = false;
        userId = callerSnap.id;
        userData = callerSnap.data;
        const patchFields: Record<string, unknown> = {
          email,
          lastActiveAt: nowTs,
          updatedAt: nowTs,
        };
        const mask = ["email", "lastActiveAt", "updatedAt"];
        if (rawName && (!userData.displayName || userData.displayName === "کاربر روزچین")) {
          patchFields.displayName = rawName;
          userData.displayName = rawName;
          mask.push("displayName");
        }
        userData.email = email;
        await fsPatchDoc(`users/${userId}`, patchFields, mask);
      } else {
        userId = callerUid;
        userData = {
          userId,
          displayName: rawName || email.split("@")[0].slice(0, 40) || "کاربر روزچین",
          email,
          phoneNumber: null,
          roleTitle: null,
          bio: null,
          avatarColorIndex: Number(body.profile?.avatarColorIndex ?? 0) || 0,
          language: body.profile?.language === "EN" ? "EN" : "FA",
          themeMode: body.profile?.themeMode === "DARK" ? "DARK" : "LIGHT",
          accentPalette: "MINT",
          accountStatus: "ACTIVE",
          sessionCount: 1,
          lastActiveAt: nowTs,
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        await fsSetDoc(`users/${userId}`, userData);
      }
    } else {
      const hash = crypto
        .createHash("sha256")
        .update(`roozchin_uid_v1:em:${email}`, "utf8")
        .digest("hex")
        .slice(0, 28);
      userId = `usr_em_${hash}`;
      userData = {
        userId,
        displayName: rawName || email.split("@")[0].slice(0, 40) || "کاربر روزچین",
        email,
        phoneNumber: null,
        roleTitle:
          typeof body.profile?.roleTitle === "string" && body.profile.roleTitle.trim()
            ? body.profile.roleTitle.trim().slice(0, 80)
            : null,
        bio:
          typeof body.profile?.bio === "string" && body.profile.bio.trim()
            ? body.profile.bio.trim().slice(0, 300)
            : null,
        avatarColorIndex: Math.min(
          Math.max(Math.trunc(Number(body.profile?.avatarColorIndex ?? 0) || 0), 0),
          10
        ),
        language: body.profile?.language === "EN" ? "EN" : "FA",
        themeMode: ["LIGHT", "DARK", "SYSTEM"].includes(String(body.profile?.themeMode))
          ? String(body.profile?.themeMode)
          : "LIGHT",
        accentPalette: [
          "VIOLET",
          "MINT",
          "INDIGO",
          "TEAL",
          "CORAL",
          "AMBER",
          "ROSE",
        ].includes(String(body.profile?.accentPalette))
          ? String(body.profile?.accentPalette)
          : "MINT",
        accountStatus: "ACTIVE",
        sessionCount: 1,
        lastActiveAt: nowTs,
        createdAt: nowTs,
        updatedAt: nowTs,
      };
      await fsSetDoc(`users/${userId}`, userData);
    }

    await fsSetDoc(`auth_credentials/${emailCredId}`, {
      credId: emailCredId,
      provider: "EMAIL",
      userId,
      email,
      passwordHash,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    const { token, expiresAtMillis } = signSessionJwt({
      sub: userId,
      provider: "EMAIL",
      email,
      phone:
        typeof userData.phoneNumber === "string" ? userData.phoneNumber : null,
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      isNewAccount,
      user: mapUserDocToPublicDto(userId, "EMAIL", userData),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "خطا هنگام ثبت‌نام حساب رخ داد. دوباره تلاش کنید.",
      },
      { status: 500 }
    );
  }
}
