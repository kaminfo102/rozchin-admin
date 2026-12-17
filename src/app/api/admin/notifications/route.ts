import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import {
  BroadcastCategory,
  BroadcastNotificationInput,
  TargetLang,
  UserNotificationCategory,
  UserNotificationInput,
  makeSafeDocId,
  validateBroadcastNotification,
  validateUserNotification,
} from "@/lib/adminModules";
import { pgLogAdminAction, pgQuery } from "@/lib/postgres";
import { isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

function sanitizeBroadcastCategory(val: unknown): BroadcastCategory {
  if (val === "UPDATE" || val === "OFFER" || val === "ALERT") return val;
  return "INFO";
}

function sanitizeTargetLang(val: unknown): TargetLang {
  if (val === "FA" || val === "EN") return val;
  return "ALL";
}

function sanitizeUserNotifCategory(val: unknown): UserNotificationCategory {
  if (val === "SUPPORT" || val === "REWARD" || val === "WARNING") return val;
  return "INFO";
}

export async function POST(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const kind = body.kind === "user" ? "user" : "broadcast";

    if (kind === "broadcast") {
      const input: BroadcastNotificationInput = {
        id: typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined,
        title: String(body.title ?? ""),
        body: String(body.body ?? ""),
        category: sanitizeBroadcastCategory(body.category),
        actionLabel: String(body.actionLabel ?? ""),
        actionUrl: String(body.actionUrl ?? ""),
        targetLang: sanitizeTargetLang(body.targetLang),
        active: body.active !== false,
        pinned: Boolean(body.pinned),
      };

      const err = validateBroadcastNotification(input);
      if (err) {
        return NextResponse.json({ ok: false, message: err }, { status: 400 });
      }

      if (input.id && !isValidDocId(input.id)) {
        return NextResponse.json(
          { ok: false, message: "شناسه اعلان نامعتبر است." },
          { status: 400 }
        );
      }

      const id = input.id || makeSafeDocId("bc");
      await pgQuery(
        `INSERT INTO broadcast_notifications (
           id, title, body, category, action_label, action_url, target_lang,
           active, pinned, created_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW())
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           body = EXCLUDED.body,
           category = EXCLUDED.category,
           action_label = EXCLUDED.action_label,
           action_url = EXCLUDED.action_url,
           target_lang = EXCLUDED.target_lang,
           active = EXCLUDED.active,
           pinned = EXCLUDED.pinned,
           updated_at = NOW()`,
        [
          id,
          input.title.trim(),
          input.body.trim(),
          input.category,
          input.actionLabel.trim(),
          input.actionUrl.trim(),
          input.targetLang,
          input.active,
          input.pinned,
          admin.email,
        ]
      );

      await pgLogAdminAction({
        actorEmail: admin.email,
        action: input.id ? "UPDATE_BROADCAST" : "PUBLISH_BROADCAST",
        target: id,
        summary: `اعلان عمومی «${input.title.trim()}» منتشر/بروزرسانی شد.`,
        severity: "INFO",
      });

      return NextResponse.json({ ok: true, id });
    }

    // Targeted user notification
    const userInput: UserNotificationInput = {
      userId: String(body.userId ?? "").trim(),
      title: String(body.title ?? ""),
      body: String(body.body ?? ""),
      category: sanitizeUserNotifCategory(body.category),
      actionLabel: String(body.actionLabel ?? ""),
      actionUrl: String(body.actionUrl ?? ""),
    };

    const userErr = validateUserNotification(userInput);
    if (userErr) {
      return NextResponse.json({ ok: false, message: userErr }, { status: 400 });
    }
    if (!isValidDocId(userInput.userId)) {
      return NextResponse.json(
        { ok: false, message: "شناسه کاربر مقصد نامعتبر است." },
        { status: 400 }
      );
    }

    const notifId = makeSafeDocId("un");
    await pgQuery(
      `INSERT INTO user_notifications (
         id, user_id, title, body, category, action_label, action_url,
         is_read, created_by, created_at, read_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8,NOW(),NULL)`,
      [
        notifId,
        userInput.userId,
        userInput.title.trim(),
        userInput.body.trim(),
        userInput.category,
        userInput.actionLabel.trim(),
        userInput.actionUrl.trim(),
        admin.email,
      ]
    );

    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "SEND_USER_NOTIFICATION",
      target: `${userInput.userId}/${notifId}`,
      summary: `اعلان اختصاصی «${userInput.title.trim()}» برای کاربر ارسال شد.`,
      severity: "INFO",
    });

    return NextResponse.json({ ok: true, id: notifId });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در ثبت یا ارسال اعلان." },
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

    const kind = req.nextUrl.searchParams.get("kind") || "broadcast";
    const id = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!isValidDocId(id)) {
      return NextResponse.json(
        { ok: false, message: "شناسه اعلان نامعتبر است." },
        { status: 400 }
      );
    }

    if (kind === "user") {
      const userId = req.nextUrl.searchParams.get("userId")?.trim() || "";
      if (!isValidDocId(userId)) {
        return NextResponse.json(
          { ok: false, message: "شناسه کاربر نامعتبر است." },
          { status: 400 }
        );
      }
      await pgQuery(
        "DELETE FROM user_notifications WHERE id = $1 AND user_id = $2",
        [id, userId]
      );
      await pgLogAdminAction({
        actorEmail: admin.email,
        action: "DELETE_USER_NOTIFICATION",
        target: `${userId}/${id}`,
        summary: "اعلان اختصاصی کاربر حذف شد.",
        severity: "WARNING",
      });
      return NextResponse.json({ ok: true });
    }

    const del = await pgQuery<{ title: string }>(
      "DELETE FROM broadcast_notifications WHERE id = $1 RETURNING title",
      [id]
    );
    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "DELETE_BROADCAST",
      target: id,
      summary: `اعلان عمومی «${del.rows[0]?.title || id}» حذف شد.`,
      severity: "WARNING",
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در حذف اعلان." },
      { status: 500 }
    );
  }
}
