import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest, hashAdminPassword } from "@/lib/adminAuth";
import { AdminRole } from "@/lib/adminModules";
import { pgLogAdminAction, pgQuery } from "@/lib/postgres";
import { normalizeEmail, normalizeIranMobile, validatePassword } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }
    if (admin.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, message: "فقط مدیر ارشد مجاز به افزودن همکار جدید است." },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      email?: unknown;
      label?: unknown;
      role?: unknown;
      password?: unknown;
      phoneNumber?: unknown;
      active?: unknown;
    };

    const email = normalizeEmail(String(body.email ?? ""));
    if (!email) {
      return NextResponse.json(
        { ok: false, message: "ایمیل همکار معتبر نیست." },
        { status: 400 }
      );
    }

    const label = String(body.label ?? "").trim().slice(0, 80);
    if (!label) {
      return NextResponse.json(
        { ok: false, message: "نام یا سمت همکار را وارد کنید." },
        { status: 400 }
      );
    }

    const role: AdminRole =
      body.role === "ADMIN" ? "ADMIN" : "MODERATOR";

    const rawPhone = String(body.phoneNumber ?? "").trim();
    const phone = rawPhone ? normalizeIranMobile(rawPhone) : "";
    if (rawPhone && !phone) {
      return NextResponse.json(
        { ok: false, message: "شماره موبایل همکار باید با 09 شروع شده و ۱۱ رقم باشد." },
        { status: 400 }
      );
    }

    const rawPassword = String(body.password ?? "");
    const existing = await pgQuery<{ password_hash: string }>(
      "SELECT password_hash FROM admin_users WHERE email = $1 LIMIT 1",
      [email]
    );

    let passwordHash = existing.rows[0]?.password_hash || "";
    if (rawPassword) {
      const pwErr = validatePassword(rawPassword);
      if (pwErr) {
        return NextResponse.json({ ok: false, message: pwErr }, { status: 400 });
      }
      passwordHash = hashAdminPassword(rawPassword);
    } else if (!passwordHash && !phone) {
      return NextResponse.json(
        { ok: false, message: "برای مدیر جدید، رمز عبور (حداقل ۸ کاراکتر) یا موبایل معتبر تعیین کنید." },
        { status: 400 }
      );
    }

    const active = body.active !== false;
    await pgQuery(
      `INSERT INTO admin_users (
         email, label, role, password_hash, phone_number, active, added_by, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())
       ON CONFLICT (email) DO UPDATE SET
         label = EXCLUDED.label,
         role = EXCLUDED.role,
         password_hash = CASE WHEN EXCLUDED.password_hash <> '' THEN EXCLUDED.password_hash ELSE admin_users.password_hash END,
         phone_number = EXCLUDED.phone_number,
         active = EXCLUDED.active,
         updated_at = NOW()`,
      [email, label, role, passwordHash, phone || "", active, admin.email]
    );

    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "ADD_CO_ADMIN",
      target: email,
      summary: `دسترسی ${role} برای ${email} ثبت/بروزرسانی شد.`,
      severity: "SECURITY",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در ثبت مدیر همکار." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: unknown;
      email?: unknown;
      active?: unknown;
      newPassword?: unknown;
      phoneNumber?: unknown;
    };

    if (body.action === "update_own_credentials") {
      const rawPw = String(body.newPassword ?? "");
      const rawPhone = String(body.phoneNumber ?? "").trim();
      const phone = rawPhone ? normalizeIranMobile(rawPhone) : "";
      if (rawPhone && !phone) {
        return NextResponse.json(
          { ok: false, message: "شماره موبایل معتبر نیست (مثال: 09123456789)." },
          { status: 400 }
        );
      }

      if (rawPw) {
        const pwErr = validatePassword(rawPw);
        if (pwErr) {
          return NextResponse.json({ ok: false, message: pwErr }, { status: 400 });
        }
      }

      const existing = await pgQuery<{ email: string }>(
        "SELECT email FROM admin_users WHERE email = $1 LIMIT 1",
        [admin.email]
      );

      if (existing.rows.length === 0) {
        // Env-backed super-admin can still create/sync a DB record for OTP or fallback
        const nextHash = rawPw ? hashAdminPassword(rawPw) : "";
        await pgQuery(
          `INSERT INTO admin_users (
             email, label, role, password_hash, phone_number, active, added_by, created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,TRUE,$6,NOW(),NOW())`,
          [admin.email, admin.label, admin.role, nextHash, phone || "", admin.email]
        );
      } else {
        if (rawPw) {
          await pgQuery(
            "UPDATE admin_users SET password_hash = $1, phone_number = $2, updated_at = NOW() WHERE email = $3",
            [hashAdminPassword(rawPw), phone || "", admin.email]
          );
        } else {
          await pgQuery(
            "UPDATE admin_users SET phone_number = $1, updated_at = NOW() WHERE email = $2",
            [phone || "", admin.email]
          );
        }
      }

      await pgLogAdminAction({
        actorEmail: admin.email,
        action: "UPDATE_OWN_ADMIN_CREDENTIALS",
        target: admin.email,
        summary: "مشخصات امنیتی ورود مدیر بروزرسانی شد.",
        severity: "SECURITY",
      });

      return NextResponse.json({ ok: true });
    }

    if (admin.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, message: "فقط مدیر ارشد مجاز به تغییر وضعیت همکاران است." },
        { status: 403 }
      );
    }

    const email = normalizeEmail(String(body.email ?? ""));
    if (!email) {
      return NextResponse.json(
        { ok: false, message: "ایمیل مدیر نامعتبر است." },
        { status: 400 }
      );
    }
    if (email === admin.email) {
      return NextResponse.json(
        { ok: false, message: "نمی‌توانید حساب مدیر فعلی خودتان را غیرفعال کنید." },
        { status: 400 }
      );
    }

    const active = Boolean(body.active);
    const updated = await pgQuery(
      "UPDATE admin_users SET active = $1, updated_at = NOW() WHERE email = $2",
      [active, email]
    );
    if (updated.rowCount === 0) {
      return NextResponse.json(
        { ok: false, message: "مدیر موردنظر یافت نشد." },
        { status: 404 }
      );
    }

    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "TOGGLE_CO_ADMIN",
      target: email,
      summary: `وضعیت دسترسی ${email} به ${active ? "فعال" : "غیرفعال"} تغییر کرد.`,
      severity: "SECURITY",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در بروزرسانی دسترسی مدیریت." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }
    if (admin.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { ok: false, message: "فقط مدیر ارشد مجاز به حذف مدیران همکار است." },
        { status: 403 }
      );
    }

    const email = normalizeEmail(req.nextUrl.searchParams.get("email") || "");
    if (!email) {
      return NextResponse.json(
        { ok: false, message: "ایمیل معتبر نیست." },
        { status: 400 }
      );
    }
    if (email === admin.email) {
      return NextResponse.json(
        { ok: false, message: "حذف حساب مدیر فعلی امکان‌پذیر نیست." },
        { status: 400 }
      );
    }

    await pgQuery("DELETE FROM admin_users WHERE email = $1", [email]);
    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "REMOVE_CO_ADMIN",
      target: email,
      summary: `دسترسی مدیریت ${email} لغو و حذف شد.`,
      severity: "SECURITY",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در حذف مدیر همکار." },
      { status: 500 }
    );
  }
}
