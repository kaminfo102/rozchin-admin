import {
  Firestore,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";

export function makeSafeDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 24) || "id";
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function formatFaTimestamp(ts: unknown): string | null {
  if (ts instanceof Timestamp) {
    return ts.toDate().toLocaleString("fa-IR");
  }
  return null;
}

export function timestampToMillis(ts: unknown): number {
  if (ts instanceof Timestamp) {
    return ts.toMillis();
  }
  return 0;
}

/* =========================================================
 * 1. ADMIN VAULT (/admin_vault/sms_secrets)
 * ========================================================= */

export interface AdminVaultData {
  smsApiKey: string;
  smsSenderLine: string;
  firebaseWebClientId: string;
  firebaseProjectNote: string;
  sessionTimeoutMinutes: number;
  updatedBy: string;
  updatedAt: string | null;
}

export const DEFAULT_ADMIN_VAULT: AdminVaultData = {
  smsApiKey: "",
  smsSenderLine: "",
  firebaseWebClientId: "",
  firebaseProjectNote: "",
  sessionTimeoutMinutes: 30,
  updatedBy: "",
  updatedAt: null,
};

export function subscribeAdminVault(
  db: Firestore,
  onData: (vault: AdminVaultData, exists: boolean) => void,
  onError: (err: Error) => void
): () => void {
  const ref = doc(db, "admin_vault", "sms_secrets");
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_ADMIN_VAULT }, false);
        return;
      }
      const d = snap.data();
      onData(
        {
          smsApiKey: String(d.smsApiKey ?? ""),
          smsSenderLine: String(d.smsSenderLine ?? ""),
          firebaseWebClientId: String(d.firebaseWebClientId ?? ""),
          firebaseProjectNote: String(d.firebaseProjectNote ?? ""),
          sessionTimeoutMinutes: Number(d.sessionTimeoutMinutes ?? 30),
          updatedBy: String(d.updatedBy ?? ""),
          updatedAt: formatFaTimestamp(d.updatedAt),
        },
        true
      );
    },
    (err) => onError(err)
  );
}

export function validateAdminVault(vault: AdminVaultData): string | null {
  if (vault.smsApiKey.trim().length > 200) {
    return "کلید API پیامک نباید بیشتر از ۲۰۰ کاراکتر باشد.";
  }
  if (vault.smsSenderLine.trim().length > 40) {
    return "شماره خط ارسال نباید بیشتر از ۴۰ کاراکتر باشد.";
  }
  if (vault.firebaseWebClientId.trim().length > 200) {
    return "شناسه Web Client ID نباید بیشتر از ۲۰۰ کاراکتر باشد.";
  }
  if (vault.firebaseProjectNote.trim().length > 300) {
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

export async function saveAdminVault(
  db: Firestore,
  vault: AdminVaultData,
  adminEmail: string
): Promise<void> {
  const err = validateAdminVault(vault);
  if (err) throw new Error(err);

  const ref = doc(db, "admin_vault", "sms_secrets");
  const snap = await getDoc(ref);
  const payload = {
    smsApiKey: vault.smsApiKey.trim(),
    smsSenderLine: vault.smsSenderLine.trim(),
    firebaseWebClientId: vault.firebaseWebClientId.trim(),
    firebaseProjectNote: vault.firebaseProjectNote.trim(),
    sessionTimeoutMinutes: Math.trunc(vault.sessionTimeoutMinutes),
    updatedBy: adminEmail,
    updatedAt: serverTimestamp(),
  };

  if (snap.exists()) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, payload);
  }
}

/* =========================================================
 * 2. RBAC ALLOWLIST (/admin_allowlist/{email})
 * ========================================================= */

export type AdminRole = "ADMIN" | "MODERATOR";

