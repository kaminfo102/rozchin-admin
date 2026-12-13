"use client";

import React, { useEffect, useMemo, useState } from "react";
import { getAuth } from "firebase/auth";
import { Firestore } from "firebase/firestore";
import {
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import {
  AdminAllowlistEntry,
  AdminAuditLogItem,
  AdminRole,
  AdminVaultData,
  deleteAdminAllowlistEntry,
  logAdminAction,
  upsertAdminAllowlistEntry,
} from "@/lib/adminModules";
import { ADMIN_EMAIL } from "@/lib/firebase";

interface SecurityTabProps {
  db: Firestore;
  currentEmail: string;
  isSuperAdmin: boolean;
  vault: AdminVaultData;
  allowlist: AdminAllowlistEntry[];
  auditLogs: AdminAuditLogItem[];
  onLockNow: () => void;
  onUpdateTimeoutMinutes: (minutes: number) => void;
  onNotify: (type: "success" | "error", text: string) => void;
}

export default function SecurityTab({
  db,
  currentEmail,
  isSuperAdmin,
  vault,
  allowlist,
  auditLogs,
  onLockNow,
  onUpdateTimeoutMinutes,
  onNotify,
}: SecurityTabProps) {
  const [newEmail, setNewEmail] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newRole, setNewRole] = useState<AdminRole>("MODERATOR");
  const [addingAdmin, setAddingAdmin] = useState(false);

  const [logSearch, setLogSearch] = useState("");
  const [serverHealth, setServerHealth] = useState<{
    jwtSecretConfigured: boolean;
    serviceAccountEnvPresent: boolean;
    firestoreAdminTokenOk: boolean;
    smsKeyPresent: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = getAuth().currentUser;
        if (!user) return;
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/server-health", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          jwtSecretConfigured?: boolean;
          serviceAccountEnvPresent?: boolean;
          firestoreAdminTokenOk?: boolean;
          smsKeyPresent?: boolean;
        };
        if (active && data.ok) {
          setServerHealth({
            jwtSecretConfigured: Boolean(data.jwtSecretConfigured),
            serviceAccountEnvPresent: Boolean(data.serviceAccountEnvPresent),
            firestoreAdminTokenOk: Boolean(data.firestoreAdminTokenOk),
            smsKeyPresent: Boolean(data.smsKeyPresent),
          });
        }
      } catch {
        // Best-effort health indicator
      }
    })();
    return () => {
      active = false;
    };
  }, [currentEmail]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q)
    );
  }, [auditLogs, logSearch]);

  async function handleAddCoAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setAddingAdmin(true);
    try {
      await upsertAdminAllowlistEntry(
        db,
        {
          email: newEmail,
          label: newLabel,
          role: newRole,
          active: true,
        },
        currentEmail
      );
      await logAdminAction(
        db,
        currentEmail,
        "ADD_CO_ADMIN",
        newEmail.trim().toLowerCase(),
        `دسترسی ${newRole} برای ${newEmail.trim().toLowerCase()} ثبت شد.`,
        "SECURITY"
      );
      setNewEmail("");
      setNewLabel("");
      onNotify("success", "مدیر همکار با موفقیت به لیست مجاز اضافه شد.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "ثبت مدیر همکار ناموفق بود."
      );
    } finally {
      setAddingAdmin(false);
    }
  }

  async function handleToggleCoAdmin(entry: AdminAllowlistEntry) {
    if (!isSuperAdmin) return;
    try {
      await upsertAdminAllowlistEntry(
        db,
        {
          email: entry.email,
          label: entry.label,
          role: entry.role,
          active: !entry.active,
        },
        currentEmail
      );
      await logAdminAction(
        db,
        currentEmail,
        "TOGGLE_CO_ADMIN",
        entry.email,
        `وضعیت دسترسی ${entry.email} به ${!entry.active ? "فعال" : "غیرفعال"} تغییر کرد.`,
        "SECURITY"
      );
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "تغییر وضعیت ناموفق بود."
      );
    }
  }

  async function handleDeleteCoAdmin(entry: AdminAllowlistEntry) {
    if (!isSuperAdmin) return;
    try {
      await deleteAdminAllowlistEntry(db, entry.email);
      await logAdminAction(
        db,
        currentEmail,
        "REMOVE_CO_ADMIN",
        entry.email,
        `دسترسی مدیریت ${entry.email} لغو و حذف شد.`,
        "SECURITY"
      );
      onNotify("success", "مدیر همکار حذف شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "حذف ناموفق بود.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Session Hardening */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold">امنیت نشست و قفل خودکار پنل</h2>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              {isSuperAdmin ? "مدیر ارشد (Super Admin)" : "مدیر همکار"}
            </span>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl bg-slate-50 p-4 text-xs dark:bg-slate-950/50">
              <p className="text-slate-500">حساب جیمیل احراز هویت‌شده:</p>
              <p className="mt-1 font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                {currentEmail}
              </p>
              <p className="mt-2 text-slate-500">
                مدیر ارشد ریشه: <span className="font-mono" dir="ltr">{ADMIN_EMAIL}</span>
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <Clock className="h-4 w-4 text-emerald-600" />
                <div>
                  <p className="text-xs font-bold">زمان قفل خودکار در نبود فعالیت (دقیقه)</p>
                  <p className="text-[11px] text-slate-500">
                    پس از توقف فعالیت، پنل قفل می‌شود (در بخش تنظیمات ذخیره کنید)
                  </p>
                </div>
              </div>
              <select
                value={vault.sessionTimeoutMinutes}
                onChange={(e) => onUpdateTimeoutMinutes(Number(e.target.value) || 30)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value={5}>۵ دقیقه</option>
                <option value={15}>۱۵ دقیقه</option>
                <option value={30}>۳۰ دقیقه</option>
                <option value={60}>۶۰ دقیقه</option>
                <option value={120}>۱۲۰ دقیقه</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-xs font-bold text-white hover:bg-slate-800 dark:bg-emerald-600"
            >
              <Lock className="h-4 w-4" />
              قفل فوری صفحه مدیریت (Lock Session)
            </button>

            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 text-xs leading-6 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              <p className="font-bold">خلاصه تدابیر امنیتی Zero-Trust فعال:</p>
              <ul className="mt-1 list-disc space-y-1 pr-4">
                <li>جداسازی کامل ورود کاربران اپ از Firebase Auth با نشست JWT اختصاصی بک‌اند</li>
                <li>جداسازی کلیدهای حساس پیامک در `/admin_vault/sms_secrets` (غیرقابل‌دسترسی برای اپ کاربر)</li>
                <li>بررسی سمت سرور توکن گوگل، هش رمزهای عبور با scrypt و محدودیت نرخ ارسال OTP</li>
                <li>ثبت تغییرناپذیر تمام عملیات حساس مدیریتی در `/admin_audit_logs`</li>
              </ul>
            </div>

            {serverHealth && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-2 flex items-center gap-2 font-bold text-slate-800 dark:text-white">
                  <Server className="h-4 w-4 text-emerald-600" />
                  وضعیت متغیرهای امنیتی سرور (Vercel Env)
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <HealthBadge label="AUTH_JWT_SECRET" ok={serverHealth.jwtSecretConfigured} />
                  <HealthBadge label="FIREBASE_SERVICE_ACCOUNT" ok={serverHealth.serviceAccountEnvPresent && serverHealth.firestoreAdminTokenOk} />
                  <HealthBadge label="SMS_IR_API_KEY / Vault" ok={serverHealth.smsKeyPresent} />
                </div>
                {(!serverHealth.jwtSecretConfigured || !serverHealth.firestoreAdminTokenOk) && (
                  <p className="mt-2 text-[11px] leading-5 text-amber-700 dark:text-amber-300">
                    برای عملکرد پایدار ورود موبایل، ایمیل و جیمیل در بک‌اند، متغیرهای
                    <code className="mx-1 font-mono">AUTH_JWT_SECRET</code>
                    و
                    <code className="mx-1 font-mono">FIREBASE_SERVICE_ACCOUNT_JSON</code>
                    را در تنظیمات Environment Variables هاست (Vercel) ثبت کنید.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RBAC Allowlist Management (Super Admin Only) */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2.5">
            <UserPlus className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">مدیریت همکاران مجاز پنل (RBAC Allowlist)</h2>
          </div>

          {!isSuperAdmin ? (
            <div className="rounded-2xl bg-amber-50 p-4 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              <ShieldAlert className="mb-1 h-4 w-4" />
              فقط مدیر ارشد (<span className="font-mono">{ADMIN_EMAIL}</span>) مجاز به افزودن یا حذف مدیران همکار است.
            </div>
          ) : (
            <>
              <form onSubmit={handleAddCoAdmin} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="email"
                    required
                    dir="ltr"
                    placeholder="co-admin@gmail.com"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="نام یا سمت همکار"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="flex gap-2">
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as AdminRole)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="ADMIN">ADMIN (مدیر)</option>
                    <option value="MODERATOR">MODERATOR (ناظر)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={addingAdmin}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {addingAdmin ? "در حال ثبت..." : "افزودن مدیر همکار"}
                  </button>
                </div>
              </form>

              <div className="mt-5 space-y-2.5">
                {allowlist.length === 0 ? (
                  <p className="rounded-2xl bg-slate-50 p-4 text-xs text-slate-500 dark:bg-slate-950/40">
                    هیچ مدیر همکاری ثبت نشده است؛ فعلاً تنها حساب شما دسترسی دارد.
                  </p>
                ) : (
                  allowlist.map((entry) => (
                    <div
                      key={entry.email}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="min-w-0">
                        <p className="font-bold">{entry.label}</p>
                        <p className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {entry.email} • {entry.role}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleCoAdmin(entry)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                            entry.active
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {entry.active ? "فعال" : "غیرفعال"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCoAdmin(entry)}
                          className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                          title="حذف"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Audit Logs Viewer */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h3 className="text-base font-bold">
            گزارش حسابرسی تغییرناپذیر مدیران (Audit Logs - {filteredLogs.length})
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="فیلتر گزارش‌ها..."
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <tr>
                <th className="py-2.5 font-semibold">سطح</th>
                <th className="py-2.5 font-semibold">عملیات</th>
                <th className="py-2.5 font-semibold">خلاصه تغییر</th>
                <th className="py-2.5 font-semibold">انجام‌دهنده</th>
                <th className="py-2.5 font-semibold">زمان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        l.severity === "SECURITY"
                          ? "bg-rose-100 text-rose-700"
                          : l.severity === "WARNING"
                            ? "bg-amber-100 text-amber-700"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {l.severity}
                    </span>
                  </td>
                  <td className="py-2.5 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {l.action}
                  </td>
                  <td className="py-2.5 text-slate-700 dark:text-slate-200">{l.summary}</td>
                  <td className="py-2.5 font-mono text-[11px] text-slate-500" dir="ltr">
                    {l.actorEmail}
                  </td>
                  <td className="py-2.5 text-slate-400">{l.createdAt ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function HealthBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
      <span className="font-mono text-[11px]" dir="ltr">
        {label}
      </span>
      {ok ? (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600">
          <CheckCircle2 className="h-3.5 w-3.5" /> فعال
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600">
          <XCircle className="h-3.5 w-3.5" /> تنظیم‌نشده
        </span>
      )}
    </div>
  );
}
