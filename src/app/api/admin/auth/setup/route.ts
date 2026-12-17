import { NextRequest, NextResponse } from "next/server";
import {
  AdminPrincipal,
  getAdminBootstrapState,
  hashAdminPassword,
  signAdminJwt,
} from "@/lib/adminAuth";
import { pgLogAdminAction, pgWithTransaction } from "@/lib/postgres";
import {
  normalizeEmail,
  normalizeIranMobile,
  validatePassword,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const boot = await getAdminBootstrapState();
    if (!boot.postgresConfigured) {
      return NextResponse.json(
        {
          ok: false,
          message: "ابتدا متغیر DATABASE_URL را در تنظیمات سرور ثبت کنید.",
        },
        { status: 503 }
      );
    }
    if (!boot.needsSetup) {
      return NextResponse.json(
        {
          ok: false,
          message: "حساب مدیر ارشد قبلاً راه‌اندازی شده است.",
        },
        { status: 409 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      email?: unknown;
      label?: unknown;
      phoneNumber?: unknown;
      password?: unknown;
    };

    const email = normalizeEmail(String(body.email ?? ""));
    if (!email) {
      return NextResponse.json(
        { ok: false, message: "فرمت ایمیل مدیر معتبر نیست." },
        { status: 400 }
      );
    }

    const password = String(body.password ?? "");
    const passErr = validatePassword(password);
    if (passErr) {
      return NextResponse.json({ ok: false, message: passErr }, { status: 400 });
    }

    const label =
      String(body.label ?? "").trim().slice(0, 80) || "مدیر ارشد روزچین";
    const rawPhone = String(body.phoneNumber ?? "").trim();
    const phoneNumber = rawPhone ? normalizeIranMobile(rawPhone) : "";
    if (rawPhone && !phoneNumber) {
      return NextResponse.json(
        { ok: false, message: "شماره موبایل واردشده معتبر نیست." },
        { status: 400 }
      );
    }

    const passwordHash = hashAdminPassword(password);

    const created = await pgWithTransaction(async (client) => {
      const existing = await client.query<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM admin_users WHERE active = TRUE AND password_hash <> ''"
      );
      if (Number(existing.rows[0]?.cnt ?? 0) > 0) {
        return false;
      }
      await client.query(
        `INSERT INTO admin_users (email, label, role, password_hash, phone_number, active, added_by, created_at, updated_at)
         VALUES ($1, $2, 'SUPER_ADMIN', $3, $4, TRUE, 'first_run_setup', NOW(), NOW())
         ON CONFLICT (email) DO UPDATE SET
           label = EXCLUDED.label,
           role = 'SUPER_ADMIN',
           password_hash = EXCLUDED.password_hash,
           phone_number = EXCLUDED.phone_number,
           active = TRUE,
           updated_at = NOW()`,
        [email, label, passwordHash, phoneNumber || ""]
      );
      return true;
    });

    if (!created) {
      return NextResponse.json(
        { ok: false, message: "راه‌اندازی اولیه قبلاً انجام شده است." },
        { status: 409 }
      );
    }

    const principal: AdminPrincipal = {
      email,
      role: "SUPER_ADMIN",
      label,
      phoneNumber: phoneNumber || "",
    };
    const { token, expiresAtMillis } = signAdminJwt(principal);

    await pgLogAdminAction({
      actorEmail: email,
      action: "INITIAL_ADMIN_SETUP",
      target: email,
      summary: "راه‌اندازی اولیه حساب مدیر ارشد بدون نیاز به سرویس خارجی انجام شد.",
      severity: "SECURITY",
    });

    return NextResponse.json({
      ok: true,
      accessToken: token,
      expiresAtMillis,
      admin: principal,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در ثبت اطلاعات اولیه مدیر." },
      { status: 500 }
    );
  }
}