export interface AdminAllowlistEntry {
  email: string;
  label: string;
  role: AdminRole;
  active: boolean;
  addedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export function subscribeMyAdminAllowlist(
  db: Firestore,
  email: string,
  onData: (entry: AdminAllowlistEntry | null) => void,
  onError: (err: Error) => void
): () => void {
  const ref = doc(db, "admin_allowlist", email);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        email: String(d.email ?? email),
        label: String(d.label ?? ""),
        role: d.role === "ADMIN" ? "ADMIN" : "MODERATOR",
        active: Boolean(d.active),
        addedBy: String(d.addedBy ?? ""),
        createdAt: formatFaTimestamp(d.createdAt),
        updatedAt: formatFaTimestamp(d.updatedAt),
      });
    },
    (err) => onError(err)
  );
}

export function subscribeAdminAllowlist(
  db: Firestore,
  onData: (entries: AdminAllowlistEntry[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(collection(db, "admin_allowlist"), orderBy("createdAt", "desc"), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          email: String(d.email ?? docSnap.id),
          label: String(d.label ?? ""),
          role: d.role === "ADMIN" ? ("ADMIN" as AdminRole) : ("MODERATOR" as AdminRole),
          active: Boolean(d.active),
          addedBy: String(d.addedBy ?? ""),
          createdAt: formatFaTimestamp(d.createdAt),
          updatedAt: formatFaTimestamp(d.updatedAt),
        };
      });
      onData(items);
    },
    (err) => onError(err)
  );
}

const EMAIL_KEY_REGEX = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

