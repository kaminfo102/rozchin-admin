import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import {
  AdminVaultData,
  AuditSeverity,
  BackupStorageMode,
  DEFAULT_ADMIN_VAULT,
  makeSafeDocId,
} from "@/lib/adminModules";
import { DEFAULT_REMOTE_CONFIG, RemoteAppConfig } from "@/lib/remoteConfig";

const g = globalThis as unknown as {
  __roozchinPgPool?: Pool;
  __roozchinPgSchemaPromise?: Promise<void>;
};

function getConnectionString(): string {
  return (
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    ""
  );
}

export function isPostgresConfigured(): boolean {
  return getConnectionString().length > 0;
}

function shouldUseSsl(connStr: string): boolean | { rejectUnauthorized: false } {
  const lower = connStr.toLowerCase();
  if (lower.includes("sslmode=disable")) return false;
  if (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("::1")
  ) {
    return false;
  }
  return { rejectUnauthorized: false };
}

export function getPool(): Pool {
  const connStr = getConnectionString();
  if (!connStr) {
    throw new Error("POSTGRES_UNCONFIGURED");
  }
  if (!g.__roozchinPgPool) {
    g.__roozchinPgPool = new Pool({
      connectionString: connStr,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: shouldUseSsl(connStr),
    });
  }
  return g.__roozchinPgPool;
}

