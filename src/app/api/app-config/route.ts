import { NextResponse } from "next/server";
import {
  CONFIG_COLLECTION,
  CONFIG_DOCUMENT_ID,
  DEFAULT_REMOTE_CONFIG,
  RemoteAppConfig,
} from "@/lib/remoteConfig";
import { FIRESTORE_DATABASE_ID, PROJECT_ID } from "@/lib/firebase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function getString(
  fields: Record<string, FirestoreValue> | undefined,
  key: string,
  fallback = ""
): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === "string" ? val : fallback;
}

function getBoolean(
  fields: Record<string, FirestoreValue> | undefined,
  key: string,
  fallback: boolean
): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === "boolean" ? val : fallback;
}

function getNumber(
  fields: Record<string, FirestoreValue> | undefined,
  key: string,
  fallback: number
): number {
  const raw = fields?.[key];
  if (!raw) return fallback;
  if (raw.integerValue !== undefined) {
    const parsed = Number(raw.integerValue);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  if (typeof raw.doubleValue === "number" && Number.isFinite(raw.doubleValue)) {
    return raw.doubleValue;
  }
  return fallback;
}

function getTimestampMillis(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): number {
  const ts = fields?.[key]?.timestampValue;
  if (!ts) return 0;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : 0;
}

function docIdFromName(name?: string): string {
  if (!name) return "";
  const idx = name.lastIndexOf("/");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function mapPublicConfig(fields?: Record<string, FirestoreValue>): RemoteAppConfig & {
  updatedAtMillis: number;
} {
  const updatedAtMs = getTimestampMillis(fields, "updatedAt");
  return {
    googleSignInEnabled: getBoolean(
      fields,
      "googleSignInEnabled",
      DEFAULT_REMOTE_CONFIG.googleSignInEnabled
    ),
    emailAuthEnabled: getBoolean(
      fields,
      "emailAuthEnabled",
      DEFAULT_REMOTE_CONFIG.emailAuthEnabled
    ),
    phoneOtpEnabled: getBoolean(
      fields,
      "phoneOtpEnabled",
      DEFAULT_REMOTE_CONFIG.phoneOtpEnabled
    ),
    smsTemplateId: Math.trunc(
      getNumber(fields, "smsTemplateId", DEFAULT_REMOTE_CONFIG.smsTemplateId)
    ),
    smsTemplateName: getString(
      fields,
      "smsTemplateName",
      DEFAULT_REMOTE_CONFIG.smsTemplateName
    ),
    smsOtpParamName: getString(
      fields,
      "smsOtpParamName",
      DEFAULT_REMOTE_CONFIG.smsOtpParamName
    ),
    smsOtpLength: Math.trunc(
      getNumber(fields, "smsOtpLength", DEFAULT_REMOTE_CONFIG.smsOtpLength)
    ),
    smsOtpExpirySeconds: Math.trunc(
      getNumber(
        fields,
        "smsOtpExpirySeconds",
        DEFAULT_REMOTE_CONFIG.smsOtpExpirySeconds
      )
    ),
    smsResendCooldownSeconds: Math.trunc(
      getNumber(
        fields,
        "smsResendCooldownSeconds",
        DEFAULT_REMOTE_CONFIG.smsResendCooldownSeconds
      )
    ),
    smsMaxAttempts: Math.trunc(
      getNumber(fields, "smsMaxAttempts", DEFAULT_REMOTE_CONFIG.smsMaxAttempts)
    ),
    smsGatewayUrl: getString(
      fields,
      "smsGatewayUrl",
      DEFAULT_REMOTE_CONFIG.smsGatewayUrl
    ),
    smsDisabledMessage: getString(fields, "smsDisabledMessage", ""),
    cloudSyncEnabled: getBoolean(
      fields,
      "cloudSyncEnabled",
      DEFAULT_REMOTE_CONFIG.cloudSyncEnabled
    ),
    driveBackupEnabled: getBoolean(
      fields,
      "driveBackupEnabled",
      DEFAULT_REMOTE_CONFIG.driveBackupEnabled
    ),
    maintenanceMode: getBoolean(
      fields,
      "maintenanceMode",
      DEFAULT_REMOTE_CONFIG.maintenanceMode
    ),
    announcementText: getString(fields, "announcementText", ""),
    minVersionCode: Math.trunc(
      getNumber(fields, "minVersionCode", DEFAULT_REMOTE_CONFIG.minVersionCode)
    ),
    forceUpdateEnabled: getBoolean(
      fields,
      "forceUpdateEnabled",
      DEFAULT_REMOTE_CONFIG.forceUpdateEnabled
    ),
    updateDownloadUrl: getString(fields, "updateDownloadUrl", ""),
    bannersEnabled: getBoolean(
      fields,
      "bannersEnabled",
      DEFAULT_REMOTE_CONFIG.bannersEnabled
    ),
    notificationsEnabled: getBoolean(
      fields,
      "notificationsEnabled",
      DEFAULT_REMOTE_CONFIG.notificationsEnabled
    ),
    telemetryEnabled: getBoolean(
      fields,
      "telemetryEnabled",
      DEFAULT_REMOTE_CONFIG.telemetryEnabled
    ),
    updatedBy: getString(fields, "updatedBy", ""),
    updatedAt: fields?.updatedAt?.timestampValue ?? null,
    updatedAtMillis: updatedAtMs,
  };
}

async function queryActivePublicCollection(
  dbRoot: string,
  collectionId: string
): Promise<FirestoreDocument[]> {
  const res = await fetch(`${dbRoot}/documents:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: "active" },
            op: "EQUAL",
            value: { booleanValue: true },
          },
        },
        limit: 40,
      },
    }),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const rows = (await res.json().catch(() => [])) as Array<{
    document?: FirestoreDocument;
  }>;
  return rows
    .map((r) => r.document)
    .filter((d): d is FirestoreDocument => Boolean(d?.fields));
}

/**
 * Public read-only live configuration endpoint consumed by the Android app (`rozchin-admin.vercel.app/api/app-config`).
 * Only reads public collections permitted by Firestore security rules (never touches `admin_vault` or `users`).
 */
export async function GET() {
  const dbRoot = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}`;

  try {
    const configUrl = `${dbRoot}/documents/${encodeURIComponent(
      CONFIG_COLLECTION
    )}/${encodeURIComponent(CONFIG_DOCUMENT_ID)}`;

    const [configRes, broadcastDocs, bannerDocs] = await Promise.all([
      fetch(configUrl, { cache: "no-store" }),
      queryActivePublicCollection(dbRoot, "broadcast_notifications"),
      queryActivePublicCollection(dbRoot, "promo_banners"),
    ]);

    let configExists = false;
    let configFields: Record<string, FirestoreValue> | undefined;
    if (configRes.ok) {
      const docJson = (await configRes.json()) as FirestoreDocument;
      configExists = Boolean(docJson.fields);
      configFields = docJson.fields;
    }

    const config = mapPublicConfig(configFields);

    const broadcasts = broadcastDocs
      .map((doc) => {
        const f = doc.fields;
        return {
          id: docIdFromName(doc.name),
          title: getString(f, "title"),
          body: getString(f, "body"),
          category: getString(f, "category", "INFO"),
          actionLabel: getString(f, "actionLabel"),
          actionUrl: getString(f, "actionUrl"),
          targetLang: getString(f, "targetLang", "ALL"),
          active: getBoolean(f, "active", true),
          pinned: getBoolean(f, "pinned", false),
          createdBy: getString(f, "createdBy"),
          createdAtMillis: getTimestampMillis(f, "createdAt"),
        };
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAtMillis - a.createdAtMillis;
      });

    const banners = bannerDocs
      .map((doc) => {
        const f = doc.fields;
        return {
          id: docIdFromName(doc.name),
          title: getString(f, "title"),
          subtitle: getString(f, "subtitle"),
          badgeText: getString(f, "badgeText"),
          ctaText: getString(f, "ctaText"),
          actionType: getString(f, "actionType", "NONE"),
          actionValue: getString(f, "actionValue"),
          imageUrl: getString(f, "imageUrl"),
          placement: getString(f, "placement", "TODAY_TOP"),
          styleVariant: getString(f, "styleVariant", "CARD_GRADIENT"),
          accentHex: getString(f, "accentHex", "#059669"),
          priority: Math.trunc(getNumber(f, "priority", 0)),
          targetLang: getString(f, "targetLang", "ALL"),
          dismissible: getBoolean(f, "dismissible", true),
          active: getBoolean(f, "active", true),
          startsAtMillis: Math.trunc(getNumber(f, "startsAtMillis", 0)),
          endsAtMillis: Math.trunc(getNumber(f, "endsAtMillis", 0)),
          impressionCount: Math.trunc(getNumber(f, "impressionCount", 0)),
          clickCount: Math.trunc(getNumber(f, "clickCount", 0)),
          createdBy: getString(f, "createdBy"),
        };
      })
      .sort((a, b) => b.priority - a.priority);

    return NextResponse.json(
      {
        ok: true,
        configExists,
        fetchedAtMillis: Date.now(),
        config,
        broadcasts,
        banners,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        configExists: false,
        fetchedAtMillis: Date.now(),
        config: { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0 },
        broadcasts: [],
        banners: [],
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  }
}
