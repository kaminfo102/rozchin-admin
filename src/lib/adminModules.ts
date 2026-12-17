export function makeSafeDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24) || "id";
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

/* =========================================================
 * 1. ADMIN VAULT (Server-Only SMS & Cloud Backup Config)
 * ========================================================= */

export type BackupStorageMode = "POSTGRES" | "S3";

export interface AdminVaultData {
  smsApiKey: string;
  smsSenderLine: string;
  backupStorageMode: BackupStorageMode;
  cloudBackupNote: string;
  sessionTimeoutMinutes: number;
  updatedBy: string;
  updatedAt: string | null;
}

export const DEFAULT_ADMIN_VAULT: AdminVaultData = {
  smsApiKey: "",
  smsSenderLine: "",
  backupStorageMode: "POSTGRES",
  cloudBackupNote: "",
  sessionTimeoutMinutes: 30,
  updatedBy: "",
  updatedAt: null,
};

export function validateAdminVault(vault: AdminVaultData): string | null {
  if (vault.smsApiKey.trim().length > 200) {
    return "کلید API پیامک نباید بیشتر از ۲۰۰ کاراکتر باشد.";
  }
  if (vault.smsSenderLine.trim().length > 40) {
    return "شماره خط ارسال نباید بیشتر از ۴۰ کاراکتر باشد.";
  }
  if (vault.cloudBackupNote.trim().length > 300) {
    return "یادداشت فنی نباید بیشتر از ۳۰۰ کاراکتر باشد.";
  }
  if (
    !Number.isInteger(vault.sessionTimeoutMinutes) ||
    vault.sessionTimeoutMinutes < 5 ||
    vault.sessionTimeoutMinutes > 120
  ) {
    return "زمان قفل خودکار نشست باید بین ۵ تا ۱۲۰ دقیقه باشد.";
  }
  return null;
}

/* =========================================================
 * 2. RBAC ALLOWLIST
 * ========================================================= */

export type AdminRole = "SUPER_ADMIN" | "ADMIN" | "MODERATOR";

