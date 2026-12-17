import { NextRequest, NextResponse } from "next/server";
import {
  dateToMillis,
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
  pgWithTransaction,
} from "@/lib/postgres";
import {
  authenticateUserRequest,
  hashPhoneAccountId,
  isValidDocId,
  maskPhoneNumber,
  normalizeEmail,
  normalizeIranMobile,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

const ALLOWED_TASK_STATUS = new Set([
  "ACTIVE",
  "IN_PROGRESS",
  "COMPLETED",
  "ARCHIVED",
  "TRASHED",
]);
const ALLOWED_PRIORITY = new Set(["LOW", "MEDIUM", "HIGH", "URGENT"]);
const ALLOWED_GOAL_MODES = new Set(["MILESTONES", "LINKED_TASKS", "MANUAL"]);
const ALLOWED_LANGUAGES = new Set(["FA", "EN"]);
const ALLOWED_THEMES = new Set(["LIGHT", "DARK", "SYSTEM"]);
const ALLOWED_ACCENTS = new Set([
  "VIOLET",
  "MINT",
  "INDIGO",
  "TEAL",
  "CORAL",
  "AMBER",
  "ROSE",
]);

export async function GET(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "SERVER_UNCONFIGURED",
          message: "پیکربندی پایگاه‌داده سرور تکمیل نشده است.",
        },
        { status: 503 }
      );
    }

    const auth = await authenticateUserRequest(req, { checkModeration: true });
    if (!auth.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: auth.code,
          message: auth.message,
          adminNote: auth.adminNote ?? null,
        },
        { status: auth.status }
      );
    }

    const uid = auth.claims.sub;
    const [userRes, taskRes, goalRes] = await Promise.all([
      auth.userRow
        ? Promise.resolve({ rows: [auth.userRow] })
        : pgQuery("SELECT * FROM users WHERE user_id = $1 LIMIT 1", [uid]),
      pgQuery(
        "SELECT * FROM user_tasks WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 300",
        [uid]
      ),
      pgQuery(
        "SELECT * FROM user_goals WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 150",
        [uid]
      ),
    ]);

    const u = userRes.rows[0];
    const profile = u
      ? {
          userId: uid,
          displayName: String(u.display_name ?? ""),
          email: typeof u.email === "string" ? u.email : null,
          phoneNumber: typeof u.phone_number === "string" ? u.phone_number : null,
          roleTitle: typeof u.role_title === "string" ? u.role_title : null,
          bio: typeof u.bio === "string" ? u.bio : null,
          avatarColorIndex: Number(u.avatar_color_index ?? 0),
          language: String(u.language ?? "FA"),
          themeMode: String(u.theme_mode ?? "LIGHT"),
          accentPalette: String(u.accent_palette ?? "VIOLET"),
          updatedAtMillis: dateToMillis(u.updated_at as Date | string | null),
        }
      : null;

    const tasks = taskRes.rows.map((r) => ({
      id: String(r.task_id),
      title: String(r.title ?? "Task"),
      description: String(r.description ?? ""),
      status: String(r.status ?? "ACTIVE"),
      priority: String(r.priority ?? "MEDIUM"),
      dueEpochDay:
        r.due_epoch_day !== null && r.due_epoch_day !== undefined
          ? Number(r.due_epoch_day)
          : null,
      dueTimeMinutes:
        r.due_time_minutes !== null && r.due_time_minutes !== undefined
          ? Number(r.due_time_minutes)
          : null,
      goalId: typeof r.goal_id === "string" ? r.goal_id : null,
      estimatedMinutes:
        r.estimated_minutes !== null && r.estimated_minutes !== undefined
          ? Number(r.estimated_minutes)
          : null,
    }));

    const goals = goalRes.rows.map((r) => ({
      id: String(r.goal_id),
      title: String(r.title ?? "Goal"),
      description: String(r.description ?? ""),
      category: String(r.category ?? ""),
      progressMode: String(r.progress_mode ?? "MILESTONES"),
      manualProgress: Number(r.manual_progress ?? 0),
    }));

    return NextResponse.json({
      ok: true,
      profile,
      tasks,
      goals,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "SYNC_PULL_FAILED",
        message: "دریافت اطلاعات ابری ناموفق بود.",
      },
      { status: 500 }
    );
  }
}

