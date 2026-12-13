import crypto from "node:crypto";
import { FIRESTORE_DATABASE_ID, PROJECT_ID } from "@/lib/firebase";
import { CONFIG_COLLECTION, CONFIG_DOCUMENT_ID, DEFAULT_REMOTE_CONFIG, RemoteAppConfig } from "@/lib/remoteConfig";

export interface FsTimestamp {
  __type: "timestamp";
  iso: string;
}

export function fsTimestamp(dateOrMs: Date | number = Date.now()): FsTimestamp {
  const date = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  return { __type: "timestamp", iso: date.toISOString() };
}

export function isFsTimestamp(v: unknown): v is FsTimestamp {
  return (
    typeof v === "object" &&
    v !== null &&
    (v as FsTimestamp).__type === "timestamp" &&
    typeof (v as FsTimestamp).iso === "string"
  );
}

export interface FsValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FsValue[] };
  mapValue?: { fields?: Record<string, FsValue> };
}

export interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
  createTime?: string;
  updateTime?: string;
}

interface ServiceAccountCreds {
  clientEmail: string;
  privateKey: string;
}

function loadServiceAccountCreds(): ServiceAccountCreds | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const text = rawJson.startsWith("{")
        ? rawJson
        : Buffer.from(rawJson, "base64").toString("utf8");
      const parsed = JSON.parse(text) as {
        client_email?: unknown;
        private_key?: unknown;
      };
      const clientEmail =
        typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
      const privateKey =
        typeof parsed.private_key === "string"
          ? parsed.private_key.replace(/\\n/g, "\n").trim()
          : "";
      if (clientEmail && privateKey.includes("PRIVATE KEY")) {
        return { clientEmail, privateKey };
      }
    } catch {
      // Ignore malformed JSON and fall through to individual env vars
    }
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || "";
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "")
    .replace(/\\n/g, "\n")
    .trim();

  if (clientEmail && privateKey.includes("PRIVATE KEY")) {
    return { clientEmail, privateKey };
  }

  return null;
}

export function isServerPersistenceConfigured(): boolean {
  return loadServiceAccountCreds() !== null;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
  clientEmail: string;
}

const g = globalThis as unknown as {
  __roozchinGoogleAccessToken?: CachedAccessToken;
};

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export async function getServerFirestoreAccessToken(): Promise<string | null> {
  const creds = loadServiceAccountCreds();
  if (!creds) return null;

  const cached = g.__roozchinGoogleAccessToken;
  if (
    cached &&
    cached.clientEmail === creds.clientEmail &&
    cached.expiresAtMs - 60_000 > Date.now()
  ) {
    return cached.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const sig = base64Url(signer.sign(creds.privateKey));
  const assertion = `${unsigned}.${sig}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    cache: "no-store",
  });

  if (!tokenRes.ok) {
    return null;
  }

  const json = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) return null;

  const ttlMs = Math.max(300, Number(json.expires_in ?? 3600)) * 1000;
  g.__roozchinGoogleAccessToken = {
    token: json.access_token,
    expiresAtMs: Date.now() + ttlMs,
    clientEmail: creds.clientEmail,
  };
  return json.access_token;
}

export function getDbRoot(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}`;
}

function encodeDocPath(docPath: string): string {
  return docPath
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (isFsTimestamp(val)) {
    return { timestampValue: val.iso };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof val === "boolean") {
    return { booleanValue: val };
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { integerValue: "0" };
    if (Number.isInteger(val)) return { integerValue: String(Math.trunc(val)) };
    return { doubleValue: val };
  }
  if (typeof val === "string") {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFsValue(item)) } };
  }
  if (typeof val === "object") {
    return { mapValue: { fields: toFsFields(val as Record<string, unknown>) } };
  }
  return { stringValue: String(val) };
}

export function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFsValue(v);
  }
  return fields;
}

export function fromFsValue(val?: FsValue): unknown {
  if (!val) return undefined;
  if ("nullValue" in val && val.nullValue === null) return null;
  if (typeof val.booleanValue === "boolean") return val.booleanValue;
  if (val.integerValue !== undefined) {
    const parsed = Number(val.integerValue);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val.doubleValue === "number") return val.doubleValue;
  if (typeof val.timestampValue === "string") return val.timestampValue;
  if (typeof val.stringValue === "string") return val.stringValue;
  if (val.arrayValue) {
    return (val.arrayValue.values ?? []).map((item) => fromFsValue(item));
  }
  if (val.mapValue) {
    return fromFsFields(val.mapValue.fields);
  }
  return undefined;
}