export interface AdminAllowlistEntry {
  email: string;
  label: string;
  role: AdminRole;
  phoneNumber: string;
  active: boolean;
  addedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

/* =========================================================
 * 3. IMMUTABLE AUDIT LOGS
 * ========================================================= */

export type AuditSeverity = "INFO" | "WARNING" | "SECURITY";

export interface AdminAuditLogItem {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  summary: string;
  severity: AuditSeverity;
  createdAt: string | null;
}

/* =========================================================
 * 4. USERS & BEHAVIOR TELEMETRY
 * ========================================================= */

export type AccountStatus = "ACTIVE" | "SUSPENDED";

export interface ManagedUserRecord {
  userId: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  roleTitle: string;
  language: string;
  themeMode: string;
  accentPalette: string;
  accountStatus: AccountStatus;
  adminNote: string;
  appVersionCode: number;
  appVersionName: string;
  deviceModel: string;
  sessionCount: number;
  totalTasksCount: number;
  completedTasksCount: number;
  totalGoalsCount: number;
  focusMinutesTotal: number;
  hasCloudBackup: boolean;
  cloudBackupBytes: number;
  lastActiveAt: string | null;
  lastActiveMillis: number;
  updatedAt: string | null;
}

export interface UserActivityLogItem {
  id: string;
  userId: string;
  eventType: string;
  screenName: string;
  detail: string;
  appVersionCode: number;
  createdAt: string | null;
}

/* =========================================================
 * 5. PUBLIC & TARGETED NOTIFICATIONS
 * ========================================================= */

export type BroadcastCategory = "INFO" | "UPDATE" | "OFFER" | "ALERT";
export type TargetLang = "ALL" | "FA" | "EN";

export interface BroadcastNotificationInput {
  id?: string;
  title: string;
  body: string;
  category: BroadcastCategory;
  actionLabel: string;
  actionUrl: string;
  targetLang: TargetLang;
  active: boolean;
  pinned: boolean;
}

export interface BroadcastNotificationItem extends BroadcastNotificationInput {
  id: string;
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export function validateBroadcastNotification(
  input: BroadcastNotificationInput
): string | null {
  const t = input.title.trim();
  const b = input.body.trim();
  if (t.length < 1 || t.length > 120) {
    return "عنوان اعلان باید بین ۱ تا ۱۲۰ کاراکتر باشد.";
  }
  if (b.length < 1 || b.length > 600) {
    return "متن اعلان باید بین ۱ تا ۶۰۰ کاراکتر باشد.";
  }
  if (input.actionLabel.trim().length > 40) {
    return "متن دکمه اعلان نباید بیشتر از ۴۰ کاراکتر باشد.";
  }
  const url = input.actionUrl.trim();
  if (url.length > 0 && (!url.startsWith("https://") || url.length > 300)) {
    return "لینک دکمه اعلان باید خالی یا با https:// شروع شود.";
  }
  return null;
}

export type UserNotificationCategory = "INFO" | "SUPPORT" | "REWARD" | "WARNING";

export interface UserNotificationInput {
  userId: string;
  title: string;
  body: string;
  category: UserNotificationCategory;
  actionLabel: string;
  actionUrl: string;
}

export interface UserNotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: UserNotificationCategory;
  actionLabel: string;
  actionUrl: string;
  read: boolean;
  createdBy: string;
  createdAt: string | null;
}

export function validateUserNotification(input: UserNotificationInput): string | null {
  const t = input.title.trim();
  const b = input.body.trim();
  if (!input.userId.trim()) return "لطفاً کاربر مقصد را انتخاب کنید.";
  if (t.length < 1 || t.length > 120) {
    return "عنوان پیام باید بین ۱ تا ۱۲۰ کاراکتر باشد.";
  }
  if (b.length < 1 || b.length > 600) {
    return "متن پیام باید بین ۱ تا ۶۰۰ کاراکتر باشد.";
  }
  if (input.actionLabel.trim().length > 40) {
    return "عنوان دکمه نباید بیشتر از ۴۰ کاراکتر باشد.";
  }
  const url = input.actionUrl.trim();
  if (url.length > 0 && (!url.startsWith("https://") || url.length > 300)) {
    return "لینک اکشن باید خالی یا با https:// شروع شود.";
  }
  return null;
}

/* =========================================================
 * 6. PROMOTIONAL BANNER PANELS
 * ========================================================= */

export type BannerPlacement =
  | "TODAY_TOP"
  | "TODAY_BOTTOM"
  | "CALENDAR_TOP"
  | "GOALS_TOP"
  | "ALL_SCREENS";

export type BannerStyleVariant =
  | "CARD_GRADIENT"
  | "COMPACT_STRIP"
  | "SPOTLIGHT_HERO";

export type BannerActionType = "NONE" | "URL" | "SCREEN";

export interface PromoBannerInput {
  id?: string;
  title: string;
  subtitle: string;
  badgeText: string;
  ctaText: string;
  actionType: BannerActionType;
  actionValue: string;
  imageUrl: string;
  placement: BannerPlacement;
  styleVariant: BannerStyleVariant;
  accentHex: string;
  priority: number;
  targetLang: TargetLang;
  dismissible: boolean;
  active: boolean;
  startsAtMillis: number;
  endsAtMillis: number;
}

export interface PromoBannerItem extends PromoBannerInput {
  id: string;
  impressionCount: number;
  clickCount: number;
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export const DEFAULT_PROMO_BANNER_INPUT: PromoBannerInput = {
  title: "",
  subtitle: "",
  badgeText: "پیشنهاد ویژه",
  ctaText: "مشاهده",
  actionType: "NONE",
  actionValue: "",
  imageUrl: "",
  placement: "TODAY_TOP",
  styleVariant: "CARD_GRADIENT",
  accentHex: "#059669",
  priority: 10,
  targetLang: "ALL",
  dismissible: true,
  active: true,
  startsAtMillis: 0,
  endsAtMillis: 0,
};

export function validatePromoBanner(input: PromoBannerInput): string | null {
  const title = input.title.trim();
  if (title.length < 1 || title.length > 100) {
    return "عنوان بنر تبلیغاتی باید بین ۱ تا ۱۰۰ کاراکتر باشد.";
  }
  if (input.subtitle.trim().length > 240) {
    return "توضیح بنر نباید بیشتر از ۲۴۰ کاراکتر باشد.";
  }
  if (input.badgeText.trim().length > 32) {
    return "متن برچسب نباید بیشتر از ۳۲ کاراکتر باشد.";
  }
  if (input.ctaText.trim().length > 40) {
    return "متن دکمه CTA نباید بیشتر از ۴۰ کاراکتر باشد.";
  }
  const actionValue = input.actionValue.trim();
  if (actionValue.length > 300) {
    return "مقدار مقصد اکشن نباید بیشتر از ۳۰۰ کاراکتر باشد.";
  }
  if (input.actionType === "URL" && !actionValue.startsWith("https://")) {
    return "برای اکشن لینک خارجی، آدرس باید با https:// شروع شود.";
  }
  if (input.actionType === "SCREEN" && actionValue.length === 0) {
    return "برای اکشن صفحه داخلی، نام صفحه مقصد را انتخاب کنید.";
  }
  const imageUrl = input.imageUrl.trim();
  if (
    imageUrl.length > 0 &&
    (!imageUrl.startsWith("https://") || imageUrl.length > 400)
  ) {
    return "آدرس تصویر بنر باید خالی یا لینک معتبر https:// باشد.";
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(input.accentHex.trim())) {
    return "کد رنگ بنر باید ۶ رقمی هگز معتبر باشد (مثال: #059669).";
  }
  if (
    !Number.isInteger(input.priority) ||
    input.priority < 0 ||
    input.priority > 1000
  ) {
    return "اولویت نمایش باید عدد صحیح بین ۰ تا ۱۰۰۰ باشد.";
  }
  if (
    input.endsAtMillis > 0 &&
    input.startsAtMillis > 0 &&
    input.endsAtMillis <= input.startsAtMillis
  ) {
    return "تاریخ پایان نمایش باید بعد از تاریخ شروع باشد.";
  }
  return null;
}
