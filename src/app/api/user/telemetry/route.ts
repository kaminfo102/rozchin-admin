import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  fsFetchPublicRemoteConfig,
  fsGetDoc,
  fsPatchDoc,
  fsSetDoc,
  fsTimestamp,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import { authenticateUserRequest } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

const ALLOWED_EVENTS = new Set([
  "APP_OPEN",
  "TASK_CREATED",
  "TASK_COMPLETED",
  "GOAL_CREATED",
  "FOCUS_COMPLETED",
  "CLOUD_SYNC",
  "DRIVE_BACKUP",
  "BANNER_CLICK",
]);

export async function POST(req: NextRequest) {
  try {
    if (!isServerPersistenceConfigured()) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const config = await fsFetchPublicRemoteConfig();
    if (!config.telemetryEnabled) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const auth = await authenticateUserRequest(req, { checkModeration: true });
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, message: auth.message },
        { status: auth.status }
      );
    }

    const uid = auth.claims.sub;
    const body = (await req.json().catch(() => ({}))) as {
      eventType?: unknown;
      screenName?: unknown;
      detail?: unknown;
      appVersionCode?: unknown;
      appVersionName?: unknown;
      deviceModel?: unknown;
      totalTasksCount?: unknown;
      completedTasksCount?: unknown;
      totalGoalsCount?: unknown;
      focusMinutesTotal?: unknown;
      incrementSession?: unknown;
    };

    const nowTs = fsTimestamp();
    const userSnap = auth.userDoc ? { data: auth.userDoc } : await fsGetDoc(`users/${uid}`);

    if (userSnap) {
      const patchData: Record<string, unknown> = {
        lastActiveAt: nowTs,
        updatedAt: nowTs,
      };
      const mask = ["lastActiveAt", "updatedAt"];

      const verCode = Number(body.appVersionCode);
      if (Number.isInteger(verCode) && verCode >= 1 && verCode <= 999999) {
        patchData.appVersionCode = verCode;
        mask.push("appVersionCode");
      }
      if (typeof body.appVersionName === "string" && body.appVersionName.trim()) {
        patchData.appVersionName = body.appVersionName.trim().slice(0, 32);
        mask.push("appVersionName");
      }
      if (typeof body.deviceModel === "string" && body.deviceModel.trim()) {
        patchData.deviceModel = body.deviceModel.trim().slice(0, 80);
        mask.push("deviceModel");
      }

      const statKeys = [
        "totalTasksCount",
        "completedTasksCount",
        "totalGoalsCount",
        "focusMinutesTotal",
      ] as const;
      for (const k of statKeys) {
        const val = Number(body[k]);
        if (Number.isInteger(val) && val >= 0 && val <= 100_000_000) {
          patchData[k] = val;
          mask.push(k);
        }
      }

      if (body.incrementSession === true) {
        const prev = Number(userSnap.data.sessionCount ?? 0);
        patchData.sessionCount = Math.min(Math.max(Math.trunc(prev) + 1, 1), 10_000_000);
        mask.push("sessionCount");
      }

      await fsPatchDoc(`users/${uid}`, patchData, mask).catch(() => undefined);
    }

    const rawEvent = String(body.eventType ?? "").trim();
    if (ALLOWED_EVENTS.has(rawEvent)) {
      const logId = `log_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      const appVer =
        Number.isInteger(Number(body.appVersionCode)) && Number(body.appVersionCode) >= 1
          ? Math.trunc(Number(body.appVersionCode))
          : 1;
      await fsSetDoc(`users/${uid}/activity_logs/${logId}`, {
        userId: uid,
        eventType: rawEvent,
        screenName: String(body.screenName ?? "").trim().slice(0, 40),
        detail: String(body.detail ?? "").trim().slice(0, 200),
        appVersionCode: appVer,
        createdAt: nowTs,
      }).catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true, skipped: true });
  }
}