export function fromFsFields(
  fields?: Record<string, FsValue>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

export function docIdFromFsName(name?: string): string {
  if (!name) return "";
  const idx = name.lastIndexOf("/");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

export function timestampIsoToMillis(iso: unknown): number {
  if (typeof iso !== "string" || !iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export async function fsGetDoc(
  docPath: string,
  options: { allowPublic?: boolean } = {}
): Promise<{ id: string; data: Record<string, unknown>; raw: FsDocument } | null> {
  const token = await getServerFirestoreAccessToken();
  if (!token && !options.allowPublic) {
    throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${getDbRoot()}/documents/${encodeDocPath(docPath)}`, {
    method: "GET",
    headers,
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`FS_GET_ERROR_${res.status}:${errText.slice(0, 120)}`);
  }
  const docJson = (await res.json()) as FsDocument;
  return {
    id: docIdFromFsName(docJson.name),
    data: fromFsFields(docJson.fields),
    raw: docJson,
  };
}

export async function fsSetDoc(
  docPath: string,
  data: Record<string, unknown>
): Promise<void> {
  const token = await getServerFirestoreAccessToken();
  if (!token) throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");

  const res = await fetch(`${getDbRoot()}/documents/${encodeDocPath(docPath)}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: toFsFields(data) }),
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`FS_SET_ERROR_${res.status}:${errText.slice(0, 160)}`);
  }
}

export async function fsPatchDoc(
  docPath: string,
  data: Record<string, unknown>,
  updateMaskFields?: string[]
): Promise<void> {
  const token = await getServerFirestoreAccessToken();
  if (!token) throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");

  const keys = updateMaskFields ?? Object.keys(data).filter((k) => data[k] !== undefined);
  const query = new URLSearchParams();
  for (const k of keys) {
    query.append("updateMask.fieldPaths", k);
  }

  const url = `${getDbRoot()}/documents/${encodeDocPath(docPath)}?${query.toString()}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: toFsFields(data) }),
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`FS_PATCH_ERROR_${res.status}:${errText.slice(0, 160)}`);
  }
}

export async function fsDeleteDoc(docPath: string): Promise<void> {
  const token = await getServerFirestoreAccessToken();
  if (!token) throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");

  const res = await fetch(`${getDbRoot()}/documents/${encodeDocPath(docPath)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (res.status === 404) return;
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`FS_DELETE_ERROR_${res.status}:${errText.slice(0, 120)}`);
  }
}

