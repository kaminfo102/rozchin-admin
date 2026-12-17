"use client";

import React, { useState } from "react";
import {
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  MousePointerClick,
  PlusCircle,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  BannerActionType,
  BannerPlacement,
  BannerStyleVariant,
  DEFAULT_PROMO_BANNER_INPUT,
  PromoBannerInput,
  PromoBannerItem,
  TargetLang,
} from "@/lib/adminModules";
import { formatFaNum } from "./SharedUi";

interface BannersTabProps {
  adminToken: string;
  banners: PromoBannerItem[];
  onRefreshData: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

const ACCENT_PRESETS = [
  "#059669",
  "#0EA5E9",
  "#6366F1",
  "#F59E0B",
  "#E11D48",
  "#7C3AED",
];

function millisToDatetimeLocal(ms: number): string {
  if (!ms || ms <= 0) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function datetimeLocalToMillis(val: string): number {
  if (!val.trim()) return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export default function BannersTab({
  adminToken,
  banners,
  onRefreshData,
  onNotify,
}: BannersTabProps) {
  const [form, setForm] = useState<PromoBannerInput>({ ...DEFAULT_PROMO_BANNER_INPUT });
  const [saving, setSaving] = useState(false);

  function resetForm() {
    setForm({ ...DEFAULT_PROMO_BANNER_INPUT });
  }

  function loadForEdit(item: PromoBannerItem) {
    setForm({
      id: item.id,
      title: item.title,
      subtitle: item.subtitle,
      badgeText: item.badgeText,
      ctaText: item.ctaText,
      actionType: item.actionType,
      actionValue: item.actionValue,
      imageUrl: item.imageUrl,
      placement: item.placement,
      styleVariant: item.styleVariant,
      accentHex: item.accentHex,
      priority: item.priority,
      targetLang: item.targetLang,
      dismissible: item.dismissible,
      active: item.active,
      startsAtMillis: item.startsAtMillis,
      endsAtMillis: item.endsAtMillis,
    });
  }

  function loadAsDuplicate(item: PromoBannerItem) {
    setForm({
      title: `${item.title} (کپی)`,
      subtitle: item.subtitle,
      badgeText: item.badgeText,
      ctaText: item.ctaText,
      actionType: item.actionType,
      actionValue: item.actionValue,
      imageUrl: item.imageUrl,
      placement: item.placement,
      styleVariant: item.styleVariant,
      accentHex: item.accentHex,
      priority: item.priority,
      targetLang: item.targetLang,
      dismissible: item.dismissible,
      active: false,
      startsAtMillis: item.startsAtMillis,
      endsAtMillis: item.endsAtMillis,
    });
  }

  async function handleSaveBanner(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/banners", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(form),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "ذخیره بنر ناموفق بود.");
      }
      resetForm();
      await onRefreshData();
      onNotify("success", "بنر تبلیغاتی ذخیره شد و به‌صورت زنده با اپلیکیشن همگام شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "ذخیره بنر ناموفق بود.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: PromoBannerItem) {
    try {
      const res = await fetch("/api/admin/banners", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ id: item.id, active: !item.active }),
      });
      if (res.ok) {
        await onRefreshData();
      }
    } catch {
      onNotify("error", "تغییر وضعیت بنر ناموفق بود.");
    }
  }

