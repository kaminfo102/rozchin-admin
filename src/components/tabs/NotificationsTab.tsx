"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Megaphone,
  Pin,
  Send,
  Trash2,
  User,
} from "lucide-react";
import {
  BroadcastCategory,
  BroadcastNotificationInput,
  BroadcastNotificationItem,
  ManagedUserRecord,
  TargetLang,
  UserNotificationCategory,
  UserNotificationItem,
} from "@/lib/adminModules";

interface NotificationsTabProps {
  adminToken: string;
  users: ManagedUserRecord[];
  broadcasts: BroadcastNotificationItem[];
  onRefreshData: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

const EMPTY_BROADCAST: BroadcastNotificationInput = {
  title: "",
  body: "",
  category: "INFO",
  actionLabel: "",
  actionUrl: "",
  targetLang: "ALL",
  active: true,
  pinned: false,
};

export default function NotificationsTab({
  adminToken,
  users,
  broadcasts,
  onRefreshData,
  onNotify,
}: NotificationsTabProps) {
  const [bForm, setBForm] = useState<BroadcastNotificationInput>(EMPTY_BROADCAST);
  const [savingBroadcast, setSavingBroadcast] = useState(false);

  const [targetUserId, setTargetUserId] = useState<string>("");
  const [uTitle, setUTitle] = useState("");
  const [uBody, setUBody] = useState("");
  const [uCategory, setUCategory] = useState<UserNotificationCategory>("INFO");
  const [uActionLabel, setUActionLabel] = useState("");
  const [uActionUrl, setUActionUrl] = useState("");
  const [sendingUserNotif, setSendingUserNotif] = useState(false);
  const [selectedUserNotifs, setSelectedUserNotifs] = useState<UserNotificationItem[]>([]);

  useEffect(() => {
    if (!targetUserId && users.length > 0) {
      setTargetUserId(users[0].userId);
    }
  }, [users, targetUserId]);

  const loadSelectedUserNotifs = useCallback(async () => {
    if (!targetUserId) {
      setSelectedUserNotifs([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/admin/users?userId=${encodeURIComponent(targetUserId)}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
          cache: "no-store",
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        notifications?: UserNotificationItem[];
      };
      if (res.ok && data.ok) {
        setSelectedUserNotifs(data.notifications ?? []);
      }
    } catch {
      // ignore transient error
    }
  }, [adminToken, targetUserId]);

  useEffect(() => {
    loadSelectedUserNotifs();
  }, [loadSelectedUserNotifs]);

  async function handlePublishBroadcast(e: React.FormEvent) {
    e.preventDefault();
    setSavingBroadcast(true);
    try {
      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ kind: "broadcast", ...bForm }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "خطا در ثبت اعلان عمومی.");
      }
      setBForm(EMPTY_BROADCAST);
      await onRefreshData();
      onNotify("success", "اعلان عمومی ثبت و در اپلیکیشن کاربران فعال شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "خطا در ثبت اعلان عمومی.");
    } finally {
      setSavingBroadcast(false);
    }
  }