export async function upsertAdminAllowlistEntry(
  db: Firestore,
  input: { email: string; label: string; role: AdminRole; active: boolean },
  superAdminEmail: string
): Promise<void> {
  const emailKey = input.email.trim().toLowerCase();
  const label = input.label.trim();
  if (!EMAIL_KEY_REGEX.test(emailKey) || emailKey.length < 3 || emailKey.length > 160) {
    throw new Error("فرمت ایمیل مدیر همکار معتبر نیست.");
  }
  if (label.length < 1 || label.length > 80) {
    throw new Error("عنوان یا نام مدیر همکار باید بین ۱ تا ۸۰ کاراکتر باشد.");
  }

  const ref = doc(db, "admin_allowlist", emailKey);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await updateDoc(ref, {
      label,
      role: input.role,
      active: Boolean(input.active),
      addedBy: superAdminEmail,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      email: emailKey,
      label,
      role: input.role,
      active: Boolean(input.active),
      addedBy: superAdminEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export async function deleteAdminAllowlistEntry(
  db: Firestore,
  emailKey: string
): Promise<void> {
  await deleteDoc(doc(db, "admin_allowlist", emailKey));
}

/* =========================================================
 * 3. IMMUTABLE AUDIT LOGS (/admin_audit_logs)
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

export async function logAdminAction(
  db: Firestore,
  actorEmail: string,
  action: string,
  target: string,
  summary: string,
  severity: AuditSeverity = "INFO"
): Promise<void> {
  const logId = makeSafeDocId("audit");
  await setDoc(doc(db, "admin_audit_logs", logId), {
    actorEmail: actorEmail.slice(0, 160),
    action: (action.trim() || "ACTION").slice(0, 60),
    target: (target.trim() || "system").slice(0, 120),
    summary: (summary.trim() || "-").slice(0, 400),
    severity,
    createdAt: serverTimestamp(),
  });
}

export function subscribeAdminAuditLogs(
  db: Firestore,
  onData: (items: AdminAuditLogItem[]) => void,
  onError: (err: Error) => void,
  maxItems = 80
): () => void {
  const q = query(
    collection(db, "admin_audit_logs"),
    orderBy("createdAt", "desc"),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const sev =
            d.severity === "WARNING" || d.severity === "SECURITY"
              ? (d.severity as AuditSeverity)
              : "INFO";
          return {
            id: docSnap.id,
            actorEmail: String(d.actorEmail ?? ""),
            action: String(d.action ?? ""),
            target: String(d.target ?? ""),
            summary: String(d.summary ?? ""),
            severity: sev,
            createdAt: formatFaTimestamp(d.createdAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

/* =========================================================
 * 4. USERS & BEHAVIOR TELEMETRY (/users & /activity_logs)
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

export function subscribeManagedUsers(
  db: Firestore,
  onData: (users: ManagedUserRecord[]) => void,
  onError: (err: Error) => void,
  maxUsers = 200
): () => void {
  const q = query(collection(db, "users"), orderBy("updatedAt", "desc"), limit(maxUsers));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            userId: String(d.userId ?? docSnap.id),
            displayName: String(d.displayName ?? "کاربر روزچین"),
            email: String(d.email ?? ""),
            phoneNumber: String(d.phoneNumber ?? ""),
            roleTitle: String(d.roleTitle ?? ""),
            language: String(d.language ?? "FA"),
            themeMode: String(d.themeMode ?? "LIGHT"),
            accentPalette: String(d.accentPalette ?? "MINT"),
            accountStatus:
              d.accountStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
            adminNote: String(d.adminNote ?? ""),
            appVersionCode: Number(d.appVersionCode ?? 0),
            appVersionName: String(d.appVersionName ?? ""),
            deviceModel: String(d.deviceModel ?? ""),
            sessionCount: Number(d.sessionCount ?? 0),
            totalTasksCount: Number(d.totalTasksCount ?? 0),
            completedTasksCount: Number(d.completedTasksCount ?? 0),
            totalGoalsCount: Number(d.totalGoalsCount ?? 0),
            focusMinutesTotal: Number(d.focusMinutesTotal ?? 0),
            lastActiveAt: formatFaTimestamp(d.lastActiveAt ?? d.updatedAt),
            lastActiveMillis: timestampToMillis(d.lastActiveAt ?? d.updatedAt),
            updatedAt: formatFaTimestamp(d.updatedAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

export function subscribeUserActivityLogs(
  db: Firestore,
  userId: string,
  onData: (logs: UserActivityLogItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, "users", userId, "activity_logs"),
    orderBy("createdAt", "desc"),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            userId: String(d.userId ?? userId),
            eventType: String(d.eventType ?? ""),
            screenName: String(d.screenName ?? ""),
            detail: String(d.detail ?? ""),
            appVersionCode: Number(d.appVersionCode ?? 0),
            createdAt: formatFaTimestamp(d.createdAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

export async function updateUserModeration(
  db: Firestore,
  userId: string,
  accountStatus: AccountStatus,
  adminNote: string
): Promise<void> {
  const trimmedNote = adminNote.trim().slice(0, 500);
  await updateDoc(doc(db, "users", userId), {
    accountStatus,
    adminNote: trimmedNote.length > 0 ? trimmedNote : null,
    updatedAt: serverTimestamp(),
  });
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

export function subscribeBroadcastNotifications(
  db: Firestore,
  onData: (items: BroadcastNotificationItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, "broadcast_notifications"),
    orderBy("createdAt", "desc"),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const cat: BroadcastCategory =
            d.category === "UPDATE" || d.category === "OFFER" || d.category === "ALERT"
              ? d.category
              : "INFO";
          const lang: TargetLang =
            d.targetLang === "FA" || d.targetLang === "EN" ? d.targetLang : "ALL";
          return {
            id: docSnap.id,
            title: String(d.title ?? ""),
            body: String(d.body ?? ""),
            category: cat,
            actionLabel: String(d.actionLabel ?? ""),
            actionUrl: String(d.actionUrl ?? ""),
            targetLang: lang,
            active: Boolean(d.active),
            pinned: Boolean(d.pinned),
            createdBy: String(d.createdBy ?? ""),
            createdAt: formatFaTimestamp(d.createdAt),
            updatedAt: formatFaTimestamp(d.updatedAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

export function validateBroadcastNotification(input: BroadcastNotificationInput): string | null {
  const t = input.title.trim();
  const b = input.body.trim();
  if (t.length < 1 || t.length > 120) return "عنوان اعلان باید بین ۱ تا ۱۲۰ کاراکتر باشد.";
  if (b.length < 1 || b.length > 600) return "متن اعلان باید بین ۱ تا ۶۰۰ کاراکتر باشد.";
  if (input.actionLabel.trim().length > 40) return "متن دکمه اعلان نباید بیشتر از ۴۰ کاراکتر باشد.";
  const url = input.actionUrl.trim();
  if (url.length > 0 && (!url.startsWith("https://") || url.length > 300)) {
    return "لینک دکمه اعلان باید خالی یا با https:// شروع شود.";
  }
  return null;
}

export async function saveBroadcastNotification(
  db: Firestore,
  input: BroadcastNotificationInput,
  adminEmail: string
): Promise<string> {
  const err = validateBroadcastNotification(input);
  if (err) throw new Error(err);

  const id = input.id?.trim() || makeSafeDocId("bcast");
  const ref = doc(db, "broadcast_notifications", id);
  const payload = {
    title: input.title.trim(),
    body: input.body.trim(),
    category: input.category,
    actionLabel: input.actionLabel.trim(),
    actionUrl: input.actionUrl.trim(),
    targetLang: input.targetLang,
    active: Boolean(input.active),
    pinned: Boolean(input.pinned),
    createdBy: adminEmail,
    updatedAt: serverTimestamp(),
  };

  if (input.id) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
    });
  }
  return id;
}

export async function deleteBroadcastNotification(
  db: Firestore,
  id: string
): Promise<void> {
  await deleteDoc(doc(db, "broadcast_notifications", id));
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

export function subscribeUserNotificationsForAdmin(
  db: Firestore,
  userId: string,
  onData: (items: UserNotificationItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, "users", userId, "notifications"),
    orderBy("createdAt", "desc"),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const cat: UserNotificationCategory =
            d.category === "SUPPORT" || d.category === "REWARD" || d.category === "WARNING"
              ? d.category
              : "INFO";
          return {
            id: docSnap.id,
            userId: String(d.userId ?? userId),
            title: String(d.title ?? ""),
            body: String(d.body ?? ""),
            category: cat,
            actionLabel: String(d.actionLabel ?? ""),
            actionUrl: String(d.actionUrl ?? ""),
            read: Boolean(d.read),
            createdBy: String(d.createdBy ?? ""),
            createdAt: formatFaTimestamp(d.createdAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

export async function sendTargetedUserNotification(
  db: Firestore,
  input: UserNotificationInput,
  adminEmail: string
): Promise<string> {
  const t = input.title.trim();
  const b = input.body.trim();
  if (!input.userId.trim()) throw new Error("لطفاً کاربر مقصد را انتخاب کنید.");
  if (t.length < 1 || t.length > 120) throw new Error("عنوان پیام باید بین ۱ تا ۱۲۰ کاراکتر باشد.");
  if (b.length < 1 || b.length > 600) throw new Error("متن پیام باید بین ۱ تا ۶۰۰ کاراکتر باشد.");
  if (input.actionLabel.trim().length > 40) throw new Error("عنوان دکمه نباید بیشتر از ۴۰ کاراکتر باشد.");
  const url = input.actionUrl.trim();
  if (url.length > 0 && (!url.startsWith("https://") || url.length > 300)) {
    throw new Error("لینک اکشن باید خالی یا با https:// شروع شود.");
  }

  const notifId = makeSafeDocId("unotif");
  await setDoc(doc(db, "users", input.userId, "notifications", notifId), {
    userId: input.userId,
    title: t,
    body: b,
    category: input.category,
    actionLabel: input.actionLabel.trim(),
    actionUrl: url,
    read: false,
    createdBy: adminEmail,
    createdAt: serverTimestamp(),
  });
  return notifId;
}

export async function deleteTargetedUserNotification(
  db: Firestore,
  userId: string,
  notifId: string
): Promise<void> {
  await deleteDoc(doc(db, "users", userId, "notifications", notifId));
}

/* =========================================================
 * 6. PROMOTIONAL BANNER PANELS (/promo_banners)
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

export function subscribePromoBanners(
  db: Firestore,
  onData: (items: PromoBannerItem[]) => void,
  onError: (err: Error) => void
): () => void {
  const q = query(
    collection(db, "promo_banners"),
    orderBy("priority", "desc"),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const placement: BannerPlacement =
            d.placement === "TODAY_BOTTOM" ||
            d.placement === "CALENDAR_TOP" ||
            d.placement === "GOALS_TOP" ||
            d.placement === "ALL_SCREENS"
              ? d.placement
              : "TODAY_TOP";
          const styleVariant: BannerStyleVariant =
            d.styleVariant === "COMPACT_STRIP" || d.styleVariant === "SPOTLIGHT_HERO"
              ? d.styleVariant
              : "CARD_GRADIENT";
          const actionType: BannerActionType =
            d.actionType === "URL" || d.actionType === "SCREEN" ? d.actionType : "NONE";
          const lang: TargetLang =
            d.targetLang === "FA" || d.targetLang === "EN" ? d.targetLang : "ALL";
          return {
            id: docSnap.id,
            title: String(d.title ?? ""),
            subtitle: String(d.subtitle ?? ""),
            badgeText: String(d.badgeText ?? ""),
            ctaText: String(d.ctaText ?? ""),
            actionType,
            actionValue: String(d.actionValue ?? ""),
            imageUrl: String(d.imageUrl ?? ""),
            placement,
            styleVariant,
            accentHex: String(d.accentHex ?? "#059669"),
            priority: Number(d.priority ?? 0),
            targetLang: lang,
            dismissible: d.dismissible !== false,
            active: Boolean(d.active),
            startsAtMillis: Number(d.startsAtMillis ?? 0),
            endsAtMillis: Number(d.endsAtMillis ?? 0),
            impressionCount: Number(d.impressionCount ?? 0),
            clickCount: Number(d.clickCount ?? 0),
            createdBy: String(d.createdBy ?? ""),
            createdAt: formatFaTimestamp(d.createdAt),
            updatedAt: formatFaTimestamp(d.updatedAt),
          };
        })
      );
    },
    (err) => onError(err)
  );
}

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
  if (imageUrl.length > 0 && (!imageUrl.startsWith("https://") || imageUrl.length > 400)) {
    return "آدرس تصویر بنر باید خالی یا لینک معتبر https:// باشد.";
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(input.accentHex.trim())) {
    return "کد رنگ بنر باید ۶ رقمی هگز معتبر باشد (مثال: #059669).";
  }
  if (!Number.isInteger(input.priority) || input.priority < 0 || input.priority > 1000) {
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

export async function savePromoBanner(
  db: Firestore,
  input: PromoBannerInput,
  adminEmail: string
): Promise<string> {
  const err = validatePromoBanner(input);
  if (err) throw new Error(err);

  const id = input.id?.trim() || makeSafeDocId("banner");
  const ref = doc(db, "promo_banners", id);
  const sharedFields = {
    title: input.title.trim(),
    subtitle: input.subtitle.trim(),
    badgeText: input.badgeText.trim(),
    ctaText: input.ctaText.trim(),
    actionType: input.actionType,
    actionValue: input.actionType === "NONE" ? "" : input.actionValue.trim(),
    imageUrl: input.imageUrl.trim(),
    placement: input.placement,
    styleVariant: input.styleVariant,
    accentHex: input.accentHex.trim().toUpperCase(),
    priority: Math.trunc(input.priority),
    targetLang: input.targetLang,
    dismissible: Boolean(input.dismissible),
    active: Boolean(input.active),
    startsAtMillis: Math.max(0, Math.trunc(input.startsAtMillis || 0)),
    endsAtMillis: Math.max(0, Math.trunc(input.endsAtMillis || 0)),
    updatedAt: serverTimestamp(),
  };

  if (input.id) {
    await updateDoc(ref, sharedFields);
  } else {
    await setDoc(ref, {
      ...sharedFields,
      impressionCount: 0,
      clickCount: 0,
      createdBy: adminEmail,
      createdAt: serverTimestamp(),
    });
  }
  return id;
}

export async function togglePromoBannerActive(
  db: Firestore,
  bannerId: string,
  nextActive: boolean
): Promise<void> {
  await updateDoc(doc(db, "promo_banners", bannerId), {
    active: nextActive,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePromoBanner(
  db: Firestore,
  bannerId: string
): Promise<void> {
  await deleteDoc(doc(db, "promo_banners", bannerId));
}