  async function handleDelete(item: PromoBannerItem) {
    try {
      const res = await fetch(
        `/api/admin/banners?id=${encodeURIComponent(item.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "حذف بنر ناموفق بود.");
      }
      if (form.id === item.id) resetForm();
      await onRefreshData();
      onNotify("success", "بنر تبلیغاتی حذف شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "حذف بنر ناموفق بود.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        {/* Form: 3 columns */}
        <form
          onSubmit={handleSaveBanner}
          className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 xl:col-span-3"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-bold">
                {form.id ? "ویرایش بنر تبلیغاتی" : "ایجاد پنل و بنر تبلیغاتی جدید"}
              </h2>
            </div>
            {form.id && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                انصراف از ویرایش
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                عنوان بنر (الزامی)
              </label>
              <input
                type="text"
                required
                maxLength={100}
                placeholder="مثال: جشنواره ویژه بهاری روزچین یا معرفی کانال تلگرام"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                متن توضیح / زیرعنوان
              </label>
              <textarea
                rows={2}
                maxLength={240}
                placeholder="توضیح کوتاه جذاب برای ترغیب کاربر..."
                value={form.subtitle}
                onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                برچسب بالای کارت (Badge)
              </label>
              <input
                type="text"
                maxLength={32}
                value={form.badgeText}
                onChange={(e) => setForm((p) => ({ ...p, badgeText: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                متن دکمه فراخوان (CTA)
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.ctaText}
                onChange={(e) => setForm((p) => ({ ...p, ctaText: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                جایگاه نمایش در اپ
              </label>
              <select
                value={form.placement}
                onChange={(e) =>
                  setForm((p) => ({ ...p, placement: e.target.value as BannerPlacement }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="TODAY_TOP">بالای صفحه امروز (TODAY_TOP)</option>
                <option value="TODAY_BOTTOM">پایین صفحه امروز (TODAY_BOTTOM)</option>
                <option value="CALENDAR_TOP">بالای تقویم (CALENDAR_TOP)</option>
                <option value="GOALS_TOP">بالای اهداف و گزارش (GOALS_TOP)</option>
                <option value="ALL_SCREENS">تمام صفحات اصلی (ALL_SCREENS)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                قالب بصری بنر
              </label>
              <select
                value={form.styleVariant}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    styleVariant: e.target.value as BannerStyleVariant,
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="CARD_GRADIENT">کارت گرادیانت مدرن (CARD_GRADIENT)</option>
                <option value="COMPACT_STRIP">نوار فشرده تبلیغاتی (COMPACT_STRIP)</option>
                <option value="SPOTLIGHT_HERO">هیرو بنر تمام‌عرض (SPOTLIGHT_HERO)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                نوع اکشن کلیک
              </label>
              <select
                value={form.actionType}
                onChange={(e) => {
                  const nextType = e.target.value as BannerActionType;
                  setForm((p) => ({
                    ...p,
                    actionType: nextType,
                    actionValue:
                      nextType === "SCREEN"
                        ? "GOALS"
                        : nextType === "NONE"
                          ? ""
                          : p.actionValue,
                  }));
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="NONE">فقط نمایشی (بدون لینک)</option>
                <option value="URL">باز کردن لینک خارجی HTTPS</option>
                <option value="SCREEN">هدایت به صفحه داخلی اپ</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {form.actionType === "URL"
                  ? "لینک مقصد (HTTPS)"
                  : form.actionType === "SCREEN"
                    ? "صفحه داخلی مقصد"
                    : "مقصد اکشن"}
              </label>
              {form.actionType === "SCREEN" ? (
                <select
                  value={form.actionValue}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, actionValue: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="CALENDAR">صفحه تقویم (CALENDAR)</option>
                  <option value="GOALS">صفحه اهداف (GOALS)</option>
                  <option value="SETTINGS">صفحه تنظیمات (SETTINGS)</option>
                  <option value="FOCUS">تایمر تمرکز (FOCUS)</option>
                  <option value="ACCOUNT">حساب کاربری و پشتیبان ابری (ACCOUNT)</option>
                </select>
              ) : (
                <input
                  type="text"
                  dir="ltr"
                  disabled={form.actionType === "NONE"}
                  placeholder={
                    form.actionType === "URL" ? "https://example.com" : "غیرفعال"
                  }
                  value={form.actionValue}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, actionValue: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
                />
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                لینک تصویر بنر (اختیاری - HTTPS)
              </label>
              <input
                type="url"
                dir="ltr"
                maxLength={400}
                placeholder="https://cdn.example.com/banner.webp"
                value={form.imageUrl}
                onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                رنگ تم بنر (Hex)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(form.accentHex) ? form.accentHex : "#059669"}
                  onChange={(e) => setForm((p) => ({ ...p, accentHex: e.target.value }))}
                  className="h-9 w-11 cursor-pointer rounded-lg border border-slate-200 bg-transparent p-0.5"
                />
                <input
                  type="text"
                  dir="ltr"
                  maxLength={7}
                  value={form.accentHex}
                  onChange={(e) => setForm((p) => ({ ...p, accentHex: e.target.value }))}
                  className="w-28 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                <div className="flex flex-wrap gap-1">
                  {ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, accentHex: hex }))}
                      style={{ backgroundColor: hex }}
                      className="h-5 w-5 rounded-full border border-white shadow-sm"
                      title={hex}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  اولویت (۰..۱۰۰۰)
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min={0}
                  max={1000}
                  value={form.priority}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, priority: Number(e.target.value) || 0 }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  زبان
                </label>
                <select
                  value={form.targetLang}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, targetLang: e.target.value as TargetLang }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="ALL">همه</option>
                  <option value="FA">فارسی</option>
                  <option value="EN">انگلیسی</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                زمان شروع نمایش (اختیاری)
              </label>
              <input
                type="datetime-local"
                dir="ltr"
                value={millisToDatetimeLocal(form.startsAtMillis)}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    startsAtMillis: datetimeLocalToMillis(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                زمان پایان نمایش (اختیاری)
              </label>
              <input
                type="datetime-local"
                dir="ltr"
                value={millisToDatetimeLocal(form.endsAtMillis)}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    endsAtMillis: datetimeLocalToMillis(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={form.dismissible}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, dismissible: e.target.checked }))
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
                کاربر بتواند بنر را ببندد (Dismissible)
              </label>
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                نمایش فعال در اپلیکیشن
              </label>
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <PlusCircle className="h-4 w-4" />
                {saving
                  ? "در حال ذخیره..."
                  : form.id
                    ? "بروزرسانی بنر تبلیغاتی"
                    : "انتشار بنر جدید"}
              </button>
            </div>
          </div>
        </form>

        {/* Live Mobile Preview: 2 columns */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-bold">پیش‌نمایش زنده در موبایل</h3>
            </div>
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[10px] dark:bg-slate-800">
              {form.styleVariant}
            </span>
          </div>

          <div className="mx-auto max-w-sm rounded-[2rem] border-4 border-slate-800 bg-slate-100 p-4 dark:bg-slate-950">
            <div
              className="overflow-hidden rounded-2xl p-4 text-white shadow-md"
              style={{
                background: `linear-gradient(135deg, ${form.accentHex || "#059669"}, #0F172A)`,
              }}
            >
              {form.styleVariant === "SPOTLIGHT_HERO" && form.imageUrl.startsWith("https://") && (
                <div className="mb-3 overflow-hidden rounded-xl bg-black/20">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.imageUrl}
                    alt="Banner preview"
                    className="h-32 w-full object-cover"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                {form.badgeText.trim() && (
                  <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold">
                    {form.badgeText}
                  </span>
                )}
                {form.dismissible && (
                  <span className="text-xs opacity-75">✕</span>
                )}
              </div>

              <div className="mt-2 flex items-center gap-3">
                {form.styleVariant !== "SPOTLIGHT_HERO" &&
                  form.imageUrl.startsWith("https://") && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={form.imageUrl}
                      alt="Thumb"
                      className="h-12 w-12 shrink-0 rounded-xl object-cover"
                    />
                  )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">
                    {form.title.trim() || "عنوان بنر تبلیغاتی شما"}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-white/85">
                    {form.subtitle.trim() ||
                      "توضیح تبلیغ یا معرفی کمپین شما در این بخش به کاربر نمایش داده می‌شود."}
                  </p>
                </div>
              </div>

              {form.ctaText.trim() && (
                <div className="mt-3 flex justify-end">
                  <span className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-slate-900">
                    {form.ctaText}
                    {form.actionType === "URL" && <ExternalLink className="h-3 w-3" />}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-3 space-y-2 opacity-40">
              <div className="h-10 rounded-xl bg-white dark:bg-slate-800" />
              <div className="h-10 rounded-xl bg-white dark:bg-slate-800" />
            </div>
          </div>

          <p className="mt-4 rounded-2xl bg-slate-50 p-3 text-xs leading-5 text-slate-500 dark:bg-slate-950">
            جایگاه انتخاب‌شده: <strong className="text-slate-700 dark:text-slate-200">{form.placement}</strong> •{" "}
            این بنرها کاملاً بومی (First-Party) بوده و بدون نیاز به SDKهای تبلیغاتی شخص ثالث در مارکت‌هایی مانند مایکت، بازار و گوگل‌پلی قابل انتشار هستند.
          </p>
        </section>
      </div>

      {/* Banners Inventory + Live Analytics */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-4 text-base font-bold">
          مدیریت بنرها و آمار عملکرد ({formatFaNum(banners.length)})
        </h3>
        {banners.length === 0 ? (
          <p className="text-xs text-slate-500">هنوز هیچ بنر تبلیغاتی ایجاد نشده است.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {banners.map((b) => {
              const ctr =
                b.impressionCount > 0
                  ? ((b.clickCount / b.impressionCount) * 100).toFixed(1)
                  : "0.0";
              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-block h-3 w-3 rounded-full"
                          style={{ backgroundColor: b.accentHex }}
                        />
                        <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-[10px] font-bold dark:bg-slate-800">
                          {b.placement}
                        </span>
                        <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] dark:bg-slate-800">
                          اولویت: {b.priority}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            b.active
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {b.active ? "فعال" : "متوقف"}
                        </span>
                      </div>
                      <h4 className="mt-2 truncate text-sm font-extrabold">
                        {b.title}
                      </h4>
                      {b.subtitle && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                          {b.subtitle}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(b)}
                        className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold shadow-sm hover:bg-slate-100 dark:bg-slate-800"
                      >
                        {b.active ? "توقف" : "فعال"}
                      </button>
                      <button
                        type="button"
                        onClick={() => loadForEdit(b)}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300"
                        title="ویرایش"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => loadAsDuplicate(b)}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300"
                        title="کپی"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b)}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                        title="حذف"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-200/70 pt-2.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5 text-slate-400" />
                      {formatFaNum(b.impressionCount)} بازدید
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MousePointerClick className="h-3.5 w-3.5 text-slate-400" />
                      {formatFaNum(b.clickCount)} کلیک
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                      CTR: {ctr}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