export async function fsListCollection(
  collectionPath: string,
  pageSize = 200
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const token = await getServerFirestoreAccessToken();
  if (!token) throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");

  const res = await fetch(
    `${getDbRoot()}/documents/${encodeDocPath(collectionPath)}?pageSize=${Math.min(
      Math.max(1, pageSize),
      300
    )}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );
  if (res.status === 404) return [];
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`FS_LIST_ERROR_${res.status}:${errText.slice(0, 120)}`);
  }
  const json = (await res.json()) as { documents?: FsDocument[] };
  return (json.documents ?? []).map((d) => ({
    id: docIdFromFsName(d.name),
    data: fromFsFields(d.fields),
  }));
}

export async function fsFindUsersByField(
  fieldPath: string,
  value: string,
  limit = 5
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const token = await getServerFirestoreAccessToken();
  if (!token) throw new Error("SERVER_PERSISTENCE_UNCONFIGURED");

  const res = await fetch(`${getDbRoot()}/documents:runQuery`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "users" }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: { stringValue: value },
          },
        },
        limit,
      },
    }),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const rows = (await res.json().catch(() => [])) as Array<{
    document?: FsDocument;
  }>;
  return rows
    .map((r) => r.document)
    .filter((d): d is FsDocument => Boolean(d?.fields))
    .map((d) => ({
      id: docIdFromFsName(d.name),
      data: fromFsFields(d.fields),
    }));
}

export async function fsFetchPublicRemoteConfig(): Promise<RemoteAppConfig> {
  try {
    const snap = await fsGetDoc(`${CONFIG_COLLECTION}/${CONFIG_DOCUMENT_ID}`, {
      allowPublic: true,
    });
    if (!snap) return { ...DEFAULT_REMOTE_CONFIG };
    const d = snap.data;
    return {
      googleSignInEnabled: Boolean(
        d.googleSignInEnabled ?? DEFAULT_REMOTE_CONFIG.googleSignInEnabled
      ),
      emailAuthEnabled: Boolean(
        d.emailAuthEnabled ?? DEFAULT_REMOTE_CONFIG.emailAuthEnabled
      ),
      phoneOtpEnabled: Boolean(
        d.phoneOtpEnabled ?? DEFAULT_REMOTE_CONFIG.phoneOtpEnabled
      ),
      smsTemplateId: Number(
        d.smsTemplateId ?? DEFAULT_REMOTE_CONFIG.smsTemplateId
      ),
      smsTemplateName: String(
        d.smsTemplateName ?? DEFAULT_REMOTE_CONFIG.smsTemplateName
      ),
      smsOtpParamName: String(
        d.smsOtpParamName ?? DEFAULT_REMOTE_CONFIG.smsOtpParamName
      ),
      smsOtpLength: Number(d.smsOtpLength ?? DEFAULT_REMOTE_CONFIG.smsOtpLength),
      smsOtpExpirySeconds: Number(
        d.smsOtpExpirySeconds ?? DEFAULT_REMOTE_CONFIG.smsOtpExpirySeconds
      ),
      smsResendCooldownSeconds: Number(
        d.smsResendCooldownSeconds ??
          DEFAULT_REMOTE_CONFIG.smsResendCooldownSeconds
      ),
      smsMaxAttempts: Number(
        d.smsMaxAttempts ?? DEFAULT_REMOTE_CONFIG.smsMaxAttempts
      ),
      smsGatewayUrl: String(
        d.smsGatewayUrl ?? DEFAULT_REMOTE_CONFIG.smsGatewayUrl
      ),
      smsDisabledMessage: String(d.smsDisabledMessage ?? ""),
      cloudSyncEnabled: Boolean(
        d.cloudSyncEnabled ?? DEFAULT_REMOTE_CONFIG.cloudSyncEnabled
      ),
      driveBackupEnabled: Boolean(
        d.driveBackupEnabled ?? DEFAULT_REMOTE_CONFIG.driveBackupEnabled
      ),
      maintenanceMode: Boolean(
        d.maintenanceMode ?? DEFAULT_REMOTE_CONFIG.maintenanceMode
      ),
      announcementText: String(d.announcementText ?? ""),
      minVersionCode: Number(
        d.minVersionCode ?? DEFAULT_REMOTE_CONFIG.minVersionCode
      ),
      forceUpdateEnabled: Boolean(
        d.forceUpdateEnabled ?? DEFAULT_REMOTE_CONFIG.forceUpdateEnabled
      ),
      updateDownloadUrl: String(d.updateDownloadUrl ?? ""),
      bannersEnabled: Boolean(
        d.bannersEnabled ?? DEFAULT_REMOTE_CONFIG.bannersEnabled
      ),
      notificationsEnabled: Boolean(
        d.notificationsEnabled ?? DEFAULT_REMOTE_CONFIG.notificationsEnabled
      ),
      telemetryEnabled: Boolean(
        d.telemetryEnabled ?? DEFAULT_REMOTE_CONFIG.telemetryEnabled
      ),
      updatedBy: String(d.updatedBy ?? ""),
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : null,
    };
  } catch {
    return { ...DEFAULT_REMOTE_CONFIG };
  }
}

export async function getServerSmsApiKey(): Promise<string> {
  const fromEnv = process.env.SMS_IR_API_KEY?.trim() || "";
  if (fromEnv) return fromEnv;

  if (!isServerPersistenceConfigured()) return "";
  try {
    const vaultDoc = await fsGetDoc("admin_vault/sms_secrets");
    return String(vaultDoc?.data.smsApiKey ?? "").trim();
  } catch {
    return "";
  }
}

export async function getAllowedGoogleClientIds(): Promise<string[]> {
  const defaults = [
    "1074403246094-cq8ucq0jve31s4bml1ikva4gae7plo5v.apps.googleusercontent.com",
  ];
  const envIds = (process.env.GOOGLE_OAUTH_CLIENT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const ids = new Set<string>([...defaults, ...envIds]);
  if (isServerPersistenceConfigured()) {
    try {
      const vault = await fsGetDoc("admin_vault/sms_secrets");
      const customId = String(vault?.data.firebaseWebClientId ?? "").trim();
      if (customId.endsWith(".apps.googleusercontent.com")) {
        ids.add(customId);
      }
    } catch {
      // Ignore vault read error
    }
  }
  return Array.from(ids);
}
