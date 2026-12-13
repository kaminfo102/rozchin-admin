import {
  Firestore,
  Timestamp,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";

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
}

export const DEFAULT_REMOTE_CONFIG: RemoteAppConfig = {
  googleSignInEnabled: true,
  emailAuthEnabled: true,
  phoneOtpEnabled: true,
  smsTemplateId: 759122,
  smsTemplateName: "ksmk-otp",
  smsOtpParamName: "Code",
  smsOtpLength: 6,
  smsOtpExpirySeconds: 180,
  smsResendCooldownSeconds: 60,
  smsMaxAttempts: 5,
  smsGatewayUrl: "https://api.sms.ir/v1/send/verify",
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

export const CONFIG_COLLECTION = "app_config";
export const CONFIG_DOCUMENT_ID = "settings";

function formatTimestamp(ts: unknown): string | null {
  if (ts instanceof Timestamp) {
    return ts.toDate().toLocaleString("fa-IR");
  }
  return null;
}

export function subscribeRemoteConfig(
  db: Firestore,
  onData: (config: RemoteAppConfig, exists: boolean) => void,
  onError: (err: Error) => void
): () => void {
  const ref = doc(db, CONFIG_COLLECTION, CONFIG_DOCUMENT_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_REMOTE_CONFIG }, false);
        return;
      }
      const data = snap.data();
      onData(
        {
          googleSignInEnabled: Boolean(
            data.googleSignInEnabled ?? DEFAULT_REMOTE_CONFIG.googleSignInEnabled
          ),
          emailAuthEnabled: Boolean(
            data.emailAuthEnabled ?? DEFAULT_REMOTE_CONFIG.emailAuthEnabled
          ),
          phoneOtpEnabled: Boolean(
            data.phoneOtpEnabled ?? DEFAULT_REMOTE_CONFIG.phoneOtpEnabled
          ),
          smsTemplateId: Number(
            data.smsTemplateId ?? DEFAULT_REMOTE_CONFIG.smsTemplateId
          ),
          smsTemplateName: String(
            data.smsTemplateName ?? DEFAULT_REMOTE_CONFIG.smsTemplateName
          ),
          smsOtpParamName: String(
            data.smsOtpParamName ?? DEFAULT_REMOTE_CONFIG.smsOtpParamName
          ),
          smsOtpLength: Number(
            data.smsOtpLength ?? DEFAULT_REMOTE_CONFIG.smsOtpLength
          ),
          smsOtpExpirySeconds: Number(
            data.smsOtpExpirySeconds ?? DEFAULT_REMOTE_CONFIG.smsOtpExpirySeconds
          ),
          smsResendCooldownSeconds: Number(
            data.smsResendCooldownSeconds ??
              DEFAULT_REMOTE_CONFIG.smsResendCooldownSeconds
          ),
          smsMaxAttempts: Number(
            data.smsMaxAttempts ?? DEFAULT_REMOTE_CONFIG.smsMaxAttempts
          ),
          smsGatewayUrl: String(
            data.smsGatewayUrl ?? DEFAULT_REMOTE_CONFIG.smsGatewayUrl
          ),
          smsDisabledMessage: String(data.smsDisabledMessage ?? ""),
          cloudSyncEnabled: Boolean(
            data.cloudSyncEnabled ?? DEFAULT_REMOTE_CONFIG.cloudSyncEnabled
          ),
          driveBackupEnabled: Boolean(
            data.driveBackupEnabled ?? DEFAULT_REMOTE_CONFIG.driveBackupEnabled
          ),
          maintenanceMode: Boolean(
            data.maintenanceMode ?? DEFAULT_REMOTE_CONFIG.maintenanceMode
          ),
          announcementText: String(data.announcementText ?? ""),
          minVersionCode: Number(
            data.minVersionCode ?? DEFAULT_REMOTE_CONFIG.minVersionCode
          ),
          forceUpdateEnabled: Boolean(
            data.forceUpdateEnabled ?? DEFAULT_REMOTE_CONFIG.forceUpdateEnabled
          ),
          updateDownloadUrl: String(data.updateDownloadUrl ?? ""),
          bannersEnabled: Boolean(
            data.bannersEnabled ?? DEFAULT_REMOTE_CONFIG.bannersEnabled
          ),
          notificationsEnabled: Boolean(
            data.notificationsEnabled ?? DEFAULT_REMOTE_CONFIG.notificationsEnabled
          ),
          telemetryEnabled: Boolean(
            data.telemetryEnabled ?? DEFAULT_REMOTE_CONFIG.telemetryEnabled
          ),
          updatedBy: String(data.updatedBy ?? ""),
          updatedAt: formatTimestamp(data.updatedAt),
        },
        true
      );
    },
    (error) => onError(error)
  );
}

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

export async function saveRemoteConfig(
  db: Firestore,
  config: RemoteAppConfig,
  adminEmail: string
): Promise<void> {
  const err = validateRemoteConfig(config);
  if (err) {
    throw new Error(err);
  }
  const ref = doc(db, CONFIG_COLLECTION, CONFIG_DOCUMENT_ID);
  await setDoc(
    ref,
    {
      googleSignInEnabled: Boolean(config.googleSignInEnabled),
      emailAuthEnabled: Boolean(config.emailAuthEnabled),
      phoneOtpEnabled: Boolean(config.phoneOtpEnabled),
      smsTemplateId: Math.trunc(config.smsTemplateId),
      smsTemplateName: config.smsTemplateName.trim(),
      smsOtpParamName: config.smsOtpParamName.trim(),
      smsOtpLength: Math.trunc(config.smsOtpLength),
      smsOtpExpirySeconds: Math.trunc(config.smsOtpExpirySeconds),
      smsResendCooldownSeconds: Math.trunc(config.smsResendCooldownSeconds),
      smsMaxAttempts: Math.trunc(config.smsMaxAttempts),
      smsGatewayUrl: config.smsGatewayUrl.trim(),
      smsDisabledMessage: config.smsDisabledMessage.trim(),
      cloudSyncEnabled: Boolean(config.cloudSyncEnabled),
      driveBackupEnabled: Boolean(config.driveBackupEnabled),
      maintenanceMode: Boolean(config.maintenanceMode),
      announcementText: config.announcementText.trim(),
      minVersionCode: Math.trunc(config.minVersionCode),
      forceUpdateEnabled: Boolean(config.forceUpdateEnabled),
      updateDownloadUrl: config.updateDownloadUrl.trim(),
      bannersEnabled: Boolean(config.bannersEnabled),
      notificationsEnabled: Boolean(config.notificationsEnabled),
      telemetryEnabled: Boolean(config.telemetryEnabled),
      updatedBy: adminEmail,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
