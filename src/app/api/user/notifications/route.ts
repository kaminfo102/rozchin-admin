import { NextRequest, NextResponse } from "next/server";
import { dateToMillis, isPostgresConfigured, pgQuery } from "@/lib/postgres";
import { authenticateUserRequest, isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json({
        ok: true,
        moderation: { accountStatus: "ACTIVE", adminNote: "" },
        notifications: [],
      });
    }

    const auth = await authenticateUserRequest(req, { checkModeration: false });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, message: auth.message },
        { status: auth.status }
      );
    }

    const uid = auth.claims.sub;
    const [userRes, notifRes] = await Promise.all([
      pgQuery("SELECT account_status, admin_note FROM users WHERE user_id = $1 LIMIT 1", [
        uid,
      ]),
      pgQuery(
        `SELECT id, user_id, title, body, category, action_label, action_url, is_read, created_by, created_at
         FROM user_notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 40`,
        [uid]
      ),
    ]);

    const userRow = userRes.rows[0];
    const accountStatus =
      userRow?.account_status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
    const adminNote =
      typeof userRow?.admin_note === "string" ? userRow.admin_note : "";

    const notifications = notifRes.rows.map((r) => ({
      id: String(r.id),
      userId: uid,
      title: String(r.title ?? ""),
      body: String(r.body ?? ""),
      category: String(r.category ?? "INFO"),
      actionLabel: String(r.action_label ?? ""),
      actionUrl: String(r.action_url ?? ""),
      read: Boolean(r.is_read),
      createdBy: String(r.created_by ?? ""),
      createdAtMillis: dateToMillis(r.created_at as Date | string | null),
    }));

    return NextResponse.json({
      ok: true,
      moderation: { accountStatus, adminNote },
      notifications,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در دریافت اعلان‌های اختصاصی." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json({ ok: true });
    }

    const auth = await authenticateUserRequest(req, { checkModeration: false });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, message: auth.message },
        { status: auth.status }
      );
    }

    const uid = auth.claims.sub;
    const body = (await req.json().catch(() => ({}))) as {
      notificationIds?: unknown;
    };
    const ids = Array.isArray(body.notificationIds)
      ? body.notificationIds
          .map((id) => String(id).trim())
          .filter((id) => isValidDocId(id))
          .slice(0, 30)
      : [];

    if (ids.length === 0) {
      return NextResponse.json({ ok: true });
    }

    await pgQuery(
      "UPDATE user_notifications SET is_read = TRUE, read_at = NOW() WHERE user_id = $1 AND id = ANY($2::text[])",
      [uid, ids]
    );

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "بروزرسانی وضعیت اعلان ناموفق بود." },
      { status: 500 }
    );
  }
}
