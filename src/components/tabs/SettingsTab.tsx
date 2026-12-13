"use client";

import React, { useState } from "react";
import { User } from "firebase/auth";
import { Firestore } from "firebase/firestore";
import {
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Megaphone,
  MessageSquareCode,
  Send,
  Smartphone,
} from "lucide-react";
import {
  AdminVaultData,
  logAdminAction,
  saveAdminVault,
} from "@/lib/adminModules";
import { FIRESTORE_DATABASE_ID, PROJECT_ID } from "@/lib/firebase";
import { RemoteAppConfig } from "@/lib/remoteConfig";
import { SwitchRow } from "./SharedUi";

interface SettingsTabProps {
  db: Firestore;
  user: User;
  config: RemoteAppConfig;
  vault: AdminVaultData;
  vaultExists: boolean | null;
  vaultDirty: boolean;
  onUpdateConfig: <K extends keyof RemoteAppConfig>(
    key: K,
    value: RemoteAppConfig[K]
  ) => void;
  onUpdateVault: <K extends keyof AdminVaultData>(
    key: K,
    value: AdminVaultData[K]
  ) => void;
  onVaultSaved: () => void;
  onNotify: (type: "success" | "error", text: string) => void;
}

export default function SettingsTab({
  db,
  user,
  config,
  vault,
  vaultExists,
  vaultDirty,
  onUpdateConfig,
  onUpdateVault,
  onVaultSaved,
  onNotify,
}: SettingsTabProps) {
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingVault, setSavingVault] = useState(false);
  const [testMobile, setTestMobile] = useState("");
  const [sendingTestSms, setSendingTestSms] = useState(false);

  async function handleSaveVault() {
    if (!user.email) return;
    setSavingVault(true);
    try {
      await saveAdminVault(db, vault, user.email);
      await logAdminAction(
        db,
        user.email,
        "UPDATE_ADMIN_VAULT",
        "admin_vault/sms_secrets",
        "تنظیمات محرمانه sms.ir و Firebase Vault بروزرسانی شد.",
        "SECURITY"
      );
      onVaultSaved();
      onNotify("success", "تنظیمات امن Vault با موفقیت در Firestore ذخیره شد.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "ذخیره Vault با خطا مواجه شد."
      );
    } finally {
      setSavingVault(false);
    }
  }

  async function handleSendTestSms() {
    if (!testMobile.trim()) {
      onNotify("error", "شماره موبایل مقصد برای تست را وارد کنید.");
      return;
    }
    setSendingTestSms(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/admin/test-sms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          mobile: testMobile.trim(),
          templateId: config.smsTemplateId,
          paramName: config.smsOtpParamName,
          otpLength: config.smsOtpLength,
          gatewayUrl: config.smsGatewayUrl,
          apiKey: vault.smsApiKey.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ارسال پیامک تستی ناموفق بود.");
      }
      if (user.email) {
        await logAdminAction(
          db,
          user.email,
          "TEST_SMS_DISPATCH",
          testMobile.trim(),
          `پیامک تستی با قالب ${config.smsTemplateId} ارسال شد.`,
          "INFO"
        );
      }
      onNotify("success", data.message || "پیامک تستی ارسال شد.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "خطا هنگام ارسال پیامک تستی."
      );
    } finally {
      setSendingTestSms(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Card 1: SMS Secrets Vault (Protected /admin_vault/sms_secrets) */}
        <section className="rounded-3xl border border-amber-200/80 bg-white p-6 shadow-sm dark:border-amber-900/60 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Lock className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-bold">
                گاوصندوق کلیدهای محرمانه sms.ir و Firebase (فقط مدیر)
              </h2>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              Admin-Only Vault
            </span>
          </div>

          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                کلید API سامانه پیامک sms.ir (X-API-KEY)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type={showApiKey ? "text" : "password"}
                  dir="ltr"
                  maxLength={200}
                  placeholder="کلید محرمانه X-API-KEY را اینجا مدیریت کنید..."
                  value={vault.smsApiKey}
                  onChange={(e) => onUpdateVault("smsApiKey", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  title={showApiKey ? "مخفی کردن" : "نمایش کلید"}
                >
                  {showApiKey ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  شماره خط ارسال (اختیاری)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={40}
                  placeholder="3000..."
                  value={vault.smsSenderLine}
                  onChange={(e) => onUpdateVault("smsSenderLine", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  شناسه Firebase Web Client ID
                </label>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={200}
                  placeholder="1074403246094-....apps.googleusercontent.com"
                  value={vault.firebaseWebClientId}
                  onChange={(e) =>
                    onUpdateVault("firebaseWebClientId", e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                یادداشت پیکربندی Firebase / پروژه
              </label>
              <input
                type="text"
                maxLength={300}
                placeholder="مثال: آخرین تاریخ چرخش کلید API یا تنظیمات OAuth کنسول..."
                value={vault.firebaseProjectNote}
                onChange={(e) =>
                  onUpdateVault("firebaseProjectNote", e.target.value)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-500">
                {vaultExists === false
                  ? "سند Vault هنوز ایجاد نشده است."
                  : vault.updatedAt
                    ? `بروزرسانی Vault: ${vault.updatedAt}`
                    : "محافظت‌شده با Firestore Rules"}
              </span>
              <button
                type="button"
                onClick={handleSaveVault}
                disabled={savingVault}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {savingVault
                  ? "در حال ذخیره..."
                  : vaultDirty
                    ? "ذخیره Vault محرمانه *"
                    : "ذخیره Vault"}
              </button>
            </div>

            {/* Live SMS Test Box */}
            <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                ارسال پیامک تستی مستقیم از سرور پنل
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="tel"
                  dir="ltr"
                  placeholder="09123456789"
                  value={testMobile}
                  onChange={(e) => setTestMobile(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={handleSendTestSms}
                  disabled={sendingTestSms}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-600"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingTestSms ? "در حال ارسال..." : "تست زنده sms.ir"}
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">
                اطلاعات Vault هرگز در سند عمومی <code className="font-mono">/app_config/settings</code> قرار نمی‌گیرد تا کاربران عادی به کلید پیامک دسترسی نداشته باشند. همچنین مسیر <code className="font-mono">/api/otp/send</code> برای رله امن در دیپلوی سرور آماده است.
              </p>
            </div>
          </div>
        </section>

        {/* Card 2: SMS.ir Public Rules & Template Parameters */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <MessageSquareCode className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold">پیکربندی قالب و قوانین sms.ir</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                config.phoneOtpEnabled
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
              }`}
            >
              {config.phoneOtpEnabled ? "فعال در اپ" : "غیرفعال"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                عنوان قالب (Template Name)
              </label>
              <input
                type="text"
                dir="ltr"
                value={config.smsTemplateName}
                onChange={(e) => onUpdateConfig("smsTemplateName", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                کد قالب (Template ID)
              </label>
              <input
                type="number"
                dir="ltr"
                min={1}
                max={99999999}
                value={config.smsTemplateId}
                onChange={(e) =>
                  onUpdateConfig("smsTemplateId", Number(e.target.value) || 0)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                نام پارامتر کد (Parameter Name)
              </label>
              <input
                type="text"
                dir="ltr"
                value={config.smsOtpParamName}
                onChange={(e) => onUpdateConfig("smsOtpParamName", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                تعداد ارقام کد (۴ تا ۸ رقم)
              </label>
              <input
                type="number"
                dir="ltr"
                min={4}
                max={8}
                value={config.smsOtpLength}
                onChange={(e) =>
                  onUpdateConfig("smsOtpLength", Number(e.target.value) || 6)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                اعتبار کد (ثانیه: ۶۰ تا ۹۰۰)
              </label>
              <input
                type="number"
                dir="ltr"
                min={60}
                max={900}
                value={config.smsOtpExpirySeconds}
                onChange={(e) =>
                  onUpdateConfig("smsOtpExpirySeconds", Number(e.target.value) || 180)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                تاخیر ارسال مجدد (ثانیه: ۱۵ تا ۳۰۰)
              </label>
              <input
                type="number"
                dir="ltr"
                min={15}
                max={300}
                value={config.smsResendCooldownSeconds}
                onChange={(e) =>
                  onUpdateConfig(
                    "smsResendCooldownSeconds",
                    Number(e.target.value) || 60
                  )
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                حداکثر تلاش مجاز ورود کد (۱ تا ۱۰)
              </label>
              <input
                type="number"
                dir="ltr"
                min={1}
                max={10}
                value={config.smsMaxAttempts}
                onChange={(e) =>
                  onUpdateConfig("smsMaxAttempts", Number(e.target.value) || 5)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                آدرس وب‌سرویس HTTPS
              </label>
              <input
                type="url"
                dir="ltr"
                value={config.smsGatewayUrl}
                onChange={(e) => onUpdateConfig("smsGatewayUrl", e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig("smsGatewayUrl", "https://api.sms.ir/v1/send/verify")
                  }
                  className="rounded-lg border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  مستقیم sms.ir
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig(
                      "smsGatewayUrl",
                      "https://rozchin-admin.vercel.app/api/auth/otp/send"
                    )
                  }
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  درگاه امن بک‌اند (rozchin-admin)
                </button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                پیام سفارشی هنگام غیرفعال بودن پیامک (اختیاری)
              </label>
              <input
                type="text"
                maxLength={300}
                placeholder="مثال: ورود با پیامک موقتاً غیرفعال است؛ از جیمیل استفاده کنید."
                value={config.smsDisabledMessage}
                onChange={(e) =>
                  onUpdateConfig("smsDisabledMessage", e.target.value)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>
        </section>

        {/* Card 3: Auth, Cloud, Feature Flags & Force Update */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">ورود، همگام‌سازی و کنترل ویژگی‌ها</h2>
          </div>
          <div className="space-y-3">
            <SwitchRow
              label="ورود با شماره موبایل و کد یکبار مصرف (OTP)"
              description="سریع‌ترین و پایدارترین روش ورود برای کاربران ایران از طریق بک‌اند"
              checked={config.phoneOtpEnabled}
              onChange={(v) => onUpdateConfig("phoneOtpEnabled", v)}
            />
            <SwitchRow
              label="حساب اختصاصی ایمیل و رمز عبور (مستقل از گوگل)"
              description="ثبت‌نام و ورود مستقیم در بک‌اند روزچین با هش scrypt و نشست JWT"
              checked={config.emailAuthEnabled}
              onChange={(v) => onUpdateConfig("emailAuthEnabled", v)}
            />
            <SwitchRow
              label="ورود با جیمیل از طریق بک‌اند (Google ID Token)"
              description="بررسی توکن گوگل در سمت سرور و صدور نشست اختصاصی (بدون اتصال مستقیم به Firebase Auth)"
              checked={config.googleSignInEnabled}
              onChange={(v) => onUpdateConfig("googleSignInEnabled", v)}
            />
            <SwitchRow
              label="همگام‌سازی ابری از طریق بک‌اند"
              description="ذخیره و بازیابی کارها، اهداف و پروفایل همه کاربران با نشست اختصاصی بک‌اند"
              checked={config.cloudSyncEnabled}
              onChange={(v) => onUpdateConfig("cloudSyncEnabled", v)}
            />
            <SwitchRow
              label="پشتیبان‌گیری رمزگذاری‌شده در Google Drive"
              description="آپلود و بازیابی فایل .rbackup از حساب Google Drive کاربر"
              checked={config.driveBackupEnabled}
              onChange={(v) => onUpdateConfig("driveBackupEnabled", v)}
            />
            <SwitchRow
              label="نمایش پنل‌ها و بنرهای تبلیغاتی"
              description="فعال یا مخفی‌سازی یکجای کل بنرهای تبلیغاتی در اپ"
              checked={config.bannersEnabled}
              onChange={(v) => onUpdateConfig("bannersEnabled", v)}
            />
            <SwitchRow
              label="دریافت اعلان‌های عمومی و اختصاصی مدیریت"
              description="نمایش زنگوله صندوق پیام و اعلان‌های آنی در اپ"
              checked={config.notificationsEnabled}
              onChange={(v) => onUpdateConfig("notificationsEnabled", v)}
            />
            <SwitchRow
              label="ثبت آمار و رفتار کاربران (Telemetry)"
              description="ارسال خلاصه آمار و رویدادهای استفاده برای تحلیل در پنل"
              checked={config.telemetryEnabled}
              onChange={(v) => onUpdateConfig("telemetryEnabled", v)}
            />
          </div>
        </section>

        {/* Card 4: Version Control, Firebase Info & Maintenance */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2.5">
            <Megaphone className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">کنترل نسخه، بروزرسانی و نگهداری</h2>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <Smartphone className="h-4 w-4 text-slate-400" />
                  حداقل کد نسخه (minVersionCode)
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min={1}
                  max={999999}
                  value={config.minVersionCode}
                  onChange={(e) =>
                    onUpdateConfig("minVersionCode", Number(e.target.value) || 1)
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  لینک دانلود / صفحه استور (HTTPS)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  maxLength={300}
                  placeholder="https://myket.ir/app/..."
                  value={config.updateDownloadUrl}
                  onChange={(e) =>
                    onUpdateConfig("updateDownloadUrl", e.target.value)
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <SwitchRow
              label="اجبار بروزرسانی برای نسخه‌های قدیمی (Force Update)"
              description="اگر کد نسخه اپ کمتر از minVersionCode باشد، کارت بروزرسانی اجباری یا فوری نمایش داده شود"
              checked={config.forceUpdateEnabled}
              onChange={(v) => onUpdateConfig("forceUpdateEnabled", v)}
            />

            <SwitchRow
              label="حالت نگهداری سرویس‌های ابری (Maintenance Mode)"
              description="نمایش هشدار ثابت در صفحه اصلی اپ هنگام بروزرسانی سرورها"
              checked={config.maintenanceMode}
              onChange={(v) => onUpdateConfig("maintenanceMode", v)}
            />

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  اطلاعیه کوتاه ثابت صفحه امروز اپ
                </span>
                <span className="text-slate-400">
                  {config.announcementText.trim().length} / 500
                </span>
              </div>
              <textarea
                rows={2}
                maxLength={500}
                placeholder="مثال: نسخه جدید روزچین با تقویم شمسی پیشرفته در مایکت و بازار منتشر شد..."
                value={config.announcementText}
                onChange={(e) =>
                  onUpdateConfig("announcementText", e.target.value)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
              <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-white">
                <Cloud className="h-4 w-4 text-emerald-600" />
                مشخصات اتصال Firebase پروژه
              </div>
              <p className="mt-1.5 font-mono text-[11px]" dir="ltr">
                Project: {PROJECT_ID}
              </p>
              <p className="mt-0.5 font-mono text-[11px]" dir="ltr">
                Database: {FIRESTORE_DATABASE_ID}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Live Payload Preview */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold">
              پیش‌نمایش زنده سند عمومی Firestore (/app_config/settings)
            </h3>
          </div>
          <span className="font-mono text-xs text-slate-400" dir="ltr">
            {PROJECT_ID}
          </span>
        </div>
        <pre
          dir="ltr"
          className="overflow-x-auto rounded-2xl bg-slate-950 p-4 text-xs leading-6 text-emerald-300"
        >
          {JSON.stringify({ ...config, updatedBy: user.email }, null, 2)}
        </pre>
      </section>
    </div>
  );
}
