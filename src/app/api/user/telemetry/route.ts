import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
} from "@/lib/postgres";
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
  "VAULT_BACKUP",
  "BANNER_CLICK",
]);

export async function POST(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const config = await pgFetchPublicRemoteConfig();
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

    const verCode = Number(body.appVersionCode);
    const cleanVerCode =
      Number.isInteger(verCode) && verCode >= 1 && verCode <= 999999 ? verCode : null;
    const cleanVerName =
      typeof body.appVersionName === "string" && body.appVersionName.trim()
        ? body.appVersionName.trim().slice(0, 32)
        : null;
    const cleanDevice =
      typeof body.deviceModel === "string" && body.deviceModel.trim()
        ? body.deviceModel.trim().slice(0, 80)
        : null;

    const toSafeInt = (v: unknown): number | null => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n <= 100_000_000 ? n : null;
    };

    await pgQuery(
      `UPDATE users SET
         app_version_code = COALESCE($1, app_version_code),
         app_version_name = COALESCE($2, app_version_name),
         device_model = COALESCE($3, device_model),
         total_tasks_count = COALESCE($4, total_tasks_count),
         completed_tasks_count = COALESCE($5, completed_tasks_count),
         total_goals_count = COALESCE($6, total_goals_count),
         focus_minutes_total = COALESCE($7, focus_minutes_total),
         session_count = CASE WHEN $8 THEN session_count + 1 ELSE session_count END,
         last_active_at = NOW(),
         updated_at = NOW()
       WHERE user_id = $9`,
      [
        cleanVerCode,
        cleanVerName,
        cleanDevice,
        toSafeInt(body.totalTasksCount),
        toSafeInt(body.completedTasksCount),
        toSafeInt(body.totalGoalsCount),
        toSafeInt(body.focusMinutesTotal),
        body.incrementSession === true,
        uid,
      ]
    ).catch(() => undefined);

    const rawEvent = String(body.eventType ?? "").trim();
    if (ALLOWED_EVENTS.has(rawEvent)) {
      const logId = `log_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      await pgQuery(
        `INSERT INTO user_activity_logs (id, user_id, event_type, screen_name, detail, app_version_code, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          logId,
          uid,
          rawEvent,
          String(body.screenName ?? "").trim().slice(0, 40),
          String(body.detail ?? "").trim().slice(0, 200),
          cleanVerCode ?? 1,
        ]
      ).catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true, skipped: true });
  }
}
