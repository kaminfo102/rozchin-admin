"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { User, onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Image as ImageIcon,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  ADMIN_EMAIL,
  FIRESTORE_DATABASE_ID,
  PROJECT_ID,
  auth,
  db,
  googleProvider,
  isFirebaseConfigured,
} from "@/lib/firebase";
import {
  DEFAULT_REMOTE_CONFIG,
  RemoteAppConfig,
  saveRemoteConfig,
  subscribeRemoteConfig,
  validateRemoteConfig,
} from "@/lib/remoteConfig";
import {
  AdminAllowlistEntry,
  AdminAuditLogItem,
  AdminVaultData,
  BroadcastNotificationItem,
  DEFAULT_ADMIN_VAULT,
  ManagedUserRecord,
  PromoBannerItem,
  logAdminAction,
  subscribeAdminAllowlist,
  subscribeAdminAuditLogs,
  subscribeAdminVault,
  subscribeBroadcastNotifications,
  subscribeManagedUsers,
  subscribeMyAdminAllowlist,
  subscribePromoBanners,
} from "@/lib/adminModules";
import OverviewTab, { DashboardTabId } from "./tabs/OverviewTab";
import UsersTab from "./tabs/UsersTab";
import NotificationsTab from "./tabs/NotificationsTab";
import BannersTab from "./tabs/BannersTab";
import SettingsTab from "./tabs/SettingsTab";
import SecurityTab from "./tabs/SecurityTab";

const TABS: Array<{ id: DashboardTabId; label: string; icon: React.ReactNode }> = [
  { id: "overview", label: "نمای کلی", icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: "users", label: "کاربران و رفتار", icon: <Users className="h-4 w-4" /> },
  { id: "notifications", label: "ارسال اعلان", icon: <Bell className="h-4 w-4" /> },
  { id: "banners", label: "بنرهای تبلیغاتی", icon: <ImageIcon className="h-4 w-4" /> },
  { id: "settings", label: "پیامک و تنظیمات", icon: <Settings className="h-4 w-4" /> },
  { id: "security", label: "امنیت و دسترسی‌ها", icon: <ShieldCheck className="h-4 w-4" /> },
];

