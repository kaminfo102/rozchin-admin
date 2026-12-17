"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  DEFAULT_REMOTE_CONFIG,
  RemoteAppConfig,
  validateRemoteConfig,
} from "@/lib/remoteConfig";
import {
  AdminAllowlistEntry,
  AdminAuditLogItem,
  AdminRole,
  AdminVaultData,
  BroadcastNotificationItem,
  DEFAULT_ADMIN_VAULT,
  ManagedUserRecord,
  PromoBannerItem,
} from "@/lib/adminModules";
import OverviewTab, { DashboardTabId } from "./tabs/OverviewTab";
import UsersTab from "./tabs/UsersTab";
import NotificationsTab from "./tabs/NotificationsTab";
import BannersTab from "./tabs/BannersTab";
import SettingsTab from "./tabs/SettingsTab";
import SecurityTab from "./tabs/SecurityTab";

interface AdminPrincipalInfo {
  email: string;
  role: AdminRole;
  label: string;
  phoneNumber: string;
}

interface BootstrapState {
  postgresConfigured: boolean;
  needsSetup: boolean;
  envAdminConfigured: boolean;
  adminEmailHint: string | null;
}

const TABS: Array<{ id: DashboardTabId; label: string; icon: React.ReactNode }> = [
  { id: "overview", label: "نمای کلی", icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: "users", label: "کاربران و رفتار", icon: <Users className="h-4 w-4" /> },
  { id: "notifications", label: "ارسال اعلان", icon: <Bell className="h-4 w-4" /> },
  { id: "banners", label: "بنرهای تبلیغاتی", icon: <ImageIcon className="h-4 w-4" /> },
  { id: "settings", label: "پیامک و تنظیمات", icon: <Settings className="h-4 w-4" /> },
  { id: "security", label: "امنیت و دسترسی‌ها", icon: <ShieldCheck className="h-4 w-4" /> },
];