interface IncomingProfileBody {
  displayName?: unknown;
  email?: unknown;
  phoneNumber?: unknown;
  roleTitle?: unknown;
  bio?: unknown;
  avatarColorIndex?: unknown;
  language?: unknown;
  themeMode?: unknown;
  accentPalette?: unknown;
}

interface IncomingTaskBody {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  status?: unknown;
  priority?: unknown;
  dueEpochDay?: unknown;
  dueTimeMinutes?: unknown;
  goalId?: unknown;
  estimatedMinutes?: unknown;
}

interface IncomingGoalBody {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  category?: unknown;
  progressMode?: unknown;
  manualProgress?: unknown;
}

export async function POST(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "SERVER_UNCONFIGURED",
          message: "پیکربندی پایگاه‌داده سرور تکمیل نشده است.",
        },
        { status: 503 }
      );
    }

    const config = await pgFetchPublicRemoteConfig();
    if (!config.cloudSyncEnabled) {
      return NextResponse.json(
        {
          ok: false,
          code: "SYNC_DISABLED",
          message: "همگام‌سازی ابری در حال حاضر از پنل مدیریت غیرفعال است.",
        },
        { status: 403 }
      );
    }

    const auth = await authenticateUserRequest(req, { checkModeration: true });
    if (!auth.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: auth.code,
          message: auth.message,
          adminNote: auth.adminNote ?? null,
        },
        { status: auth.status }
      );
    }

    const uid = auth.claims.sub;
    const body = (await req.json().catch(() => ({}))) as {
      profile?: IncomingProfileBody;
      tasks?: IncomingTaskBody[];
      goals?: IncomingGoalBody[];
    };

    const existingProfile = auth.userRow;
    const rawProf = body.profile ?? {};
    const displayName = String(
      rawProf.displayName ?? existingProfile?.display_name ?? "کاربر روزچین"
    )
      .trim()
      .slice(0, 80);
    const incomingEmail =
      typeof rawProf.email === "string" ? normalizeEmail(rawProf.email) : null;
    const safeEmail =
      incomingEmail ??
      (typeof existingProfile?.email === "string" ? existingProfile.email : null);

    const incomingPhone =
      typeof rawProf.phoneNumber === "string"
        ? normalizeIranMobile(rawProf.phoneNumber)
        : null;
    const safePhone =
      incomingPhone ??
      (typeof existingProfile?.phone_number === "string"
        ? existingProfile.phone_number
        : null);

    const roleTitle =
      typeof rawProf.roleTitle === "string" && rawProf.roleTitle.trim()
        ? rawProf.roleTitle.trim().slice(0, 80)
        : null;
    const bio =
      typeof rawProf.bio === "string" && rawProf.bio.trim()
        ? rawProf.bio.trim().slice(0, 300)
        : null;
    const avatarColorIndex = Math.min(
      Math.max(Math.trunc(Number(rawProf.avatarColorIndex ?? 0) || 0), 0),
      10
    );
    const rawLang = String(rawProf.language ?? "FA");
    const language = ALLOWED_LANGUAGES.has(rawLang) ? rawLang : "FA";
    const rawTheme = String(rawProf.themeMode ?? "LIGHT");
    const themeMode = ALLOWED_THEMES.has(rawTheme) ? rawTheme : "LIGHT";
    const rawAccent = String(rawProf.accentPalette ?? "VIOLET");
    const accentPalette = ALLOWED_ACCENTS.has(rawAccent) ? rawAccent : "VIOLET";

    const incomingTasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 250) : [];
    const incomingGoals = Array.isArray(body.goals) ? body.goals.slice(0, 100) : [];

    const validTasks = incomingTasks
      .map((t) => ({ ...t, cleanId: String(t.id ?? "").trim() }))
      .filter((t) => isValidDocId(t.cleanId));
    const validGoals = incomingGoals
      .map((g) => ({ ...g, cleanId: String(g.id ?? "").trim() }))
      .filter((g) => isValidDocId(g.cleanId));

    await pgWithTransaction(async (client) => {
      await client.query(
        `INSERT INTO users (
           user_id, display_name, email, phone_number, role_title, bio,
           avatar_color_index, language, theme_mode, accent_palette,
           account_status, session_count, last_active_at, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',1,NOW(),NOW(),NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           email = COALESCE(EXCLUDED.email, users.email),
           phone_number = COALESCE(EXCLUDED.phone_number, users.phone_number),
           role_title = EXCLUDED.role_title,
           bio = EXCLUDED.bio,
           avatar_color_index = EXCLUDED.avatar_color_index,
           language = EXCLUDED.language,
           theme_mode = EXCLUDED.theme_mode,
           accent_palette = EXCLUDED.accent_palette,
           last_active_at = NOW(),
           updated_at = NOW()`,
        [
          uid,
          displayName,
          safeEmail,
          safePhone,
          roleTitle,
          bio,
          avatarColorIndex,
          language,
          themeMode,
          accentPalette,
        ]
      );

      if (safePhone) {
        const pHash = hashPhoneAccountId(safePhone);
        await client.query(
          `UPDATE phone_accounts SET
             phone_masked = $1,
             display_name = $2,
             role_title = $3,
             bio = $4,
             avatar_color_index = $5,
             language = $6,
             theme_mode = $7,
             accent_palette = $8,
             linked_uid = $9,
             linked_email = COALESCE($10, linked_email),
             updated_at = NOW()
           WHERE phone_hash = $11`,
          [
            maskPhoneNumber(safePhone),
            displayName,
            roleTitle,
            bio,
            avatarColorIndex,
            language,
            themeMode,
            accentPalette,
            uid,
            safeEmail,
            pHash,
          ]
        );
      }

      await client.query("DELETE FROM user_tasks WHERE user_id = $1", [uid]);
      for (const rawTask of validTasks) {
        const title = String(rawTask.title ?? "").trim().slice(0, 200) || "Task";
        const description = String(rawTask.description ?? "").slice(0, 2000);
        const rawStatus = String(rawTask.status ?? "ACTIVE");
        const status = ALLOWED_TASK_STATUS.has(rawStatus) ? rawStatus : "ACTIVE";
        const rawPriority = String(rawTask.priority ?? "MEDIUM");
        const priority = ALLOWED_PRIORITY.has(rawPriority) ? rawPriority : "MEDIUM";
        const dueEpochDay =
          typeof rawTask.dueEpochDay === "number" && Number.isFinite(rawTask.dueEpochDay)
            ? Math.trunc(rawTask.dueEpochDay)
            : null;
        const dueTimeMinutes =
          typeof rawTask.dueTimeMinutes === "number" &&
          Number.isFinite(rawTask.dueTimeMinutes)
            ? Math.min(Math.max(Math.trunc(rawTask.dueTimeMinutes), 0), 1439)
            : null;
        const goalId =
          typeof rawTask.goalId === "string" && rawTask.goalId.trim()
            ? rawTask.goalId.trim().slice(0, 128)
            : null;
        const estimatedMinutes =
          typeof rawTask.estimatedMinutes === "number" &&
          Number.isFinite(rawTask.estimatedMinutes)
            ? Math.min(Math.max(Math.trunc(rawTask.estimatedMinutes), 1), 1440)
            : null;

        await client.query(
          `INSERT INTO user_tasks (
             user_id, task_id, title, description, status, priority,
             due_epoch_day, due_time_minutes, goal_id, estimated_minutes,
             created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW())`,
          [
            uid,
            rawTask.cleanId,
            title,
            description,
            status,
            priority,
            dueEpochDay,
            dueTimeMinutes,
            goalId,
            estimatedMinutes,
          ]
        );
      }

      await client.query("DELETE FROM user_goals WHERE user_id = $1", [uid]);
      for (const rawGoal of validGoals) {
        const title = String(rawGoal.title ?? "").trim().slice(0, 160) || "Goal";
        const description = String(rawGoal.description ?? "").slice(0, 1000);
        const category = String(rawGoal.category ?? "").slice(0, 80);
        const rawMode = String(rawGoal.progressMode ?? "MILESTONES");
        const progressMode = ALLOWED_GOAL_MODES.has(rawMode) ? rawMode : "MILESTONES";
        const manualProgress = Math.min(
          Math.max(Number(rawGoal.manualProgress ?? 0) || 0, 0),
          1
        );

        await client.query(
          `INSERT INTO user_goals (
             user_id, goal_id, title, description, category, progress_mode, manual_progress,
             created_at, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),NOW())`,
          [
            uid,
            rawGoal.cleanId,
            title,
            description,
            category,
            progressMode,
            manualProgress,
          ]
        );
      }
    });

    return NextResponse.json({
      ok: true,
      syncedCount: validTasks.length + validGoals.length,
      syncedAtMillis: Date.now(),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "SYNC_PUSH_FAILED",
        message: "ارسال اطلاعات به سرور ناموفق بود.",
      },
      { status: 500 }
    );
  }
}