export default function AdminDashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [allowlistChecked, setAllowlistChecked] = useState(false);
  const [myAllowlistEntry, setMyAllowlistEntry] = useState<AdminAllowlistEntry | null>(null);

  const [activeTab, setActiveTab] = useState<DashboardTabId>("overview");
  const [sessionLocked, setSessionLocked] = useState(false);

  const [config, setConfig] = useState<RemoteAppConfig>(DEFAULT_REMOTE_CONFIG);
  const [remoteExists, setRemoteExists] = useState<boolean | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [vault, setVault] = useState<AdminVaultData>(DEFAULT_ADMIN_VAULT);
  const [vaultExists, setVaultExists] = useState<boolean | null>(null);
  const [vaultDirty, setVaultDirty] = useState(false);

  const [users, setUsers] = useState<ManagedUserRecord[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastNotificationItem[]>([]);
  const [banners, setBanners] = useState<PromoBannerItem[]>([]);
  const [allowlist, setAllowlist] = useState<AdminAllowlistEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);

  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const notify = useCallback((type: "success" | "error", text: string) => {
    setStatusMsg({ type, text });
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    return onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setAllowlistChecked(false);
      setMyAllowlistEntry(null);
      setSessionLocked(false);
    });
  }, []);

  const isSuperAdmin =
    Boolean(user?.emailVerified) &&
    user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  // Check co-admin allowlist when user is verified but not super-admin
  useEffect(() => {
    if (!db || !user?.email || !user.emailVerified) {
      setAllowlistChecked(true);
      return;
    }
    if (isSuperAdmin) {
      setAllowlistChecked(true);
      return;
    }
    return subscribeMyAdminAllowlist(
      db,
      user.email,
      (entry) => {
        setMyAllowlistEntry(entry);
        setAllowlistChecked(true);
      },
      () => {
        setMyAllowlistEntry(null);
        setAllowlistChecked(true);
      }
    );
  }, [user, isSuperAdmin]);

  const isAuthorizedAdmin =
    Boolean(user?.emailVerified) &&
    (isSuperAdmin || Boolean(myAllowlistEntry?.active));

  const dirtyRef = useRef(dirty);
  const vaultDirtyRef = useRef(vaultDirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    vaultDirtyRef.current = vaultDirty;
  }, [vaultDirty]);

  // Subscribe to all live admin data streams once authorized
  useEffect(() => {
    if (!db || !isAuthorizedAdmin) return;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      subscribeRemoteConfig(
        db,
        (latest, exists) => {
          setRemoteExists(exists);
          if (!dirtyRef.current) {
            setConfig(latest);
          }
        },
        (err) => notify("error", `خطا در تنظیمات زنده: ${err.message}`)
      )
    );

    unsubs.push(
      subscribeAdminVault(
        db,
        (latestVault, exists) => {
          setVaultExists(exists);
          if (!vaultDirtyRef.current) {
            setVault(latestVault);
          }
        },
        (err) => notify("error", `خطا در خواندن Vault: ${err.message}`)
      )
    );

    unsubs.push(
      subscribeManagedUsers(
        db,
        (list) => setUsers(list),
        (err) => notify("error", `خطا در دریافت کاربران: ${err.message}`)
      )
    );

    unsubs.push(
      subscribeBroadcastNotifications(
        db,
        (list) => setBroadcasts(list),
        (err) => notify("error", `خطا در دریافت اعلان‌های عمومی: ${err.message}`)
      )
    );

    unsubs.push(
      subscribePromoBanners(
        db,
        (list) => setBanners(list),
        (err) => notify("error", `خطا در دریافت بنرها: ${err.message}`)
      )
    );

    unsubs.push(
      subscribeAdminAuditLogs(
        db,
        (list) => setAuditLogs(list),
        (err) => notify("error", `خطا در دریافت گزارش‌های امنیتی: ${err.message}`)
      )
    );

    if (isSuperAdmin) {
      unsubs.push(
        subscribeAdminAllowlist(
          db,
          (list) => setAllowlist(list),
          (err) => notify("error", `خطا در لیست مدیران: ${err.message}`)
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isAuthorizedAdmin, isSuperAdmin, notify]);

  // Idle Auto-Lock Timer
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!isAuthorizedAdmin || sessionLocked) return;
    const timeoutMs = Math.max(5, Math.min(120, vault.sessionTimeoutMinutes || 30)) * 60_000;

    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setSessionLocked(true);
      }, timeoutMs);
    };

    const events = ["mousemove", "keydown", "mousedown", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [isAuthorizedAdmin, sessionLocked, vault.sessionTimeoutMinutes]);

  async function handleGoogleLogin() {
    if (!auth) return;
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      let message =
        err instanceof Error
          ? `ورود با گوگل ناموفق بود: ${err.message}`
          : "ورود با گوگل ناموفق بود.";
      if (code === "auth/unauthorized-domain") {
        message =
          "این دامنه در Firebase Console مجاز نشده است. در Authentication -> Settings -> Authorized domains دامنه localhost یا دامنه سایت را اضافه کنید.";
      } else if (code === "auth/popup-blocked") {
        message =
          "مرورگر پنجره ورود گوگل را مسدود کرد (Popup Blocked). اجازه باز شدن پنجره پاپ‌آپ را بدهید.";
      } else if (code === "auth/popup-closed-by-user") {
        message = "پنجره ورود گوگل بسته شد. دوباره تلاش کنید.";
      }
      notify("error", message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleReverifyUnlock() {
    if (!auth) return;
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setSessionLocked(false);
    } catch {
      notify("error", "احراز هویت مجدد برای باز کردن قفل نشست ناموفق بود.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (!auth) return;
    setAuthBusy(true);
    try {
      await signOut(auth);
      setDirty(false);
      setVaultDirty(false);
      setStatusMsg(null);
      setSessionLocked(false);
    } finally {
      setAuthBusy(false);
    }
  }

  function updateConfigField<K extends keyof RemoteAppConfig>(
    key: K,
    value: RemoteAppConfig[K]
  ) {
    setDirty(true);
    setStatusMsg(null);
    setConfig((prev) => ({ ...prev, [key]: value }));
  }

  function updateVaultField<K extends keyof AdminVaultData>(
    key: K,
    value: AdminVaultData[K]
  ) {
    setVaultDirty(true);
    setStatusMsg(null);
    setVault((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSaveRemoteConfig() {
    if (!db || !user?.email) return;
    const validationErr = validateRemoteConfig(config);
    if (validationErr) {
      notify("error", validationErr);
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      await saveRemoteConfig(db, config, user.email);
      await logAdminAction(
        db,
        user.email,
        "UPDATE_REMOTE_CONFIG",
        "app_config/settings",
        `تنظیمات عمومی اپ بروزرسانی شد (OTP=${config.phoneOtpEnabled}, MinVer=${config.minVersionCode}, Maint=${config.maintenanceMode}).`,
        config.maintenanceMode || config.forceUpdateEnabled ? "WARNING" : "INFO"
      );
      setDirty(false);
      notify("success", "تنظیمات با موفقیت ذخیره شد و هم‌اکنون در اپلیکیشن روزچین اعمال می‌شود.");
    } catch (err) {
      notify(
        "error",
        err instanceof Error
          ? `خطا در ذخیره تنظیمات: ${err.message}`
          : "ذخیره تنظیمات با خطا مواجه شد."
      );
    } finally {
      setSaving(false);
    }
  }

  function handleResetDefaults() {
    setDirty(true);
    setConfig((prev) => ({
      ...DEFAULT_REMOTE_CONFIG,
      updatedBy: prev.updatedBy,
      updatedAt: prev.updatedAt,
    }));
    setStatusMsg(null);
  }

  if (!isFirebaseConfigured) {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-amber-300/70 bg-white p-8 shadow-sm dark:border-amber-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-7 w-7 shrink-0" />
            <h1 className="text-xl font-bold">تنظیم اتصال Firebase Web App لازم است</h1>
          </div>
          <p className="mt-4 text-sm leading-7 text-slate-600 dark:text-slate-300">
            مقادیر اتصال پروژه <code className="font-mono">{PROJECT_ID}</code> را در{" "}
            <code className="font-mono">admin-web/.env.local</code> بررسی کنید.
          </p>
        </div>
      </main>
    );
  }

  if (!authReady || (user && !allowlistChecked)) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="flex items-center gap-3 rounded-2xl bg-white px-6 py-4 shadow-sm dark:bg-slate-900">
          <RefreshCw className="h-5 w-5 animate-spin text-emerald-600" />
          <span className="text-sm font-medium">در حال بررسی مجوزهای امنیتی مدیریت...</span>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold">مرکز فرماندهی و مدیریت روزچین</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
            مدیریت sms.ir، کاربران و رفتار، ارسال اعلان‌های عمومی و اختصاصی، و کنترل کامل بنرهای تبلیغاتی
          </p>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={authBusy}
            className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" />
            <span>{authBusy ? "در حال اتصال..." : "ورود امن با حساب جیمیل مدیر"}</span>
          </button>

          {statusMsg && (
            <p className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
              {statusMsg.text}
            </p>
          )}

          <p className="mt-5 text-xs text-slate-400">
            محافظت‌شده با Firebase Auth + قوانین Zero-Trust
          </p>
        </div>
      </main>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-red-200 bg-white p-8 text-center shadow-sm dark:border-red-900 dark:bg-slate-900">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold">دسترسی غیرمجاز</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            حساب فعلی شما (<span className="font-mono text-xs">{user.email}</span>) در لیست مدیران تاییدشده نیست.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            disabled={authBusy}
            className="mt-6 inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            خروج و انتخاب حساب دیگر
          </button>
        </div>
      </main>
    );
  }

  if (sessionLocked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold">نشست مدیریت قفل شد</h1>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            برای حفاظت از کلیدهای sms.ir و اطلاعات کاربران، لطفاً هویت خود را مجدداً تایید کنید.
          </p>
          <button
            type="button"
            onClick={handleReverifyUnlock}
            disabled={authBusy}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {authBusy ? "در حال بررسی..." : "تایید مجدد با جیمیل و بازگشایی"}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 w-full rounded-xl py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            خروج کامل از پنل
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-5 flex flex-col justify-between gap-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  پنل مدیریت پیشرفته روزچین
                </h1>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {isSuperAdmin ? "Super Admin" : myAllowlistEntry?.role ?? "Admin"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                دیتابیس: <span className="font-mono">{FIRESTORE_DATABASE_ID.slice(0, 24)}...</span> •{" "}
                {remoteExists === false
                  ? "تنظیمات اولیه آماده ثبت"
                  : config.updatedAt
                    ? `آخرین بروزرسانی: ${config.updatedAt}`
                    : "همگام‌سازی زنده فعال"}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(activeTab === "settings" || dirty || remoteExists === false) && (
            <>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                پیش‌فرض‌ها
              </button>

              <button
                type="button"
                onClick={handleSaveRemoteConfig}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving
                  ? "در حال ذخیره..."
                  : dirty || remoteExists === false
                    ? "ذخیره و انتشار تنظیمات *"
                    : "ذخیره تنظیمات"}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setSessionLocked(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            title="قفل موقت صفحه"
          >
            <Lock className="h-3.5 w-3.5" />
            قفل صفحه
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
          >
            <LogOut className="h-3.5 w-3.5" />
            خروج
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="mb-6 flex gap-2 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                active
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {remoteExists === false && (
        <div className="mb-6 flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">
                تنظیمات اولیه هنوز در Firestore منتشر نشده است
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                برای همگام‌سازی لحظه‌ای تنظیمات، پیامک، بنرها و قوانین نسخه با اپلیکیشن اندروید، یک‌بار روی دکمه «ذخیره و انتشار تنظیمات» کلیک کنید.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveRemoteConfig}
            disabled={saving}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? "در حال انتشار..." : "انتشار اولیه به اپلیکیشن"}
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          className={`mb-6 flex items-center justify-between gap-2.5 rounded-2xl border p-4 text-sm font-medium ${
            statusMsg.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
              : "border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {statusMsg.type === "success" ? (
              <CheckCircle2 className="h-5 w-5 shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs opacity-70 hover:opacity-100"
          >
            بستن
          </button>
        </div>
      )}

      {db && activeTab === "overview" && (
        <OverviewTab
          config={config}
          users={users}
          broadcasts={broadcasts}
          banners={banners}
          auditLogs={auditLogs}
          onNavigateTab={setActiveTab}
          onImportConfigJson={(partial) => {
            setDirty(true);
            setConfig((prev) => ({
              ...prev,
              ...partial,
              updatedBy: prev.updatedBy,
              updatedAt: prev.updatedAt,
            }));
          }}
          onNotify={notify}
        />
      )}

      {db && activeTab === "users" && user.email && (
        <UsersTab db={db} adminEmail={user.email} users={users} onNotify={notify} />
      )}

      {db && activeTab === "notifications" && user.email && (
        <NotificationsTab
          db={db}
          adminEmail={user.email}
          users={users}
          broadcasts={broadcasts}
          onNotify={notify}
        />
      )}

      {db && activeTab === "banners" && user.email && (
        <BannersTab
          db={db}
          adminEmail={user.email}
          banners={banners}
          onNotify={notify}
        />
      )}

      {db && activeTab === "settings" && (
        <SettingsTab
          db={db}
          user={user}
          config={config}
          vault={vault}
          vaultExists={vaultExists}
          vaultDirty={vaultDirty}
          onUpdateConfig={updateConfigField}
          onUpdateVault={updateVaultField}
          onVaultSaved={() => setVaultDirty(false)}
          onNotify={notify}
        />
      )}

      {db && activeTab === "security" && user.email && (
        <SecurityTab
          db={db}
          currentEmail={user.email}
          isSuperAdmin={isSuperAdmin}
          vault={vault}
          allowlist={allowlist}
          auditLogs={auditLogs}
          onLockNow={() => setSessionLocked(true)}
          onUpdateTimeoutMinutes={(m) => {
            updateVaultField("sessionTimeoutMinutes", m);
            setActiveTab("settings");
            notify("success", "زمان قفل خودکار تغییر کرد؛ لطفاً روی ذخیره Vault در تب تنظیمات کلیک کنید.");
          }}
          onNotify={notify}
        />
      )}
    </div>
  );
}
