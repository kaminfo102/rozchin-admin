export interface RemoteAppConfig {
  googleSignInEnabled: boolean;
  emailAuthEnabled: boolean;
  phoneOtpEnabled: boolean;
  smsTemplateId: number;
  smsTemplateName: string;
  smsOtpParamName: string;
  smsOtpLength: number;
  smsOtpExpirySeconds: number;
  smsResendCooldownSeconds: number;
  smsMaxAttempts: number;
  smsGatewayUrl: string;
  smsDisabledMessage: string;
  cloudSyncEnabled: boolean;
  driveBackupEnabled: boolean;
  maintenanceMode: boolean;
  announcementText: string;
  minVersionCode: number;
  forceUpdateEnabled: boolean;
  updateDownloadUrl: string;
  bannersEnabled: boolean;
  notificationsEnabled: boolean;
  telemetryEnabled: boolean;
  updatedBy: string;
  updatedAt: string | null;
  updatedAtMillis?: number;
}

export const DEFAULT_REMOTE_CONFIG: RemoteAppConfig = {
  googleSignInEnabled: false,
  emailAuthEnabled: true,
  phoneOtpEnabled: true,
  smsTemplateId: 759122,
  smsTemplateName: "ksmk-otp",
  smsOtpParamName: "Code",
  smsOtpLength: 6,
  smsOtpExpirySeconds: 180,
  smsResendCooldownSeconds: 60,
  smsMaxAttempts: 5,
  smsGatewayUrl: "https://rozchin-admin.vercel.app/api/auth/otp/send",
  smsDisabledMessage: "",
  cloudSyncEnabled: true,
  driveBackupEnabled: true,
  maintenanceMode: false,
  announcementText: "",
  minVersionCode: 3,
  forceUpdateEnabled: false,
  updateDownloadUrl: "",
  bannersEnabled: true,
  notificationsEnabled: true,
  telemetryEnabled: true,
  updatedBy: "",
  updatedAt: null,
};

export function validateRemoteConfig(config: RemoteAppConfig): string | null {
  if (
    !Number.isInteger(config.smsTemplateId) ||
    config.smsTemplateId < 1 ||
    config.smsTemplateId > 99999999
  ) {
    return "کد قالب sms.ir باید عدد صحیح بین ۱ تا ۹۹۹۹۹۹۹۹ باشد.";
  }
  const tName = config.smsTemplateName.trim();
  if (tName.length < 1 || tName.length > 64) {
    return "عنوان قالب sms.ir باید بین ۱ تا ۶۴ کاراکتر باشد.";
  }
  const pName = config.smsOtpParamName.trim();
  if (pName.length < 1 || pName.length > 32) {
    return "نام پارامتر کد یکبار مصرف باید بین ۱ تا ۳۲ کاراکتر باشد.";
  }
  if (
    !Number.isInteger(config.smsOtpLength) ||
    config.smsOtpLength < 4 ||
    config.smsOtpLength > 8
  ) {
    return "تعداد ارقام کد یکبار مصرف باید بین ۴ تا ۸ باشد.";
  }
  if (
    !Number.isInteger(config.smsOtpExpirySeconds) ||
    config.smsOtpExpirySeconds < 60 ||
    config.smsOtpExpirySeconds > 900
  ) {
    return "مدت اعتبار کد باید بین ۶۰ تا ۹۰۰ ثانیه باشد.";
  }
  if (
    !Number.isInteger(config.smsResendCooldownSeconds) ||
    config.smsResendCooldownSeconds < 15 ||
    config.smsResendCooldownSeconds > 300
  ) {
    return "زمان انتظار ارسال مجدد باید بین ۱۵ تا ۳۰۰ ثانیه باشد.";
  }
  if (
    !Number.isInteger(config.smsMaxAttempts) ||
    config.smsMaxAttempts < 1 ||
    config.smsMaxAttempts > 10
  ) {
    return "حداکثر تلاش مجاز باید بین ۱ تا ۱۰ باشد.";
  }
  const gw = config.smsGatewayUrl.trim();
  if (!gw.startsWith("https://") || gw.length < 8 || gw.length > 200) {
    return "آدرس درگاه پیامک باید با https:// شروع شود و معتبر باشد.";
  }
  if (config.smsDisabledMessage.trim().length > 300) {
    return "متن پیام غیرفعالی پیامک نباید بیشتر از ۳۰۰ کاراکتر باشد.";
  }
  if (config.announcementText.trim().length > 500) {
    return "متن اطلاعیه نباید بیشتر از ۵۰۰ کاراکتر باشد.";
  }
  if (
    !Number.isInteger(config.minVersionCode) ||
    config.minVersionCode < 1 ||
    config.minVersionCode > 999999
  ) {
    return "حداقل کد نسخه باید عدد صحیح معتبر باشد.";
  }
  const dl = config.updateDownloadUrl.trim();
  if (dl.length > 0 && (!dl.startsWith("https://") || dl.length > 300)) {
    return "لینک بروزرسانی باید خالی یا با https:// شروع شود.";
  }
  return null;
}