async function runSchemaMigrations(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_config (
      id TEXT PRIMARY KEY,
      google_sign_in_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      email_auth_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      phone_otp_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      sms_template_id INTEGER NOT NULL DEFAULT 759122,
      sms_template_name TEXT NOT NULL DEFAULT 'ksmk-otp',
      sms_otp_param_name TEXT NOT NULL DEFAULT 'Code',
      sms_otp_length INTEGER NOT NULL DEFAULT 6,
      sms_otp_expiry_seconds INTEGER NOT NULL DEFAULT 180,
      sms_resend_cooldown_seconds INTEGER NOT NULL DEFAULT 60,
      sms_max_attempts INTEGER NOT NULL DEFAULT 5,
      sms_gateway_url TEXT NOT NULL DEFAULT 'https://rozchin-admin.vercel.app/api/auth/otp/send',
      sms_disabled_message TEXT NOT NULL DEFAULT '',
      cloud_sync_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      drive_backup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
      announcement_text TEXT NOT NULL DEFAULT '',
      min_version_code INTEGER NOT NULL DEFAULT 3,
      force_update_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      update_download_url TEXT NOT NULL DEFAULT '',
      banners_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      telemetry_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_vault (
      id TEXT PRIMARY KEY,
      sms_api_key TEXT NOT NULL DEFAULT '',
      sms_sender_line TEXT NOT NULL DEFAULT '',
      backup_storage_mode TEXT NOT NULL DEFAULT 'POSTGRES',
      cloud_backup_note TEXT NOT NULL DEFAULT '',
      session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      email TEXT PRIMARY KEY,
      label TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'MODERATOR',
      password_hash TEXT NOT NULL DEFAULT '',
      phone_number TEXT NOT NULL DEFAULT '',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      added_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      summary TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'INFO',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL DEFAULT 'کاربر روزچین',
      email TEXT,
      phone_number TEXT,
      role_title TEXT,
      bio TEXT,
      avatar_color_index INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'FA',
      theme_mode TEXT NOT NULL DEFAULT 'LIGHT',
      accent_palette TEXT NOT NULL DEFAULT 'VIOLET',
      account_status TEXT NOT NULL DEFAULT 'ACTIVE',
      admin_note TEXT,
      app_version_code INTEGER NOT NULL DEFAULT 0,
      app_version_name TEXT NOT NULL DEFAULT '',
      device_model TEXT NOT NULL DEFAULT '',
      session_count INTEGER NOT NULL DEFAULT 1,
      total_tasks_count INTEGER NOT NULL DEFAULT 0,
      completed_tasks_count INTEGER NOT NULL DEFAULT 0,
      total_goals_count INTEGER NOT NULL DEFAULT 0,
      focus_minutes_total INTEGER NOT NULL DEFAULT 0,
      last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS auth_credentials (
      cred_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      user_id TEXT NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS phone_accounts (
      phone_hash TEXT PRIMARY KEY,
      phone_masked TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'کاربر روزچین',
      role_title TEXT,
      bio TEXT,
      avatar_color_index INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'FA',
      theme_mode TEXT NOT NULL DEFAULT 'LIGHT',
      accent_palette TEXT NOT NULL DEFAULT 'VIOLET',
      linked_uid TEXT,
      linked_email TEXT,
      login_count INTEGER NOT NULL DEFAULT 1,
      last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      vid TEXT PRIMARY KEY,
      mobile TEXT NOT NULL,
      attempts_left INTEGER NOT NULL DEFAULT 5,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      expires_at_ms BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_tasks (
      user_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      due_epoch_day BIGINT,
      due_time_minutes INTEGER,
      goal_id TEXT,
      estimated_minutes INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, task_id)
    );

    CREATE TABLE IF NOT EXISTS user_goals (
      user_id TEXT NOT NULL,
      goal_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      progress_mode TEXT NOT NULL DEFAULT 'MILESTONES',
      manual_progress DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, goal_id)
    );

    CREATE TABLE IF NOT EXISTS user_notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'INFO',
      action_label TEXT NOT NULL DEFAULT '',
      action_url TEXT NOT NULL DEFAULT '',
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      read_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS user_activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      screen_name TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      app_version_code INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_backups (
      user_id TEXT PRIMARY KEY,
      payload_base64 TEXT NOT NULL DEFAULT '',
      byte_length INTEGER NOT NULL DEFAULT 0,
      sha256_hex TEXT NOT NULL DEFAULT '',
      storage_provider TEXT NOT NULL DEFAULT 'POSTGRES',
      external_key TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS broadcast_notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'INFO',
      action_label TEXT NOT NULL DEFAULT '',
      action_url TEXT NOT NULL DEFAULT '',
      target_lang TEXT NOT NULL DEFAULT 'ALL',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      pinned BOOLEAN NOT NULL DEFAULT FALSE,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS promo_banners (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      badge_text TEXT NOT NULL DEFAULT '',
      cta_text TEXT NOT NULL DEFAULT '',
      action_type TEXT NOT NULL DEFAULT 'NONE',
      action_value TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      placement TEXT NOT NULL DEFAULT 'TODAY_TOP',
      style_variant TEXT NOT NULL DEFAULT 'CARD_GRADIENT',
      accent_hex TEXT NOT NULL DEFAULT '#059669',
      priority INTEGER NOT NULL DEFAULT 10,
      target_lang TEXT NOT NULL DEFAULT 'ALL',
      dismissible BOOLEAN NOT NULL DEFAULT TRUE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      starts_at_ms BIGINT NOT NULL DEFAULT 0,
      ends_at_ms BIGINT NOT NULL DEFAULT 0,
      impression_count INTEGER NOT NULL DEFAULT 0,
      click_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone_number);
    CREATE INDEX IF NOT EXISTS idx_users_updated ON users(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_notifs_uid ON user_notifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_logs_uid ON user_activity_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_broadcasts_active ON broadcast_notifications(active, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_banners_active ON promo_banners(active, priority DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON admin_audit_logs(created_at DESC);
  `);
}

export async function ensureSchema(): Promise<void> {
  const pool = getPool();
  if (!g.__roozchinPgSchemaPromise) {
    g.__roozchinPgSchemaPromise = runSchemaMigrations(pool).catch((err) => {
      g.__roozchinPgSchemaPromise = undefined;
      throw err;
    });
  }
  await g.__roozchinPgSchemaPromise;
}

export async function pgQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  await ensureSchema();
  return getPool().query<T>(text, params);
}

export async function pgWithTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function formatFaDateTime(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("fa-IR");
}

export function dateToMillis(val: Date | string | null | undefined): number {
  if (!val) return 0;
  const d = val instanceof Date ? val : new Date(val);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function mapAppConfigRow(
  row?: Record<string, unknown> | null
): RemoteAppConfig & { updatedAtMillis: number } {
  if (!row) {
    return { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0 };
  }
  const updatedMs = dateToMillis(row.updated_at as Date | string | null);
  return {
    googleSignInEnabled: Boolean(
      row.google_sign_in_enabled ?? DEFAULT_REMOTE_CONFIG.googleSignInEnabled
    ),
    emailAuthEnabled: Boolean(
      row.email_auth_enabled ?? DEFAULT_REMOTE_CONFIG.emailAuthEnabled
    ),
    phoneOtpEnabled: Boolean(
      row.phone_otp_enabled ?? DEFAULT_REMOTE_CONFIG.phoneOtpEnabled
    ),
    smsTemplateId: Number(
      row.sms_template_id ?? DEFAULT_REMOTE_CONFIG.smsTemplateId
    ),
    smsTemplateName: String(
      row.sms_template_name ?? DEFAULT_REMOTE_CONFIG.smsTemplateName
    ),
    smsOtpParamName: String(
      row.sms_otp_param_name ?? DEFAULT_REMOTE_CONFIG.smsOtpParamName
    ),
    smsOtpLength: Number(row.sms_otp_length ?? DEFAULT_REMOTE_CONFIG.smsOtpLength),
    smsOtpExpirySeconds: Number(
      row.sms_otp_expiry_seconds ?? DEFAULT_REMOTE_CONFIG.smsOtpExpirySeconds
    ),
    smsResendCooldownSeconds: Number(
      row.sms_resend_cooldown_seconds ??
        DEFAULT_REMOTE_CONFIG.smsResendCooldownSeconds
    ),
    smsMaxAttempts: Number(
      row.sms_max_attempts ?? DEFAULT_REMOTE_CONFIG.smsMaxAttempts
    ),
    smsGatewayUrl: String(
      row.sms_gateway_url ?? DEFAULT_REMOTE_CONFIG.smsGatewayUrl
    ),
    smsDisabledMessage: String(row.sms_disabled_message ?? ""),
    cloudSyncEnabled: Boolean(
      row.cloud_sync_enabled ?? DEFAULT_REMOTE_CONFIG.cloudSyncEnabled
    ),
    driveBackupEnabled: Boolean(
      row.drive_backup_enabled ?? DEFAULT_REMOTE_CONFIG.driveBackupEnabled
    ),
    maintenanceMode: Boolean(
      row.maintenance_mode ?? DEFAULT_REMOTE_CONFIG.maintenanceMode
    ),
    announcementText: String(row.announcement_text ?? ""),
    minVersionCode: Number(
      row.min_version_code ?? DEFAULT_REMOTE_CONFIG.minVersionCode
    ),
    forceUpdateEnabled: Boolean(
      row.force_update_enabled ?? DEFAULT_REMOTE_CONFIG.forceUpdateEnabled
    ),
    updateDownloadUrl: String(row.update_download_url ?? ""),
    bannersEnabled: Boolean(
      row.banners_enabled ?? DEFAULT_REMOTE_CONFIG.bannersEnabled
    ),
    notificationsEnabled: Boolean(
      row.notifications_enabled ?? DEFAULT_REMOTE_CONFIG.notificationsEnabled
    ),
    telemetryEnabled: Boolean(
      row.telemetry_enabled ?? DEFAULT_REMOTE_CONFIG.telemetryEnabled
    ),
    updatedBy: String(row.updated_by ?? ""),
    updatedAt: formatFaDateTime(row.updated_at as Date | string | null),
    updatedAtMillis: updatedMs,
  };
}

export async function pgFetchPublicRemoteConfig(): Promise<
  RemoteAppConfig & { updatedAtMillis: number; configExists: boolean }
> {
  if (!isPostgresConfigured()) {
    return { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0, configExists: false };
  }
  try {
    const res = await pgQuery("SELECT * FROM app_config WHERE id = $1 LIMIT 1", [
      "settings",
    ]);
    if (res.rows.length === 0) {
      return { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0, configExists: false };
    }
    return {
      ...mapAppConfigRow(res.rows[0]),
      configExists: true,
    };
  } catch {
    return { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0, configExists: false };
  }
}

export async function pgGetAdminVault(): Promise<{
  vault: AdminVaultData;
  exists: boolean;
}> {
  if (!isPostgresConfigured()) {
    return { vault: { ...DEFAULT_ADMIN_VAULT }, exists: false };
  }
  const res = await pgQuery("SELECT * FROM admin_vault WHERE id = $1 LIMIT 1", [
    "sms_secrets",
  ]);
  if (res.rows.length === 0) {
    return { vault: { ...DEFAULT_ADMIN_VAULT }, exists: false };
  }
  const r = res.rows[0];
  const mode: BackupStorageMode =
    r.backup_storage_mode === "S3" ? "S3" : "POSTGRES";
  return {
    exists: true,
    vault: {
      smsApiKey: String(r.sms_api_key ?? ""),
      smsSenderLine: String(r.sms_sender_line ?? ""),
      backupStorageMode: mode,
      cloudBackupNote: String(r.cloud_backup_note ?? ""),
      sessionTimeoutMinutes: Number(r.session_timeout_minutes ?? 30),
      updatedBy: String(r.updated_by ?? ""),
      updatedAt: formatFaDateTime(r.updated_at as Date | string | null),
    },
  };
}

export async function pgGetServerSmsApiKey(): Promise<string> {
  const fromEnv = process.env.SMS_IR_API_KEY?.trim() || "";
  if (fromEnv && fromEnv !== "YOUR_SMS_IR_API_KEY") return fromEnv;
  if (!isPostgresConfigured()) return "";
  try {
    const res = await pgQuery(
      "SELECT sms_api_key FROM admin_vault WHERE id = $1 LIMIT 1",
      ["sms_secrets"]
    );
    return String(res.rows[0]?.sms_api_key ?? "").trim();
  } catch {
    return "";
  }
}

export async function pgLogAdminAction(params: {
  actorEmail: string;
  action: string;
  target: string;
  summary: string;
  severity?: AuditSeverity;
}): Promise<void> {
  if (!isPostgresConfigured()) return;
  const id = makeSafeDocId("audit");
  const sev: AuditSeverity =
    params.severity === "WARNING" || params.severity === "SECURITY"
      ? params.severity
      : "INFO";
  await pgQuery(
    `INSERT INTO admin_audit_logs (id, actor_email, action, target, summary, severity, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
    [
      id,
      params.actorEmail.slice(0, 160),
      (params.action.trim() || "ACTION").slice(0, 60),
      (params.target.trim() || "system").slice(0, 120),
      (params.summary.trim() || "-").slice(0, 400),
      sev,
    ]
  ).catch(() => undefined);
}