  async function handleToggleBroadcastActive(item: BroadcastNotificationItem) {
    try {
      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          kind: "broadcast",
          id: item.id,
          title: item.title,
          body: item.body,
          category: item.category,
          actionLabel: item.actionLabel,
          actionUrl: item.actionUrl,
          targetLang: item.targetLang,
          active: !item.active,
          pinned: item.pinned,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "تغییر وضعیت ناموفق بود.");
      }
      await onRefreshData();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "تغییر وضعیت ناموفق بود.");
    }
  }

  async function handleDeleteBroadcast(item: BroadcastNotificationItem) {
    try {
      const res = await fetch(
        `/api/admin/notifications?kind=broadcast&id=${encodeURIComponent(item.id)}`,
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
        throw new Error(data.message || "حذف اعلان ناموفق بود.");
      }
      await onRefreshData();
      onNotify("success", "اعلان عمومی حذف شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "حذف اعلان ناموفق بود.");
    }
  }

  async function handleSendTargeted(e: React.FormEvent) {
    e.preventDefault();
    setSendingUserNotif(true);
    try {
      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          kind: "user",
          userId: targetUserId,
          title: uTitle,
          body: uBody,
          category: uCategory,
          actionLabel: uActionLabel,
          actionUrl: uActionUrl,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "خطا در ارسال اعلان اختصاصی.");
      }
      setUTitle("");
      setUBody("");
      setUActionLabel("");
      setUActionUrl("");
      await Promise.all([loadSelectedUserNotifs(), onRefreshData()]);
      onNotify("success", "اعلان اختصاصی با موفقیت به کاربر ارسال شد.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "خطا در ارسال اعلان اختصاصی.");
    } finally {
      setSendingUserNotif(false);
    }
  }

  async function handleDeleteTargeted(un: UserNotificationItem) {
    try {
      const res = await fetch(
        `/api/admin/notifications?kind=user&userId=${encodeURIComponent(
          un.userId
        )}&id=${encodeURIComponent(un.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.ok) {
        await loadSelectedUserNotifs();
        onNotify("success", "اعلان اختصاصی حذف شد.");
      }
    } catch {
      onNotify("error", "خطا در حذف اعلان اختصاصی.");
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Left: Broadcast Notifications */}
      <div className="space-y-6">
        <form
          onSubmit={handlePublishBroadcast}
          className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-4 flex items-center gap-2.5">
            <Megaphone className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">ارسال اعلان عمومی (همه کاربران)</h2>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  دسته‌بندی
                </label>
                <select
                  value={bForm.category}
                  onChange={(e) =>
                    setBForm((p) => ({ ...p, category: e.target.value as BroadcastCategory }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="INFO">اطلاعیه (INFO)</option>
                  <option value="UPDATE">بروزرسانی (UPDATE)</option>
                  <option value="OFFER">پیشنهاد ویژه (OFFER)</option>
                  <option value="ALERT">هشدار مهم (ALERT)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  زبان هدف
                </label>
                <select
                  value={bForm.targetLang}
                  onChange={(e) =>
                    setBForm((p) => ({ ...p, targetLang: e.target.value as TargetLang }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="ALL">همه زبان‌ها</option>
                  <option value="FA">فقط فارسی</option>
                  <option value="EN">فقط انگلیسی</option>
                </select>
              </div>
            </div>

            <input
              type="text"
              required
              maxLength={120}
              placeholder="عنوان اعلان عمومی..."
              value={bForm.title}
              onChange={(e) => setBForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <textarea
              rows={3}
              required
              maxLength={600}
              placeholder="متن کامل اعلان عمومی..."
              value={bForm.body}
              onChange={(e) => setBForm((p) => ({ ...p, body: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                maxLength={40}
                placeholder="متن دکمه لینک (اختیاری)"
                value={bForm.actionLabel}
                onChange={(e) => setBForm((p) => ({ ...p, actionLabel: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="url"
                dir="ltr"
                maxLength={300}
                placeholder="https://..."
                value={bForm.actionUrl}
                onChange={(e) => setBForm((p) => ({ ...p, actionUrl: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex items-center gap-5 pt-1 text-xs">
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={bForm.pinned}
                  onChange={(e) => setBForm((p) => ({ ...p, pinned: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                پین در بالای صندوق اعلان‌ها
              </label>
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={bForm.active}
                  onChange={(e) => setBForm((p) => ({ ...p, active: e.target.checked }))}
                  className="h-4 w-4 accent-emerald-600"
                />
                انتشار فعال
              </label>
            </div>

            <button
              type="submit"
              disabled={savingBroadcast}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {savingBroadcast ? "در حال انتشار..." : "ارسال و انتشار اعلان عمومی"}
            </button>
          </div>
        </form>

        {/* Active Broadcasts List */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-bold">اعلان‌های عمومی ارسال‌شده ({broadcasts.length})</h3>
          <div className="space-y-3">
            {broadcasts.length === 0 ? (
              <p className="text-xs text-slate-500">هنوز اعلان عمومی ثبت نشده است.</p>
            ) : (
              broadcasts.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          {item.category}
                        </span>
                        <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-semibold dark:bg-slate-800">
                          {item.targetLang}
                        </span>
                        {item.pinned && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-600">
                            <Pin className="h-3 w-3" /> پین
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm font-bold">{item.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {item.body}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {item.createdAt ?? "هم‌اکنون"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleBroadcastActive(item)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          item.active
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {item.active ? "فعال" : "خاموش"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBroadcast(item)}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        title="حذف"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Right: Targeted User Notification */}
      <div className="space-y-6">
        <form
          onSubmit={handleSendTargeted}
          className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-4 flex items-center gap-2.5">
            <User className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">ارسال اعلان اختصاصی (کاربر مشخص)</h2>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                انتخاب کاربر مقصد
              </label>
              <select
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                {users.length === 0 ? (
                  <option value="">هنوز کاربری به ابر متصل نشده است</option>
                ) : (
                  users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.displayName} — {u.email || u.phoneNumber || u.userId.slice(0, 10)}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                نوع پیام اختصاصی
              </label>
              <select
                value={uCategory}
                onChange={(e) => setUCategory(e.target.value as UserNotificationCategory)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="INFO">اطلاعیه (INFO)</option>
                <option value="SUPPORT">پاسخ پشتیبانی (SUPPORT)</option>
                <option value="REWARD">جایزه / هدیه (REWARD)</option>
                <option value="WARNING">هشدار حساب (WARNING)</option>
              </select>
            </div>

            <input
              type="text"
              required
              maxLength={120}
              placeholder="عنوان پیام اختصاصی..."
              value={uTitle}
              onChange={(e) => setUTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <textarea
              rows={3}
              required
              maxLength={600}
              placeholder="متن پیام..."
              value={uBody}
              onChange={(e) => setUBody(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                maxLength={40}
                placeholder="عنوان دکمه (اختیاری)"
                value={uActionLabel}
                onChange={(e) => setUActionLabel(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="url"
                dir="ltr"
                maxLength={300}
                placeholder="https://..."
                value={uActionUrl}
                onChange={(e) => setUActionUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <button
              type="submit"
              disabled={sendingUserNotif || !targetUserId}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-600"
            >
              <Bell className="h-4 w-4" />
              {sendingUserNotif ? "در حال ارسال..." : "ارسال به صندوق اعلان کاربر"}
            </button>
          </div>
        </form>

        {/* History for Selected User */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-bold">
            تاریخچه اعلان‌های اختصاصی کاربر انتخاب‌شده ({selectedUserNotifs.length})
          </h3>
          {selectedUserNotifs.length === 0 ? (
            <p className="text-xs text-slate-500">اعلان اختصاصی برای این کاربر ثبت نشده است.</p>
          ) : (
            <div className="space-y-2.5">
              {selectedUserNotifs.map((un) => (
                <div
                  key={un.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{un.title}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          un.read
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-amber-100 text-amber-700"
                        }`}
                      >
                        {un.read ? "خوانده‌شده" : "خوانده‌نشده"}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{un.body}</p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {un.createdAt ?? "هم‌اکنون"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTargeted(un)}
                    className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                    title="حذف"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
