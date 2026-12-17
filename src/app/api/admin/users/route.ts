import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import { formatFaDateTime, pgLogAdminAction, pgQuery } from "@/lib/postgres";
import { isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const userId = req.nextUrl.searchParams.get("userId")?.trim() || "";
    if (!isValidDocId(userId)) {
      return NextResponse.json(
        { ok: false, message: "شناسه کاربر نامعتبر است." },
        { status: 400 }
      );
    }

    const [logsRes, notifsRes] = await Promise.all([
      pgQuery(
        `SELECT * FROM user_activity_logs
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId]
      ),
      pgQuery(
        `SELECT * FROM user_notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [userId]
      ),
    ]);

    const logs = logsRes.rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      eventType: String(r.event_type ?? ""),
      screenName: String(r.screen_name ?? ""),
      detail: String(r.detail ?? ""),
      appVersionCode: Number(r.app_version_code ?? 0),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
    }));

    const notifications = notifsRes.rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title ?? ""),
      body: String(r.body ?? ""),
      category: String(r.category ?? "INFO"),
      actionLabel: String(r.action_label ?? ""),
      actionUrl: String(r.action_url ?? ""),
      read: Boolean(r.is_read),
      createdBy: String(r.created_by ?? ""),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
    }));

    return NextResponse.json({ ok: true, logs, notifications });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در دریافت سوابق کاربر." },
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
      userId?: unknown;
      accountStatus?: unknown;
      adminNote?: unknown;
    };

    const userId = String(body.userId ?? "").trim();
    if (!isValidDocId(userId)) {
      return NextResponse.json(
        { ok: false, message: "شناسه کاربر نامعتبر است." },
        { status: 400 }
      );
    }

    const accountStatus = body.accountStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
    const adminNote = String(body.adminNote ?? "").trim().slice(0, 500);

    const updated = await pgQuery<{ display_name: string }>(
      `UPDATE users
       SET account_status = $1, admin_note = $2, updated_at = NOW()
       WHERE user_id = $3
       RETURNING display_name`,
      [accountStatus, adminNote, userId]
    );

    if (updated.rowCount === 0) {
      return NextResponse.json(
        { ok: false, message: "کاربر موردنظر در دیتابیس پیدا نشد." },
        { status: 404 }
      );
    }

    const displayName = updated.rows[0]?.display_name || userId;
    await pgLogAdminAction({
      actorEmail: admin.email,
      action: accountStatus === "SUSPENDED" ? "SUSPEND_USER" : "UPDATE_USER",
      target: userId,
      summary: `وضعیت کاربر ${displayName} به ${accountStatus} تغییر یافت.`,
      severity: accountStatus === "SUSPENDED" ? "WARNING" : "INFO",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در بروزرسانی وضعیت کاربر." },
      { status: 500 }
    );
  }
}
