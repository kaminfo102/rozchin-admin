"use client";

import React, { useRef } from "react";
import {
  Activity,
  Bell,
  Download,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import {
  AdminAuditLogItem,
  BroadcastNotificationItem,
  ManagedUserRecord,
  PromoBannerItem,
} from "@/lib/adminModules";
import { RemoteAppConfig } from "@/lib/remoteConfig";
import { KpiCard, formatFaNum } from "./SharedUi";

export type DashboardTabId =
  | "overview"
  | "users"
  | "notifications"
  | "banners"
  | "settings"
  | "security";

interface OverviewTabProps {
  config: RemoteAppConfig;
  users: ManagedUserRecord[];
  broadcasts: BroadcastNotificationItem[];
  banners: PromoBannerItem[];
  auditLogs: AdminAuditLogItem[];
  onNavigateTab: (tab: DashboardTabId) => void;
  onImportConfigJson: (parsed: Partial<RemoteAppConfig>) => void;
  onNotify: (type: "success" | "error", text: string) => void;
}

export default function OverviewTab({
  config,
  users,
  broadcasts,
  banners,
  auditLogs,
  onNavigateTab,
  onImportConfigJson,
  onNotify,
}: OverviewTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeUsersCount = users.filter((u) => u.accountStatus === "ACTIVE").length;
  const suspendedCount = users.length - activeUsersCount;
  const recentActiveThreshold = Date.now() - 7 * 24 * 3600 * 1000;
  const weeklyActiveCount = users.filter(
    (u) => u.lastActiveMillis > recentActiveThreshold
  ).length;
  const cloudBackupUsers = users.filter((u) => u.hasCloudBackup).length;
  const totalTasks = users.reduce((sum, u) => sum + u.totalTasksCount, 0);
  const completedTasks = users.reduce((sum, u) => sum + u.completedTasksCount, 0);

  const activeBanners = banners.filter((b) => b.active).length;
  const totalImpressions = banners.reduce((s, b) => s + b.impressionCount, 0);
  const totalClicks = banners.reduce((s, b) => s + b.clickCount, 0);
  const ctr =
    totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(1) : "0.0";
  const activeBroadcasts = broadcasts.filter((n) => n.active).length;

  function handleExportConfig() {
    const payload = {
      exportedAt: new Date().toISOString(),
      remoteConfig: config,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `roozchin-config-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify("success", "فایل پشتیبان JSON تنظیمات دانلود شد.");
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? "{}")) as {
          remoteConfig?: Partial<RemoteAppConfig>;
        } & Partial<RemoteAppConfig>;
        const cfg = parsed.remoteConfig ?? parsed;
        if (typeof cfg !== "object" || cfg === null) {
          throw new Error("Invalid JSON");
        }
        onImportConfigJson(cfg);
        onNotify(
          "success",
          "تنظیمات از فایل JSON بارگذاری شد. برای اعمال نهایی روی دکمه ذخیره کلیک کنید."
        );
      } catch {
        onNotify("error", "فایل JSON انتخاب‌شده معتبر نیست.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="کاربران ثبت‌شده ابری"
          value={formatFaNum(users.length)}
          subtitle={`${formatFaNum(activeUsersCount)} فعال • ${formatFaNum(suspendedCount)} مسدود • ${formatFaNum(cloudBackupUsers)} بکاپ ابری • ${formatFaNum(weeklyActiveCount)} فعال هفته`}
          icon={<Users className="h-5 w-5" />}
          tone="emerald"
        />
        <KpiCard
          title="رفتار و عملکرد کاربران"
          value={formatFaNum(totalTasks)}
          subtitle={`${formatFaNum(completedTasks)} کار تکمیل‌شده ثبت شده در کل`}
          icon={<Activity className="h-5 w-5" />}
          tone="indigo"
        />
        <KpiCard
          title="اعلان‌های عمومی"
          value={formatFaNum(broadcasts.length)}
          subtitle={`${formatFaNum(activeBroadcasts)} اعلان هم‌اکنون فعال در اپ`}
          icon={<Bell className="h-5 w-5" />}
          tone="amber"
        />
        <KpiCard
          title="پنل‌ها و بنرهای تبلیغاتی"
          value={formatFaNum(banners.length)}
          subtitle={`${formatFaNum(activeBanners)} فعال • ${formatFaNum(totalImpressions)} بازدید • CTR ${ctr}%`}
          icon={<ImageIcon className="h-5 w-5" />}
          tone="rose"
        />
      </div>

      {/* Quick Actions + System Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold">دسترسی سریع و ابزارهای مدیریتی</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportConfig}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                خروجی JSON تنظیمات
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                بازیابی JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onNavigateTab("notifications")}
              className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-right transition hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                ارسال اعلان عمومی یا اختصاصی
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                انتشار اطلاعیه فوری به همه کاربران یا ارسال پیام مستقیم به یک کاربر خاص
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab("banners")}
              className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-right transition hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                طراحی و زمان‌بندی بنر تبلیغاتی
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                مدیریت کامل جایگاه نمایش، تصویر، رنگ، لینک CTA و آمار کلیک کاربران
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab("users")}
              className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-right transition hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                تحلیل رفتار و مدیریت کاربران
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                مشاهده ریز رویدادهای رفتاری، وضعیت پشتیبان ابری و مسدودی/فعال‌سازی
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab("settings")}
              className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-right transition hover:border-emerald-400 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                مدیریت پیامک، فضای پشتیبان و بروزرسانی
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                تست زنده ارسال پیامک، مدیریت گاوصندوق کلیدها و کنترل نسخه اجباری اپ
              </p>
            </button>
          </div>
        </section>

        {/* Latest Audit Logs */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold">آخرین رویدادهای امنیتی</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("security")}
              className="text-xs font-semibold text-emerald-600 hover:underline"
            >
              مشاهده همه
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 p-4 text-xs text-slate-500 dark:bg-slate-950/50">
              هنوز رویداد مدیریتی ثبت نشده است.
            </p>
          ) : (
            <div className="space-y-2.5">
              {auditLogs.slice(0, 5).map((log) => (
                <div
                  key={log.id}
                  className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      {log.action}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {log.createdAt ?? "هم‌اکنون"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700 dark:text-slate-200">
                    {log.summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
