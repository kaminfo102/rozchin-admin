import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import {
  dateToMillis,
  formatFaDateTime,
  pgFetchPublicRemoteConfig,
  pgGetAdminVault,
  pgQuery,
} from "@/lib/postgres";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر یا منقضی است." },
        { status: 401 }
      );
    }

    const [
      configData,
      vaultData,
      usersRes,
      broadcastsRes,
      bannersRes,
      auditLogsRes,
      allowlistRes,
    ] = await Promise.all([
      pgFetchPublicRemoteConfig(),
      pgGetAdminVault(),
      pgQuery(
        `SELECT u.*,
                (b.user_id IS NOT NULL) AS has_cloud_backup,
                COALESCE(b.byte_length, 0) AS cloud_backup_bytes
         FROM users u
         LEFT JOIN user_backups b ON b.user_id = u.user_id
         ORDER BY u.updated_at DESC
         LIMIT 200`
      ),
      pgQuery(
        `SELECT * FROM broadcast_notifications ORDER BY created_at DESC LIMIT 60`
      ),
      pgQuery(
        `SELECT * FROM promo_banners ORDER BY priority DESC, created_at DESC LIMIT 60`
      ),
      pgQuery(
        `SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 80`
      ),
      admin.role === "SUPER_ADMIN"
        ? pgQuery(
            `SELECT email, label, role, phone_number, active, added_by, created_at, updated_at
             FROM admin_users ORDER BY created_at DESC LIMIT 50`
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    ]);

    const { configExists, ...config } = configData;

    const users = usersRes.rows.map((r) => ({
      userId: String(r.user_id),
      displayName: String(r.display_name ?? "کاربر روزچین"),
      email: String(r.email ?? ""),
      phoneNumber: String(r.phone_number ?? ""),
      roleTitle: String(r.role_title ?? ""),
      language: String(r.language ?? "FA"),
      themeMode: String(r.theme_mode ?? "LIGHT"),
      accentPalette: String(r.accent_palette ?? "VIOLET"),
      accountStatus: r.account_status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
      adminNote: String(r.admin_note ?? ""),
      appVersionCode: Number(r.app_version_code ?? 0),
      appVersionName: String(r.app_version_name ?? ""),
      deviceModel: String(r.device_model ?? ""),
      sessionCount: Number(r.session_count ?? 0),
      totalTasksCount: Number(r.total_tasks_count ?? 0),
      completedTasksCount: Number(r.completed_tasks_count ?? 0),
      totalGoalsCount: Number(r.total_goals_count ?? 0),
      focusMinutesTotal: Number(r.focus_minutes_total ?? 0),
      hasCloudBackup: Boolean(r.has_cloud_backup),
      cloudBackupBytes: Number(r.cloud_backup_bytes ?? 0),
      lastActiveAt: formatFaDateTime(
        (r.last_active_at ?? r.updated_at) as Date | string | null
      ),
      lastActiveMillis: dateToMillis(
        (r.last_active_at ?? r.updated_at) as Date | string | null
      ),
      updatedAt: formatFaDateTime(r.updated_at as Date | string | null),
    }));

    const broadcasts = broadcastsRes.rows.map((r) => ({
      id: String(r.id),
      title: String(r.title ?? ""),
      body: String(r.body ?? ""),
      category: String(r.category ?? "INFO"),
      actionLabel: String(r.action_label ?? ""),
      actionUrl: String(r.action_url ?? ""),
      targetLang: String(r.target_lang ?? "ALL"),
      active: Boolean(r.active),
      pinned: Boolean(r.pinned),
      createdBy: String(r.created_by ?? ""),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
      updatedAt: formatFaDateTime(r.updated_at as Date | string | null),
    }));

    const banners = bannersRes.rows.map((r) => ({
      id: String(r.id),
      title: String(r.title ?? ""),
      subtitle: String(r.subtitle ?? ""),
      badgeText: String(r.badge_text ?? ""),
      ctaText: String(r.cta_text ?? ""),
      actionType: String(r.action_type ?? "NONE"),
      actionValue: String(r.action_value ?? ""),
      imageUrl: String(r.image_url ?? ""),
      placement: String(r.placement ?? "TODAY_TOP"),
      styleVariant: String(r.style_variant ?? "CARD_GRADIENT"),
      accentHex: String(r.accent_hex ?? "#059669"),
      priority: Number(r.priority ?? 0),
      targetLang: String(r.target_lang ?? "ALL"),
      dismissible: r.dismissible !== false,
      active: Boolean(r.active),
      startsAtMillis: Number(r.starts_at_ms ?? 0),
      endsAtMillis: Number(r.ends_at_ms ?? 0),
      impressionCount: Number(r.impression_count ?? 0),
      clickCount: Number(r.click_count ?? 0),
      createdBy: String(r.created_by ?? ""),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
      updatedAt: formatFaDateTime(r.updated_at as Date | string | null),
    }));

    const auditLogs = auditLogsRes.rows.map((r) => ({
      id: String(r.id),
      actorEmail: String(r.actor_email ?? ""),
      action: String(r.action ?? ""),
      target: String(r.target ?? ""),
      summary: String(r.summary ?? ""),
      severity: String(r.severity ?? "INFO"),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
    }));

    const allowlist = allowlistRes.rows.map((r) => ({
      email: String(r.email),
      label: String(r.label ?? ""),
      role: String(r.role ?? "MODERATOR"),
      phoneNumber: String(r.phone_number ?? ""),
      active: Boolean(r.active),
      addedBy: String(r.added_by ?? ""),
      createdAt: formatFaDateTime(r.created_at as Date | string | null),
      updatedAt: formatFaDateTime(r.updated_at as Date | string | null),
    }));

    return NextResponse.json({
      ok: true,
      admin,
      config,
      configExists,
      vault: vaultData.vault,
      vaultExists: vaultData.exists,
      users,
      broadcasts,
      banners,
      auditLogs,
      allowlist,
    });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در بارگذاری اطلاعات پنل مدیریت." },
      { status: 500 }
    );
  }
}
