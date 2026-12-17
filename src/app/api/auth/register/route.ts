import { NextRequest, NextResponse } from "next/server";
import {
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
} from "@/lib/postgres";
import {
  IncomingProfilePrefs,
  authenticateUserRequest,
  hashEmailCredId,
  hashPasswordScrypt,
  makeDeterministicUserId,
  mapUserRowToPublicDto,
  normalizeEmail,
  sanitizeProfilePrefs,
  signSessionJwt,
  validatePassword,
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
    const existingCred = await pgQuery(
      "SELECT cred_id FROM auth_credentials WHERE cred_id = $1 LIMIT 1",
      [emailCredId]
    );
    if (existingCred.rows.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          code: "EMAIL_EXISTS",
          message: "این ایمیل قبلاً ثبت شده است؛ لطفاً از بخش ورود وارد شوید.",
        },
        { status: 409 }
      );
    }

    // Support linking email+password to an already authenticated phone session
    let callerUid: string | null = null;
    if (req.headers.get("authorization")?.startsWith("Bearer ")) {
      const auth = await authenticateUserRequest(req);
      if (auth.ok) {
        callerUid = auth.claims.sub;
      }
    }

    const existingEmailUsers = await pgQuery(
      "SELECT user_id FROM users WHERE email = $1 LIMIT 1",
      [email]
    );
    if (
      existingEmailUsers.rows.length > 0 &&
      String(existingEmailUsers.rows[0].user_id) !== callerUid
    ) {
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

    const passwordHash = hashPasswordScrypt(rawPassword);
    const rawName = String(body.displayName ?? body.profile?.displayName ?? "")
      .trim()
      .slice(0, 80);

    let userId: string;
    let userRow: Record<string, unknown>;
    let isNewAccount = true;

    if (callerUid) {
      const callerRes = await pgQuery(
        "SELECT * FROM users WHERE user_id = $1 LIMIT 1",
        [callerUid]
      );
      if (callerRes.rows[0]) {
        isNewAccount = false;
        userId = String(callerRes.rows[0].user_id);
        userRow = callerRes.rows[0];
        const nextName =
          rawName && (!userRow.display_name || userRow.display_name === "کاربر روزچین")
            ? rawName
            : String(userRow.display_name || "کاربر روزچین");
        await pgQuery(
          "UPDATE users SET email = $1, display_name = $2, last_active_at = NOW(), updated_at = NOW() WHERE user_id = $3",
          [email, nextName, userId]
        );
        userRow.email = email;
        userRow.display_name = nextName;
      } else {
        userId = callerUid;
        const prefs = sanitizeProfilePrefs({
          ...body.profile,
          displayName: rawName || email.split("@")[0].slice(0, 40),
        });
        const inserted = await pgQuery(
          `INSERT INTO users (
             user_id, display_name, email, phone_number, role_title, bio,
             avatar_color_index, language, theme_mode, accent_palette,
             account_status, session_count, last_active_at, created_at, updated_at
           ) VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,'ACTIVE',1,NOW(),NOW(),NOW())
           RETURNING *`,
          [
            userId,
            prefs.displayName,
            email,
            prefs.roleTitle,
            prefs.bio,
            prefs.avatarColorIndex,
            prefs.language,
            prefs.themeMode,
            prefs.accentPalette,
          ]
        );
        userRow = inserted.rows[0];
      }
    } else {
      userId = makeDeterministicUserId("usr_em", email);
      const prefs = sanitizeProfilePrefs({
        ...body.profile,
        displayName: rawName || email.split("@")[0].slice(0, 40),
      });
      const inserted = await pgQuery(
        `INSERT INTO users (
           user_id, display_name, email, phone_number, role_title, bio,
           avatar_color_index, language, theme_mode, accent_palette,
           account_status, session_count, last_active_at, created_at, updated_at
         ) VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,'ACTIVE',1,NOW(),NOW(),NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           email = EXCLUDED.email,
           last_active_at = NOW(),
           updated_at = NOW()
         RETURNING *`,
        [
          userId,
          prefs.displayName,
          email,
          prefs.roleTitle,
          prefs.bio,
          prefs.avatarColorIndex,
          prefs.language,
          prefs.themeMode,
          prefs.accentPalette,
        ]
      );
      userRow = inserted.rows[0];
    }

    await pgQuery(
      `INSERT INTO auth_credentials (cred_id, provider, user_id, email, password_hash, created_at, updated_at)
       VALUES ($1, 'EMAIL', $2, $3, $4, NOW(), NOW())`,
      [emailCredId, userId, email, passwordHash]
    );

    const { token, expiresAtMillis } = signSessionJwt({
      sub: userId,
      provider: "EMAIL",
      email,
      phone:
        typeof userRow.phone_number === "string" ? userRow.phone_number : null,
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      isNewAccount,
      user: mapUserRowToPublicDto(userId, "EMAIL", userRow),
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
