"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  CheckCircle2,
  Cloud,
  Eye,
  Mail,
  Phone,
  Search,
  Send,
  Smartphone,
  UserCheck,
  X,
} from "lucide-react";
import {
  AccountStatus,
  ManagedUserRecord,
  UserActivityLogItem,
  UserNotificationCategory,
} from "@/lib/adminModules";
import { formatFaNum } from "./SharedUi";

interface UsersTabProps {
  adminToken: string;
  users: ManagedUserRecord[];
  onRefreshData: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}

export default function UsersTab({
  adminToken,
  users,
  onRefreshData,
  onNotify,
}: UsersTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | AccountStatus>("ALL");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const selectedUser = useMemo(
    () => users.find((u) => u.userId === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== "ALL" && u.accountStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phoneNumber.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q) ||
        u.deviceModel.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Filter Header */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="جست‌وجو بر اساس نام، ایمیل، موبایل، مدل گوشی یا UID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-10 pl-3 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex items-center gap-2">
            {(["ALL", "ACTIVE", "SUSPENDED"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  statusFilter === st
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {st === "ALL"
                  ? `همه (${formatFaNum(users.length)})`
                  : st === "ACTIVE"
                    ? "فعال"
                    : "مسدودشده"}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Users Table / List */}
      <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {filteredUsers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            هیچ کاربری با فیلتر فعلی پیدا نشد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3.5 font-semibold">کاربر</th>
                  <th className="px-4 py-3.5 font-semibold">راه‌های تماس</th>
                  <th className="px-4 py-3.5 font-semibold">رفتار و بکاپ ابری</th>
                  <th className="px-4 py-3.5 font-semibold">دستگاه و نسخه</th>
                  <th className="px-4 py-3.5 font-semibold">وضعیت</th>
                  <th className="px-4 py-3.5 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => (
                  <tr
                    key={u.userId}
                    className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {u.displayName || "کاربر روزچین"}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400" dir="ltr">
                        {u.userId.slice(0, 14)}...
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {u.email && (
                        <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300" dir="ltr">
                          <Mail className="h-3.5 w-3.5 text-slate-400" />
                          <span>{u.email}</span>
                        </div>
                      )}
                      {u.phoneNumber && (
                        <div className="mt-1 flex items-center gap-1.5 text-slate-700 dark:text-slate-300" dir="ltr">
                          <Phone className="h-3.5 w-3.5 text-slate-400" />
                          <span>{u.phoneNumber}</span>
                        </div>
                      )}
                      {!u.email && !u.phoneNumber && (
                        <span className="text-slate-400">ثبت‌نشده</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatFaNum(u.completedTasksCount)}/{formatFaNum(u.totalTasksCount)} کار •{" "}
                        {formatFaNum(u.totalGoalsCount)} هدف
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {formatFaNum(u.sessionCount)} نشست • {formatFaNum(u.focusMinutesTotal)} دقیقه تمرکز
                      </p>
                      {u.hasCloudBackup && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          <Cloud className="h-3 w-3" />
                          بکاپ ابری ({Math.max(1, Math.round(u.cloudBackupBytes / 1024))} KB)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      <p>{u.deviceModel || "نامشخص"}</p>
                      <p className="mt-0.5 font-mono" dir="ltr">
                        {u.appVersionName ? `v${u.appVersionName} (${u.appVersionCode})` : "-"}
                      </p>
                      <p className="mt-0.5 text-[11px]">
                        {u.lastActiveAt ?? u.updatedAt ?? "-"}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          u.accountStatus === "SUSPENDED"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        }`}
                      >
                        {u.accountStatus === "SUSPENDED" ? (
                          <>
                            <Ban className="h-3 w-3" /> مسدود
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> فعال
                          </>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => setSelectedUserId(u.userId)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-emerald-100 hover:text-emerald-800 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        مدیریت و رفتار
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedUser && (
        <UserInspectorModal
          adminToken={adminToken}
          user={selectedUser}
          onClose={() => setSelectedUserId(null)}
          onRefreshData={onRefreshData}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

function UserInspectorModal({
  adminToken,
  user,
  onClose,
  onRefreshData,
  onNotify,
}: {
  adminToken: string;
  user: ManagedUserRecord;
  onClose: () => void;
  onRefreshData: () => Promise<void>;
  onNotify: (type: "success" | "error", text: string) => void;
}) {
  const [logs, setLogs] = useState<UserActivityLogItem[]>([]);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(user.accountStatus);
  const [adminNote, setAdminNote] = useState(user.adminNote);
  const [savingMod, setSavingMod] = useState(false);

  const [msgTitle, setMsgTitle] = useState("");
  const [msgBody, setMsgBody] = useState("");
  const [msgCategory, setMsgCategory] = useState<UserNotificationCategory>("INFO");
  const [sendingMsg, setSendingMsg] = useState(false);

  useEffect(() => {
    setAccountStatus(user.accountStatus);
    setAdminNote(user.adminNote);
  }, [user]);

  const loadUserLogs = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/admin/users?userId=${encodeURIComponent(user.userId)}`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
          cache: "no-store",
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        logs?: UserActivityLogItem[];
        message?: string;
      };
      if (res.ok && data.ok) {
        setLogs(data.logs ?? []);
      }
    } catch {
      // ignore transient error
    }
  }, [adminToken, user.userId]);

  useEffect(() => {
    loadUserLogs();
  }, [loadUserLogs]);

  async function handleSaveModeration() {
    setSavingMod(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          userId: user.userId,
          accountStatus,
          adminNote,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "خطا در ذخیره وضعیت کاربر.");
      }
      await onRefreshData();
      onNotify("success", "وضعیت و یادداشت کاربر ذخیره شد.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "خطا در ذخیره وضعیت کاربر."
      );
    } finally {
      setSavingMod(false);
    }
  }

  async function handleSendDirectMessage() {
    setSendingMsg(true);
    try {
      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          kind: "user",
          userId: user.userId,
          title: msgTitle,
          body: msgBody,
          category: msgCategory,
          actionLabel: "",
          actionUrl: "",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "خطا در ارسال پیام اختصاصی.");
      }
      setMsgTitle("");
      setMsgBody("");
      await onRefreshData();
      await loadUserLogs();
      onNotify("success", "اعلان اختصاصی برای کاربر ارسال شد.");
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "خطا در ارسال پیام اختصاصی."
      );
    } finally {
      setSendingMsg(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              پروفایل و رفتار: {user.displayName}
            </h3>
            <p className="mt-1 font-mono text-xs text-slate-500" dir="ltr">
              UID: {user.userId} {user.email ? `• ${user.email}` : ""}{" "}
              {user.phoneNumber ? `• ${user.phoneNumber}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary Metrics */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500">کارها (انجام‌شده / کل)</p>
            <p className="mt-1 text-base font-extrabold">
              {formatFaNum(user.completedTasksCount)} / {formatFaNum(user.totalTasksCount)}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500">اهداف تعریف‌شده</p>
            <p className="mt-1 text-base font-extrabold">{formatFaNum(user.totalGoalsCount)}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500">نشست‌ها و زمان تمرکز</p>
            <p className="mt-1 text-base font-extrabold">
              {formatFaNum(user.sessionCount)} • {formatFaNum(user.focusMinutesTotal)}د
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-950">
            <p className="text-[11px] text-slate-500">دستگاه و زبان</p>
            <p className="mt-1 truncate text-xs font-bold">
              <Smartphone className="ml-1 inline h-3.5 w-3.5" />
              {user.deviceModel || "-"} ({user.language})
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Moderation + Direct Message */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
              <h4 className="mb-3 text-sm font-bold">کنترل دسترسی و یادداشت مدیر</h4>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAccountStatus("ACTIVE")}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold ${
                    accountStatus === "ACTIVE"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  <UserCheck className="ml-1 inline h-4 w-4" />
                  فعال
                </button>
                <button
                  type="button"
                  onClick={() => setAccountStatus("SUSPENDED")}
                  className={`flex-1 rounded-xl py-2 text-xs font-bold ${
                    accountStatus === "SUSPENDED"
                      ? "bg-rose-600 text-white"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  <Ban className="ml-1 inline h-4 w-4" />
                  تعلیق / مسدود
                </button>
              </div>
              <textarea
                rows={2}
                maxLength={500}
                placeholder="یادداشت داخلی یا پیام توضیح تعلیق برای این کاربر..."
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={handleSaveModeration}
                disabled={savingMod}
                className="mt-3 w-full rounded-xl bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-emerald-600"
              >
                {savingMod ? "در حال ذخیره..." : "ذخیره وضعیت حساب کاربر"}
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
              <h4 className="mb-3 text-sm font-bold">ارسال اعلان اختصاصی به این کاربر</h4>
              <div className="space-y-2.5">
                <select
                  value={msgCategory}
                  onChange={(e) => setMsgCategory(e.target.value as UserNotificationCategory)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="INFO">اطلاع‌رسانی (INFO)</option>
                  <option value="SUPPORT">پاسخ پشتیبانی (SUPPORT)</option>
                  <option value="REWARD">هدیه / قدردانی (REWARD)</option>
                  <option value="WARNING">هشدار (WARNING)</option>
                </select>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="عنوان پیام..."
                  value={msgTitle}
                  onChange={(e) => setMsgTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                <textarea
                  rows={2}
                  maxLength={600}
                  placeholder="متن پیام اختصاصی..."
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={handleSendDirectMessage}
                  disabled={sendingMsg || !msgTitle.trim() || !msgBody.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingMsg ? "در حال ارسال..." : "ارسال فوری به کاربر"}
                </button>
              </div>
            </div>
          </div>

          {/* Behavior Activity Timeline */}
          <div className="rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
            <div className="mb-3 flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-600" />
              <h4 className="text-sm font-bold">تاریخچه رفتار و رویدادها ({formatFaNum(logs.length)})</h4>
            </div>
            {logs.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500 dark:bg-slate-950">
                هنوز رویداد رفتاری برای این کاربر ثبت نشده است.
              </p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {log.eventType}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {log.createdAt ?? "-"}
                      </span>
                    </div>
                    {(log.screenName || log.detail) && (
                      <p className="mt-1 text-slate-600 dark:text-slate-300">
                        {log.screenName ? `[${log.screenName}] ` : ""}
                        {log.detail}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