export default function AdminDashboard() {
  const [bootState, setBootState] = useState<BootstrapState | null>(null);
  const [bootReady, setBootReady] = useState(false);

  // Admin JWT & Principal stay strictly in React memory (never persisted in localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<AdminPrincipalInfo | null>(null);

  const [authBusy, setAuthBusy] = useState(false);
  const [loginMode, setLoginMode] = useState<"password" | "otp">("password");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // OTP state for Admin Login / Unlock
  const [otpMobile, setOtpMobile] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpChallenge, setOtpChallenge] = useState<{
    verificationId: string;
    challengeToken: string;
    maskedPhone: string;
  } | null>(null);

  // First-Run Setup Form
  const [setupEmail, setSetupEmail] = useState("");
  const [setupLabel, setSetupLabel] = useState("مدیر ارشد روزچین");
  const [setupPhone, setSetupPhone] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupPasswordConfirm, setSetupPasswordConfirm] = useState("");

  const [activeTab, setActiveTab] = useState<DashboardTabId>("overview");
  const [sessionLocked, setSessionLocked] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");

  const [config, setConfig] = useState<RemoteAppConfig>(DEFAULT_REMOTE_CONFIG);
  const [remoteExists, setRemoteExists] = useState<boolean | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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

  const dirtyRef = useRef(dirty);
  const vaultDirtyRef = useRef(vaultDirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    vaultDirtyRef.current = vaultDirty;
  }, [vaultDirty]);

  // Initial bootstrap status check
  const loadBootstrapStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/auth/status", { cache: "no-store" });
      const data = (await res.json()) as BootstrapState & { ok?: boolean };
      setBootState({
        postgresConfigured: Boolean(data.postgresConfigured),
        needsSetup: Boolean(data.needsSetup),
        envAdminConfigured: Boolean(data.envAdminConfigured),
        adminEmailHint: data.adminEmailHint ?? null,
      });
      if (data.adminEmailHint) {
        setLoginEmail((prev) => prev || data.adminEmailHint || "");
      }
    } catch {
      setBootState({
        postgresConfigured: false,
        needsSetup: false,
        envAdminConfigured: false,
        adminEmailHint: null,
      });
    } finally {
      setBootReady(true);
    }
  }, []);

  useEffect(() => {
    loadBootstrapStatus();
  }, [loadBootstrapStatus]);

  const fetchDashboard = useCallback(async () => {
    if (!adminToken) return;
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/dashboard", {
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setAdminToken(null);
        setPrincipal(null);
        setSessionLocked(false);
        notify("error", "اعتبار نشست مدیریت به پایان رسید؛ لطفاً دوباره وارد شوید.");
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        admin?: AdminPrincipalInfo;
        config?: RemoteAppConfig;
        configExists?: boolean;
        vault?: AdminVaultData;
        vaultExists?: boolean;
        users?: ManagedUserRecord[];
        broadcasts?: BroadcastNotificationItem[];
        banners?: PromoBannerItem[];
        auditLogs?: AdminAuditLogItem[];
        allowlist?: AdminAllowlistEntry[];
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "خطا در دریافت اطلاعات پنل.");
      }
      if (data.admin) setPrincipal(data.admin);
      setRemoteExists(Boolean(data.configExists));
      if (data.config && !dirtyRef.current) {
        setConfig(data.config);
      }
      setVaultExists(Boolean(data.vaultExists));
      if (data.vault && !vaultDirtyRef.current) {
        setVault(data.vault);
      }
      setUsers(data.users ?? []);
      setBroadcasts(data.broadcasts ?? []);
      setBanners(data.banners ?? []);
      setAuditLogs(data.auditLogs ?? []);
      setAllowlist(data.allowlist ?? []);
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "خطا در بارگذاری اطلاعات پنل."
      );
    } finally {
      setRefreshing(false);
    }
  }, [adminToken, notify]);

  // Initial fetch & 30s background poll while authorized
  useEffect(() => {
    if (!adminToken) return;
    fetchDashboard();
    const id = setInterval(() => {
      if (!sessionLocked) {
        fetchDashboard();
      }
    }, 30_000);
    return () => clearInterval(id);
  }, [adminToken, sessionLocked, fetchDashboard]);

  // Idle Auto-Lock Timer
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!adminToken || !principal || sessionLocked) return;
    const timeoutMs =
      Math.max(5, Math.min(120, vault.sessionTimeoutMinutes || 30)) * 60_000;

    const resetIdleTimer = () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        setSessionLocked(true);
      }, timeoutMs);
    };

    const events = ["mousemove", "keydown", "mousedown", "touchstart"];
    events.forEach((ev) =>
      window.addEventListener(ev, resetIdleTimer, { passive: true })
    );
    resetIdleTimer();

    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [adminToken, principal, sessionLocked, vault.sessionTimeoutMinutes]);

  async function handleFirstRunSetup(e: React.FormEvent) {
    e.preventDefault();
    if (setupPassword !== setupPasswordConfirm) {
      notify("error", "رمز عبور و تکرار آن مطابقت ندارند.");
      return;
    }
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: setupEmail.trim(),
          label: setupLabel.trim(),
          phoneNumber: setupPhone.trim(),
          password: setupPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        accessToken?: string;
        admin?: AdminPrincipalInfo;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.accessToken || !data.admin) {
        throw new Error(data.message || "ثبت حساب مدیر ارشد ناموفق بود.");
      }
      setAdminToken(data.accessToken);
      setPrincipal(data.admin);
      setSetupPassword("");
      setSetupPasswordConfirm("");
      await loadBootstrapStatus();
      notify("success", "حساب مدیر ارشد با موفقیت ساخته شد و وارد پنل شدید.");
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "خطا در راه‌اندازی اولیه پنل."
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "password",
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        accessToken?: string;
        admin?: AdminPrincipalInfo;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.accessToken || !data.admin) {
        throw new Error(data.message || "ایمیل یا رمز عبور مدیریت نادرست است.");
      }
      setAdminToken(data.accessToken);
      setPrincipal(data.admin);
      setLoginPassword("");
      setSessionLocked(false);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "ورود به پنل ناموفق بود.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSendAdminOtp() {
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: otpMobile.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        verificationId?: string;
        challengeToken?: string;
        maskedPhone?: string;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.verificationId || !data.challengeToken) {
        throw new Error(data.message || "ارسال پیامک تایید انجام نشد.");
      }
      setOtpChallenge({
        verificationId: data.verificationId,
        challengeToken: data.challengeToken,
        maskedPhone: data.maskedPhone || otpMobile.trim(),
      });
      notify("success", `کد یکبار مصرف به ${data.maskedPhone || otpMobile} ارسال شد.`);
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "ارسال کد پیامکی ناموفق بود."
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleVerifyAdminOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!otpChallenge) return;
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "otp",
          mobile: otpMobile.trim(),
          code: otpCode.trim(),
          verificationId: otpChallenge.verificationId,
          challengeToken: otpChallenge.challengeToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        accessToken?: string;
        admin?: AdminPrincipalInfo;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.accessToken || !data.admin) {
        throw new Error(data.message || "کد واردشده نامعتبر است.");
      }
      setAdminToken(data.accessToken);
      setPrincipal(data.admin);
      setOtpCode("");
      setOtpChallenge(null);
      setSessionLocked(false);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "ورود پیامکی ناموفق بود.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleUnlockWithPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!principal) return;
    setAuthBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "password",
          email: principal.email,
          password: unlockPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        accessToken?: string;
        admin?: AdminPrincipalInfo;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.accessToken) {
        throw new Error(data.message || "رمز عبور برای بازگشایی قفل نادرست است.");
      }
      setAdminToken(data.accessToken);
      setUnlockPassword("");
      setSessionLocked(false);
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "بازگشایی قفل نشست ناموفق بود."
      );
    } finally {
      setAuthBusy(false);
    }
  }

  function handleLogout() {
    setAdminToken(null);
    setPrincipal(null);
    setDirty(false);
    setVaultDirty(false);
    setStatusMsg(null);
    setSessionLocked(false);
    setOtpChallenge(null);
    setOtpCode("");
    setUnlockPassword("");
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
    if (!adminToken) return;
    const validationErr = validateRemoteConfig(config);
    if (validationErr) {
      notify("error", validationErr);
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ type: "config", config }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ذخیره تنظیمات با خطا مواجه شد.");
      }
      setDirty(false);
      await fetchDashboard();
      notify(
        "success",
        "تنظیمات با موفقیت ذخیره شد و در اپلیکیشن روزچین اعمال می‌شود."
      );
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

  if (!bootReady || !bootState) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <div className="flex items-center gap-3 rounded-2xl bg-white px-6 py-4 shadow-sm dark:bg-slate-900">
          <RefreshCw className="h-5 w-5 animate-spin text-emerald-600" />
          <span className="text-sm font-medium">در حال بررسی اتصال دیتابیس و وضعیت پنل...</span>
        </div>
      </main>
    );
  }

  if (!bootState.postgresConfigured) {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-amber-300/70 bg-white p-8 shadow-sm dark:border-amber-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-7 w-7 shrink-0" />
            <h1 className="text-xl font-bold">تنظیم اتصال دیتابیس PostgreSQL لازم است</h1>
          </div>
          <p className="mt-4 text-sm leading-7 text-slate-600 dark:text-slate-300">
            برای راه‌اندازی مستقل پنل مدیریت و اپلیکیشن (بدون نیاز به VPN)، متغیر محیطی{" "}
            <code className="font-mono font-bold">DATABASE_URL</code> و{" "}
            <code className="font-mono font-bold">AUTH_JWT_SECRET</code> را در تنظیمات سرور (Vercel Environment Variables یا{" "}
            <code className="font-mono">admin-web/.env.local</code>) وارد کنید و سپس صفحه را بازآوری نمایید.
          </p>
          <button
            type="button"
            onClick={loadBootstrapStatus}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
          >
            <RefreshCw className="h-4 w-4" />
            بررسی مجدد اتصال
          </button>
        </div>
      </main>
    );
  }

  if (bootState.needsSetup && (!adminToken || !principal)) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <form
          onSubmit={handleFirstRunSetup}
          className="w-full rounded-3xl border border-emerald-200 bg-white p-8 shadow-sm dark:border-emerald-900 dark:bg-slate-900"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <UserPlus className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-center text-xl font-extrabold">
            راه‌اندازی اولیه مدیر ارشد روزچین
          </h1>
          <p className="mt-2 text-center text-xs leading-6 text-slate-500">
            هنوز هیچ حساب مدیری ثبت نشده است. حساب مدیر ارشد اختصاصی خود را بسازید (بدون نیاز به جیمیل یا VPN).
          </p>

          <div className="mt-5 space-y-3">
            <input
              type="email"
              required
              dir="ltr"
              placeholder="admin@roozchin.ir"
              value={setupEmail}
              onChange={(e) => setSetupEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="text"
              required
              maxLength={80}
              placeholder="نام مدیر ارشد"
              value={setupLabel}
              onChange={(e) => setSetupLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="tel"
              dir="ltr"
              placeholder="موبایل برای ورود با پیامک (اختیاری: 0912...)"
              value={setupPhone}
              onChange={(e) => setSetupPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="password"
              required
              minLength={8}
              dir="ltr"
              placeholder="رمز عبور قوی (حداقل ۸ کاراکتر)"
              value={setupPassword}
              onChange={(e) => setSetupPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="password"
              required
              minLength={8}
              dir="ltr"
              placeholder="تکرار رمز عبور"
              value={setupPasswordConfirm}
              onChange={(e) => setSetupPasswordConfirm(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          {statusMsg && (
            <p className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
              {statusMsg.text}
            </p>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {authBusy ? "در حال ثبت..." : "ایجاد حساب مدیر ارشد و ورود"}
          </button>
        </form>
      </main>
    );
  }

  if (!adminToken || !principal) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <div className="w-full rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-center text-2xl font-extrabold">
            مرکز فرماندهی و مدیریت روزچین
          </h1>
          <p className="mt-2 text-center text-xs leading-6 text-slate-500 dark:text-slate-400">
            ورود مستقل و مستقیم بدون نیاز به VPN یا سرویس‌های خارجی
          </p>

          {/* Login Method Selector */}
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setLoginMode("password");
                setStatusMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                loginMode === "password"
                  ? "bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-300"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              ایمیل و رمز عبور
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode("otp");
                setStatusMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                loginMode === "otp"
                  ? "bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-300"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <Phone className="h-3.5 w-3.5" />
              کد پیامکی مدیر
            </button>
          </div>

          {loginMode === "password" ? (
            <form onSubmit={handlePasswordLogin} className="mt-5 space-y-3">
              <input
                type="email"
                required
                dir="ltr"
                placeholder="ایمیل مدیریت..."
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="password"
                required
                dir="ltr"
                placeholder="رمز عبور مدیریت..."
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={authBusy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                <span>{authBusy ? "در حال بررسی..." : "ورود به پنل مدیریت"}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyAdminOtp} className="mt-5 space-y-3">
              <div className="flex gap-2">
                <input
                  type="tel"
                  required
                  dir="ltr"
                  placeholder="09123456789"
                  value={otpMobile}
                  onChange={(e) => setOtpMobile(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={handleSendAdminOtp}
                  disabled={authBusy || !otpMobile.trim()}
                  className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-600"
                >
                  ارسال کد
                </button>
              </div>
              {otpChallenge && (
                <>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    placeholder="کد تایید پیامک‌شده"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center font-mono text-base tracking-widest outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={authBusy || !otpCode.trim()}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>{authBusy ? "در حال تایید..." : "تایید کد و ورود"}</span>
                  </button>
                </>
              )}
            </form>
          )}

          {statusMsg && (
            <p
              className={`mt-4 rounded-xl p-3 text-xs ${
                statusMsg.type === "success"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300"
              }`}
            >
              {statusMsg.text}
            </p>
          )}

          <p className="mt-5 text-center text-[11px] text-slate-400">
            محافظت‌شده با دیتابیس اختصاصی PostgreSQL و نشست امن JWT
          </p>
        </div>
      </main>
    );
  }

  if (sessionLocked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center p-6">
        <form
          onSubmit={handleUnlockWithPassword}
          className="w-full rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-lg dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold">نشست مدیریت قفل شد</h1>
          <p className="mt-2 text-xs leading-6 text-slate-500">
            برای بازگشایی مجدد پنل، رمز عبور مدیر ({principal.email}) را وارد کنید.
          </p>
          <input
            type="password"
            required
            dir="ltr"
            placeholder="رمز عبور مدیریت..."
            value={unlockPassword}
            onChange={(e) => setUnlockPassword(e.target.value)}
            className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
          />
          {statusMsg && statusMsg.type === "error" && (
            <p className="mt-3 rounded-xl bg-red-50 p-2.5 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
              {statusMsg.text}
            </p>
          )}
          <button
            type="submit"
            disabled={authBusy}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {authBusy ? "در حال بررسی..." : "تایید رمز و بازگشایی"}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 w-full rounded-xl py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            خروج کامل از پنل
          </button>
        </form>
      </main>
    );
  }

  const isSuperAdmin = principal.role === "SUPER_ADMIN";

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
                  {principal.role}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                دیتابیس مستقل PostgreSQL (بدون VPN) •{" "}
                {remoteExists === false
                  ? "تنظیمات اولیه آماده ثبت"
                  : config.updatedAt
                    ? `آخرین بروزرسانی: ${config.updatedAt}`
                    : "متصل به سرور داخلی"}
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
            onClick={fetchDashboard}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            title="بروزرسانی دستی"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            بروزرسانی
          </button>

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
                تنظیمات اولیه هنوز در دیتابیس ذخیره نشده است
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                برای انتشار تنظیمات پیامک، بنرها و قوانین نسخه به اپلیکیشن اندروید، یک‌بار روی دکمه «ذخیره و انتشار تنظیمات» کلیک کنید.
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

      {activeTab === "overview" && (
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

      {activeTab === "users" && (
        <UsersTab
          adminToken={adminToken}
          users={users}
          onRefreshData={fetchDashboard}
          onNotify={notify}
        />
      )}

      {activeTab === "notifications" && (
        <NotificationsTab
          adminToken={adminToken}
          users={users}
          broadcasts={broadcasts}
          onRefreshData={fetchDashboard}
          onNotify={notify}
        />
      )}

      {activeTab === "banners" && (
        <BannersTab
          adminToken={adminToken}
          banners={banners}
          onRefreshData={fetchDashboard}
          onNotify={notify}
        />
      )}

      {activeTab === "settings" && (
        <SettingsTab
          adminToken={adminToken}
          adminEmail={principal.email}
          config={config}
          vault={vault}
          vaultExists={vaultExists}
          vaultDirty={vaultDirty}
          onUpdateConfig={updateConfigField}
          onUpdateVault={updateVaultField}
          onVaultSaved={() => setVaultDirty(false)}
          onRefreshData={fetchDashboard}
          onNotify={notify}
        />
      )}

      {activeTab === "security" && (
        <SecurityTab
          adminToken={adminToken}
          principal={principal}
          isSuperAdmin={isSuperAdmin}
          vault={vault}
          allowlist={allowlist}
          auditLogs={auditLogs}
          onLockNow={() => setSessionLocked(true)}
          onUpdateTimeoutMinutes={(m) => {
            updateVaultField("sessionTimeoutMinutes", m);
            setActiveTab("settings");
            notify(
              "success",
              "زمان قفل خودکار تغییر کرد؛ لطفاً روی ذخیره Vault در تب تنظیمات کلیک کنید."
            );
          }}
          onRefreshData={fetchDashboard}
          onNotify={notify}
        />
      )}
    </div>
  );
}
