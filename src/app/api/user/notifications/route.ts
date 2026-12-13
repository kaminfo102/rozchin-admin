import { NextRequest, NextResponse } from "next/server";
import {
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  fsTimestamp,
  isServerPersistenceConfigured,
  timestampIsoToMillis,
} from "@/lib/firestoreServer";
import { authenticateUserRequest, isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    if (!isServerPersistenceConfigured()) {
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
    const [userSnap, notifDocs] = await Promise.all([
      fsGetDoc(`users/${uid}`),
      fsListCollection(`users/${uid}/notifications`, 40),
    ]);

    const accountStatus =
      userSnap?.data.accountStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
    const adminNote =
      typeof userSnap?.data.adminNote === "string" ? userSnap.data.adminNote : "";

    const notifications = notifDocs
      .map((d) => ({
        id: d.id,
        userId: uid,
        title: String(d.data.title ?? ""),
        body: String(d.data.body ?? ""),
        category: String(d.data.category ?? "INFO"),
        actionLabel: String(d.data.actionLabel ?? ""),
        actionUrl: String(d.data.actionUrl ?? ""),
        read: Boolean(d.data.read),
        createdBy: String(d.data.createdBy ?? ""),
        createdAtMillis: timestampIsoToMillis(d.data.createdAt),
      }))
      .sort((a, b) => b.createdAtMillis - a.createdAtMillis);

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
    if (!isServerPersistenceConfigured()) {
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

    const nowTs = fsTimestamp();
    await Promise.all(
      ids.map((id) =>
        fsPatchDoc(
          `users/${uid}/notifications/${id}`,
          { read: true, readAt: nowTs },
          ["read", "readAt"]
        ).catch(() => undefined)
      )
    );

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "بروزرسانی وضعیت اعلان ناموفق بود." },
      { status: 500 }
    );
  }
}
