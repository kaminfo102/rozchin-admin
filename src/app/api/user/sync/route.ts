import { NextRequest, NextResponse } from "next/server";
import {
  fsDeleteDoc,
  fsFetchPublicRemoteConfig,
  fsGetDoc,
  fsListCollection,
  fsPatchDoc,
  fsSetDoc,
  fsTimestamp,
  isServerPersistenceConfigured,
  timestampIsoToMillis,
} from "@/lib/firestoreServer";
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
    if (!isServerPersistenceConfigured()) {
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
    const [userSnap, taskDocs, goalDocs] = await Promise.all([
      auth.userDoc ? Promise.resolve({ id: uid, data: auth.userDoc }) : fsGetDoc(`users/${uid}`),
      fsListCollection(`users/${uid}/tasks`, 300),
      fsListCollection(`users/${uid}/goals`, 150),
    ]);

    const profile = userSnap
      ? {
          userId: uid,
          displayName: String(userSnap.data.displayName ?? ""),
          email:
            typeof userSnap.data.email === "string" ? userSnap.data.email : null,
          phoneNumber:
            typeof userSnap.data.phoneNumber === "string"
              ? userSnap.data.phoneNumber
              : null,
          roleTitle:
            typeof userSnap.data.roleTitle === "string"
              ? userSnap.data.roleTitle
              : null,
          bio: typeof userSnap.data.bio === "string" ? userSnap.data.bio : null,
          avatarColorIndex: Number(userSnap.data.avatarColorIndex ?? 0),
          language: String(userSnap.data.language ?? "FA"),
          themeMode: String(userSnap.data.themeMode ?? "LIGHT"),
          accentPalette: String(userSnap.data.accentPalette ?? "MINT"),
          updatedAtMillis: timestampIsoToMillis(userSnap.data.updatedAt),
        }
      : null;

    const tasks = taskDocs.map((d) => ({
      id: d.id,
      title: String(d.data.title ?? "Task"),
      description: String(d.data.description ?? ""),
      status: String(d.data.status ?? "ACTIVE"),
      priority: String(d.data.priority ?? "MEDIUM"),
      dueEpochDay:
        typeof d.data.dueEpochDay === "number" ? d.data.dueEpochDay : null,
      dueTimeMinutes:
        typeof d.data.dueTimeMinutes === "number"
          ? d.data.dueTimeMinutes
          : null,
      goalId: typeof d.data.goalId === "string" ? d.data.goalId : null,
      estimatedMinutes:
        typeof d.data.estimatedMinutes === "number"
          ? d.data.estimatedMinutes
          : null,
    }));

    const goals = goalDocs.map((d) => ({
      id: d.id,
      title: String(d.data.title ?? "Goal"),
      description: String(d.data.description ?? ""),
      category: String(d.data.category ?? ""),
      progressMode: String(d.data.progressMode ?? "MILESTONES"),
      manualProgress: Number(d.data.manualProgress ?? 0),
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
    if (!isServerPersistenceConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "SERVER_UNCONFIGURED",
          message: "پیکربندی پایگاه‌داده سرور تکمیل نشده است.",
        },
        { status: 503 }
      );
    }

    const config = await fsFetchPublicRemoteConfig();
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

    const nowTs = fsTimestamp();
    const existingProfile = auth.userDoc ?? (await fsGetDoc(`users/${uid}`))?.data ?? null;

    const rawProf = body.profile ?? {};
    const displayName = String(
      rawProf.displayName ?? existingProfile?.displayName ?? "کاربر روزچین"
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
      (typeof existingProfile?.phoneNumber === "string"
        ? existingProfile.phoneNumber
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
    const rawAccent = String(rawProf.accentPalette ?? "MINT");
    const accentPalette = ALLOWED_ACCENTS.has(rawAccent) ? rawAccent : "MINT";

    if (existingProfile) {
      await fsPatchDoc(
        `users/${uid}`,
        {
          displayName,
          email: safeEmail,
          phoneNumber: safePhone,
          roleTitle,
          bio,
          avatarColorIndex,
          language,
          themeMode,
          accentPalette,
          lastActiveAt: nowTs,
          updatedAt: nowTs,
        },
        [
          "displayName",
          "email",
          "phoneNumber",
          "roleTitle",
          "bio",
          "avatarColorIndex",
          "language",
          "themeMode",
          "accentPalette",
          "lastActiveAt",
          "updatedAt",
        ]
      );
    } else {
      await fsSetDoc(`users/${uid}`, {
        userId: uid,
        displayName,
        email: safeEmail,
        phoneNumber: safePhone,
        roleTitle,
        bio,
        avatarColorIndex,
        language,
        themeMode,
        accentPalette,
        accountStatus: "ACTIVE",
        sessionCount: 1,
        lastActiveAt: nowTs,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    if (safePhone) {
      const pHash = hashPhoneAccountId(safePhone);
      const pSnap = await fsGetDoc(`phone_accounts/${pHash}`).catch(() => null);
      if (pSnap) {
        await fsPatchDoc(
          `phone_accounts/${pHash}`,
          {
            phoneMasked: maskPhoneNumber(safePhone),
            displayName,
            roleTitle,
            bio,
            avatarColorIndex,
            language,
            themeMode,
            accentPalette,
            linkedUid: uid,
            ...(safeEmail ? { linkedEmail: safeEmail } : {}),
            updatedAt: nowTs,
          },
          [
            "phoneMasked",
            "displayName",
            "roleTitle",
            "bio",
            "avatarColorIndex",
            "language",
            "themeMode",
            "accentPalette",
            "linkedUid",
            ...(safeEmail ? ["linkedEmail"] : []),
            "updatedAt",
          ]
        ).catch(() => undefined);
      }
    }

    const incomingTasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 250) : [];
    const incomingGoals = Array.isArray(body.goals) ? body.goals.slice(0, 100) : [];

    const [existingTasks, existingGoals] = await Promise.all([
      fsListCollection(`users/${uid}/tasks`, 300),
      fsListCollection(`users/${uid}/goals`, 150),
    ]);
    const existingTaskMap = new Map(existingTasks.map((t) => [t.id, t.data]));
    const existingGoalMap = new Map(existingGoals.map((g) => [g.id, g.data]));

    const keptTaskIds = new Set<string>();
    const keptGoalIds = new Set<string>();

    const ops: Array<Promise<void>> = [];

    for (const rawTask of incomingTasks) {
      const id = String(rawTask.id ?? "").trim();
      if (!isValidDocId(id)) continue;
      keptTaskIds.add(id);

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

      const prev = existingTaskMap.get(id);
      if (prev) {
        ops.push(
          fsPatchDoc(
            `users/${uid}/tasks/${id}`,
            {
              title,
              description,
              status,
              priority,
              dueEpochDay,
              dueTimeMinutes,
              goalId,
              estimatedMinutes,
              updatedAt: nowTs,
            },
            [
              "title",
              "description",
              "status",
              "priority",
              "dueEpochDay",
              "dueTimeMinutes",
              "goalId",
              "estimatedMinutes",
              "updatedAt",
            ]
          )
        );
      } else {
        ops.push(
          fsSetDoc(`users/${uid}/tasks/${id}`, {
            userId: uid,
            title,
            description,
            status,
            priority,
            dueEpochDay,
            dueTimeMinutes,
            goalId,
            estimatedMinutes,
            createdAt: nowTs,
            updatedAt: nowTs,
          })
        );
      }
    }

    for (const rawGoal of incomingGoals) {
      const id = String(rawGoal.id ?? "").trim();
      if (!isValidDocId(id)) continue;
      keptGoalIds.add(id);

      const title = String(rawGoal.title ?? "").trim().slice(0, 160) || "Goal";
      const description = String(rawGoal.description ?? "").slice(0, 1000);
      const category = String(rawGoal.category ?? "").slice(0, 80);
      const rawMode = String(rawGoal.progressMode ?? "MILESTONES");
      const progressMode = ALLOWED_GOAL_MODES.has(rawMode) ? rawMode : "MILESTONES";
      const manualProgress = Math.min(
        Math.max(Number(rawGoal.manualProgress ?? 0) || 0, 0),
        1
      );

      const prev = existingGoalMap.get(id);
      if (prev) {
        ops.push(
          fsPatchDoc(
            `users/${uid}/goals/${id}`,
            {
              title,
              description,
              category,
              progressMode,
              manualProgress,
              updatedAt: nowTs,
            },
            [
              "title",
              "description",
              "category",
              "progressMode",
              "manualProgress",
              "updatedAt",
            ]
          )
        );
      } else {
        ops.push(
          fsSetDoc(`users/${uid}/goals/${id}`, {
            userId: uid,
            title,
            description,
            category,
            progressMode,
            manualProgress,
            createdAt: nowTs,
            updatedAt: nowTs,
          })
        );
      }
    }

    for (const existingTask of existingTasks) {
      if (!keptTaskIds.has(existingTask.id)) {
        ops.push(fsDeleteDoc(`users/${uid}/tasks/${existingTask.id}`));
      }
    }

    for (const existingGoal of existingGoals) {
      if (!keptGoalIds.has(existingGoal.id)) {
        ops.push(fsDeleteDoc(`users/${uid}/goals/${existingGoal.id}`));
      }
    }

    // Run writes in controlled batches of 15
    for (let i = 0; i < ops.length; i += 15) {
      await Promise.all(ops.slice(i, i + 15));
    }

    return NextResponse.json({
      ok: true,
      syncedCount: keptTaskIds.size + keptGoalIds.size,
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
