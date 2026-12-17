import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import {
  AdminVaultData,
  validateAdminVault,
} from "@/lib/adminModules";
import { pgLogAdminAction, pgQuery } from "@/lib/postgres";
import { RemoteAppConfig, validateRemoteConfig } from "@/lib/remoteConfig";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "احراز هویت مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      type?: unknown;
      config?: RemoteAppConfig;
      vault?: AdminVaultData;
    };

    if (body.type === "vault" && body.vault) {
      const err = validateAdminVault(body.vault);
      if (err) {
        return NextResponse.json({ ok: false, message: err }, { status: 400 });
      }
      const mode = body.vault.backupStorageMode === "S3" ? "S3" : "POSTGRES";
      await pgQuery(
        `INSERT INTO admin_vault (
           id, sms_api_key, sms_sender_line, backup_storage_mode, cloud_backup_note,
           session_timeout_minutes, updated_by, updated_at
         ) VALUES ('sms_secrets', $1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (id) DO UPDATE SET
           sms_api_key = EXCLUDED.sms_api_key,
           sms_sender_line = EXCLUDED.sms_sender_line,
           backup_storage_mode = EXCLUDED.backup_storage_mode,
           cloud_backup_note = EXCLUDED.cloud_backup_note,
           session_timeout_minutes = EXCLUDED.session_timeout_minutes,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [
          body.vault.smsApiKey.trim(),
          body.vault.smsSenderLine.trim(),
          mode,
          body.vault.cloudBackupNote.trim(),
          Math.trunc(body.vault.sessionTimeoutMinutes),
          admin.email,
        ]
      );

      await pgLogAdminAction({
        actorEmail: admin.email,
        action: "UPDATE_ADMIN_VAULT",
        target: "admin_vault/sms_secrets",
        summary: "تنظیمات محرمانه sms.ir و گاوصندوق ابری بروزرسانی شد.",
        severity: "SECURITY",
      });

      return NextResponse.json({ ok: true });
    }

    if (body.type === "config" && body.config) {
      const err = validateRemoteConfig(body.config);
      if (err) {
        return NextResponse.json({ ok: false, message: err }, { status: 400 });
      }
      const c = body.config;
      await pgQuery(
        `INSERT INTO app_config (
           id, google_sign_in_enabled, email_auth_enabled, phone_otp_enabled,
           sms_template_id, sms_template_name, sms_otp_param_name, sms_otp_length,
           sms_otp_expiry_seconds, sms_resend_cooldown_seconds, sms_max_attempts,
           sms_gateway_url, sms_disabled_message, cloud_sync_enabled, drive_backup_enabled,
           maintenance_mode, announcement_text, min_version_code, force_update_enabled,
           update_download_url, banners_enabled, notifications_enabled, telemetry_enabled,
           updated_by, updated_at
         ) VALUES (
           'settings',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           google_sign_in_enabled = EXCLUDED.google_sign_in_enabled,
           email_auth_enabled = EXCLUDED.email_auth_enabled,
           phone_otp_enabled = EXCLUDED.phone_otp_enabled,
           sms_template_id = EXCLUDED.sms_template_id,
           sms_template_name = EXCLUDED.sms_template_name,
           sms_otp_param_name = EXCLUDED.sms_otp_param_name,
           sms_otp_length = EXCLUDED.sms_otp_length,
           sms_otp_expiry_seconds = EXCLUDED.sms_otp_expiry_seconds,
           sms_resend_cooldown_seconds = EXCLUDED.sms_resend_cooldown_seconds,
           sms_max_attempts = EXCLUDED.sms_max_attempts,
           sms_gateway_url = EXCLUDED.sms_gateway_url,
           sms_disabled_message = EXCLUDED.sms_disabled_message,
           cloud_sync_enabled = EXCLUDED.cloud_sync_enabled,
           drive_backup_enabled = EXCLUDED.drive_backup_enabled,
           maintenance_mode = EXCLUDED.maintenance_mode,
           announcement_text = EXCLUDED.announcement_text,
           min_version_code = EXCLUDED.min_version_code,
           force_update_enabled = EXCLUDED.force_update_enabled,
           update_download_url = EXCLUDED.update_download_url,
           banners_enabled = EXCLUDED.banners_enabled,
           notifications_enabled = EXCLUDED.notifications_enabled,
           telemetry_enabled = EXCLUDED.telemetry_enabled,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()`,
        [
          false,
          Boolean(c.emailAuthEnabled),
          Boolean(c.phoneOtpEnabled),
          Math.trunc(c.smsTemplateId),
          c.smsTemplateName.trim(),
          c.smsOtpParamName.trim(),
          Math.trunc(c.smsOtpLength),
          Math.trunc(c.smsOtpExpirySeconds),
          Math.trunc(c.smsResendCooldownSeconds),
          Math.trunc(c.smsMaxAttempts),
          c.smsGatewayUrl.trim(),
          c.smsDisabledMessage.trim(),
          Boolean(c.cloudSyncEnabled),
          Boolean(c.driveBackupEnabled),
          Boolean(c.maintenanceMode),
          c.announcementText.trim(),
          Math.trunc(c.minVersionCode),
          Boolean(c.forceUpdateEnabled),
          c.updateDownloadUrl.trim(),
          Boolean(c.bannersEnabled),
          Boolean(c.notificationsEnabled),
          Boolean(c.telemetryEnabled),
          admin.email,
        ]
      );

      await pgLogAdminAction({
        actorEmail: admin.email,
        action: "UPDATE_REMOTE_CONFIG",
        target: "app_config/settings",
        summary: `تنظیمات عمومی اپ بروزرسانی شد (OTP=${c.phoneOtpEnabled}, MinVer=${c.minVersionCode}, Maint=${c.maintenanceMode}).`,
        severity: c.maintenanceMode || c.forceUpdateEnabled ? "WARNING" : "INFO",
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { ok: false, message: "درخواست نامعتبر است." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "خطا در ذخیره تنظیمات.",
      },
      { status: 500 }
    );
  }
}
