import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { isPostgresConfigured, pgQuery } from "@/lib/postgres";

export type AuthProviderType = "PHONE" | "EMAIL";

export interface SessionJwtPayload {
  sub: string;
  provider: AuthProviderType;
  email?: string;
  phone?: string;
  iat: number;
  exp: number;
}

export interface IncomingProfilePrefs {
  displayName?: string;
  roleTitle?: string;
  bio?: string;
  avatarColorIndex?: number;
  language?: string;
  themeMode?: string;
  accentPalette?: string;
}

export interface PublicUserDto {
  userId: string;
  provider: AuthProviderType;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  roleTitle: string | null;
  bio: string | null;
  avatarColorIndex: number;
  language: string;
  themeMode: string;
  accentPalette: string;
  accountStatus: "ACTIVE" | "SUSPENDED";
  adminNote: string | null;
}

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
const SAFE_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const g = globalThis as unknown as {
  __roozchinEphemeralJwtSecret?: Buffer;
  __roozchinOtpMemoryChallenges?: Map<
    string,
    { attemptsLeft: number; used: boolean; expiresAtMs: number }
  >;
  __roozchinOtpSendRate?: Map<
    string,
    { lastSentMs: number; countWindowStartMs: number; count: number }
  >;
};

export function getSigningKey(): Buffer {
  const configured = process.env.AUTH_JWT_SECRET?.trim() || "";
  if (configured.length >= 16) {
    return crypto.createHash("sha256").update(configured).digest();
  }
  if (!g.__roozchinEphemeralJwtSecret) {
    g.__roozchinEphemeralJwtSecret = crypto.randomBytes(32);
  }
  return g.__roozchinEphemeralJwtSecret;
}

export function isJwtSecretConfigured(): boolean {
  return (process.env.AUTH_JWT_SECRET?.trim().length ?? 0) >= 16;
}

export function b64UrlEncode(data: Buffer | string): string {
  return Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function b64UrlDecode(str: string): Buffer {
  const padLen = (4 - (str.length % 4)) % 4;
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return Buffer.from(base64, "base64");
}

export function isValidDocId(id: string): boolean {
  return SAFE_DOC_ID_REGEX.test(id);
}

export function toAsciiDigits(raw: string): string {
  return raw
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function normalizeIranMobile(raw: string): string | null {
  const ascii = toAsciiDigits(raw).replace(/[\s\-()]/g, "");
  let local = ascii;
  if (ascii.startsWith("+98")) local = "0" + ascii.slice(3);
  else if (ascii.startsWith("0098")) local = "0" + ascii.slice(4);
  else if (ascii.startsWith("98") && ascii.length === 12) local = "0" + ascii.slice(2);
  else if (ascii.startsWith("9") && ascii.length === 10) local = "0" + ascii;
  return /^09\d{9}$/.test(local) ? local : null;
}

export function hashPhoneAccountId(normalizedMobile: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`roozchin_phone_v1:${normalizedMobile}`, "utf8")
    .digest("hex");
  return `ph_${digest}`;
}

export function maskPhoneNumber(normalizedMobile: string): string {
  if (normalizedMobile.length >= 9) {
    return `${normalizedMobile.slice(0, 4)}***${normalizedMobile.slice(-4)}`;
  }
  return "09***";
}

export function normalizeEmail(raw: string): string | null {
  const clean = toAsciiDigits(raw).trim().toLowerCase();
  if (clean.length < 3 || clean.length > 160 || !EMAIL_REGEX.test(clean)) {
    return null;
  }
  return clean;
}

export function hashEmailCredId(email: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`roozchin_email_v1:${email}`, "utf8")
    .digest("hex");
  return `em_${digest}`;
}

export function validatePassword(raw: string): string | null {
  if (typeof raw !== "string") return "رمز عبور نامعتبر است.";
  if (raw.length < 8 || raw.length > 128) {
    return "رمز عبور باید بین ۸ تا ۱۲۸ کاراکتر باشد.";
  }
  if (raw.trim().length < 6) {
    return "رمز عبور نمی‌تواند فقط فاصله باشد.";
  }
  return null;
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex || hashHex.length !== 128) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signSessionJwt(
  claims: {
    sub: string;
    provider: AuthProviderType;
    email?: string | null;
    phone?: string | null;
  },
  ttlSeconds = 30 * 24 * 60 * 60
): { token: string; expiresAtMillis: number } {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  const payload: SessionJwtPayload = {
    sub: claims.sub,
    provider: claims.provider,
    ...(claims.email ? { email: claims.email } : {}),
    ...(claims.phone ? { phone: claims.phone } : {}),
    iat,
    exp,
  };
  const headerB64 = b64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = b64UrlEncode(JSON.stringify(payload));
  const unsigned = `${headerB64}.${payloadB64}`;
  const sig = crypto
    .createHmac("sha256", getSigningKey())
    .update(unsigned)
    .digest();
  return {
    token: `${unsigned}.${b64UrlEncode(sig)}`,
    expiresAtMillis: exp * 1000,
  };
}

export function verifySessionJwt(token: string): SessionJwtPayload | null {
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const unsigned = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac("sha256", getSigningKey())
      .update(unsigned)
      .digest();
    const providedSig = b64UrlDecode(sigB64);
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }

    const header = JSON.parse(b64UrlDecode(headerB64).toString("utf8")) as {
      alg?: string;
    };
    if (header.alg !== "HS256") return null;

    const payload = JSON.parse(
      b64UrlDecode(payloadB64).toString("utf8")
    ) as SessionJwtPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      typeof payload.sub !== "string" ||
      !isValidDocId(payload.sub) ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec
    ) {
      return null;
    }
    if (payload.provider !== "PHONE" && payload.provider !== "EMAIL") {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function authenticateUserRequest(
  req: NextRequest,
  options: { checkModeration?: boolean } = {}
): Promise<
  | {
      ok: true;
      claims: SessionJwtPayload;
      userRow: Record<string, unknown> | null;
    }
  | {
      ok: false;
      status: number;
      code: "UNAUTHORIZED" | "SUSPENDED";
      message: string;
      adminNote?: string | null;
    }
> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "نشست کاربری یافت نشد. لطفاً دوباره وارد شوید.",
    };
  }
  const token = authHeader.slice(7).trim();
  const claims = verifySessionJwt(token);
  if (!claims) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "اعتبار نشست شما منقضی یا نامعتبر شده است. لطفاً دوباره وارد شوید.",
    };
  }

  let userRow: Record<string, unknown> | null = null;
  if (options.checkModeration !== false && isPostgresConfigured()) {
    try {
      const res = await pgQuery("SELECT * FROM users WHERE user_id = $1 LIMIT 1", [
        claims.sub,
      ]);
      userRow = res.rows[0] ?? null;
      if (userRow && userRow.account_status === "SUSPENDED") {
        return {
          ok: false,
          status: 403,
          code: "SUSPENDED",
          message: "دسترسی حساب کاربری شما توسط مدیریت محدود شده است.",
          adminNote:
            typeof userRow.admin_note === "string" ? userRow.admin_note : null,
        };
      }
    } catch {
      // Allow route handler to decide on DB errors
    }
  }

  return { ok: true, claims, userRow };
}

/* =========================================================
 * OTP RATE LIMITING & CHALLENGE STATE (POSTGRES + MEMORY)
 * ========================================================= */

export function generateNumericOtp(length: number): string {
  const safeLen = Math.min(Math.max(Math.trunc(length), 4), 8);
  let out = "";
  for (let i = 0; i < safeLen; i++) {
    out += i === 0 ? String(crypto.randomInt(1, 10)) : String(crypto.randomInt(0, 10));
  }
  return out;
}

function getMemoryChallenges() {
  if (!g.__roozchinOtpMemoryChallenges) {
    g.__roozchinOtpMemoryChallenges = new Map();
  }
  return g.__roozchinOtpMemoryChallenges;
}

function getRateMap() {
  if (!g.__roozchinOtpSendRate) {
    g.__roozchinOtpSendRate = new Map();
  }
  return g.__roozchinOtpSendRate;
}

export function checkOtpSendCooldown(
  mobile: string,
  cooldownSeconds: number
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const map = getRateMap();
  const now = Date.now();
  const cooldownMs = Math.min(Math.max(cooldownSeconds, 15), 300) * 1000;
  const entry = map.get(mobile);
  if (entry) {
    const elapsed = now - entry.lastSentMs;
    if (elapsed < cooldownMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((cooldownMs - elapsed) / 1000),
      };
    }
    const windowElapsed = now - entry.countWindowStartMs;
    if (windowElapsed < 60 * 60 * 1000 && entry.count >= 12) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((60 * 60 * 1000 - windowElapsed) / 1000),
      };
    }
  }
  return { allowed: true };
}

export function recordOtpSendRate(mobile: string): void {
  const map = getRateMap();
  const now = Date.now();
  const prev = map.get(mobile);
  if (!prev || now - prev.countWindowStartMs >= 60 * 60 * 1000) {
    map.set(mobile, { lastSentMs: now, countWindowStartMs: now, count: 1 });
  } else {
    map.set(mobile, {
      lastSentMs: now,
      countWindowStartMs: prev.countWindowStartMs,
      count: prev.count + 1,
    });
  }
}

export async function createOtpChallenge(params: {
  mobile: string;
  code: string;
  ttlSeconds: number;
  maxAttempts: number;
}): Promise<{ verificationId: string; challengeToken: string; expiresAtMillis: number }> {
  const vid = `otp_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const now = Date.now();
  const expiresAtMillis = now + Math.min(Math.max(params.ttlSeconds, 60), 900) * 1000;
  const maxAttempts = Math.min(Math.max(Math.trunc(params.maxAttempts), 1), 10);
  const otpHash = crypto
    .createHmac("sha256", getSigningKey())
    .update(`otp:${vid}:${params.mobile}:${params.code}`)
    .digest("hex");

  const payload = {
    vid,
    mobile: params.mobile,
    otpHash,
    exp: expiresAtMillis,
    maxAttempts,
  };
  const payloadB64 = b64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", getSigningKey())
    .update(`challenge:${payloadB64}`)
    .digest();
  const challengeToken = `${payloadB64}.${b64UrlEncode(sig)}`;

  getMemoryChallenges().set(vid, {
    attemptsLeft: maxAttempts,
    used: false,
    expiresAtMs: expiresAtMillis,
  });

  if (isPostgresConfigured()) {
    await pgQuery(
      `INSERT INTO otp_challenges (vid, mobile, attempts_left, used, expires_at_ms, created_at)
       VALUES ($1, $2, $3, FALSE, $4, NOW())
       ON CONFLICT (vid) DO NOTHING`,
      [vid, params.mobile, maxAttempts, expiresAtMillis]
    ).catch(() => undefined);
  }

  return { verificationId: vid, challengeToken, expiresAtMillis };
}

export async function verifyOtpChallenge(params: {
  challengeToken: string;
  verificationId: string;
  rawMobile: string;
  rawCode: string;
}): Promise<
  | { ok: true; mobile: string }
  | {
      ok: false;
      code: "EXPIRED_OR_MISSING" | "INVALID_CODE" | "TOO_MANY_ATTEMPTS";
      message: string;
    }
> {
  const mobile = normalizeIranMobile(params.rawMobile);
  const cleanCode = toAsciiDigits(params.rawCode).replace(/\s+/g, "");
  if (!mobile || cleanCode.length < 4) {
    return {
      ok: false,
      code: "INVALID_CODE",
      message: "کد واردشده صحیح نیست.",
    };
  }

  const parts = params.challengeToken.trim().split(".");
  if (parts.length !== 2) {
    return {
      ok: false,
      code: "EXPIRED_OR_MISSING",
      message: "اعتبار کد تایید به پایان رسیده است؛ لطفاً کد جدید دریافت کنید.",
    };
  }
  const [payloadB64, sigB64] = parts;
  let decoded: {
    vid: string;
    mobile: string;
    otpHash: string;
    exp: number;
    maxAttempts: number;
  };
  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningKey())
      .update(`challenge:${payloadB64}`)
      .digest();
    const providedSig = b64UrlDecode(sigB64);
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return {
        ok: false,
        code: "EXPIRED_OR_MISSING",
        message: "اعتبار کد تایید نامعتبر است؛ لطفاً کد جدید دریافت کنید.",
      };
    }
    decoded = JSON.parse(b64UrlDecode(payloadB64).toString("utf8"));
  } catch {
    return {
      ok: false,
      code: "EXPIRED_OR_MISSING",
      message: "اعتبار کد تایید نامعتبر است.",
    };
  }

  if (
    !decoded ||
    decoded.vid !== params.verificationId ||
    decoded.mobile !== mobile ||
    Date.now() > decoded.exp
  ) {
    return {
      ok: false,
      code: "EXPIRED_OR_MISSING",
      message: "کد تایید منقضی شده یا با شماره موبایل مطابقت ندارد.",
    };
  }

  let persistentRow: { attempts_left?: number; used?: boolean } | null = null;
  if (isPostgresConfigured()) {
    persistentRow = await pgQuery<{ attempts_left: number; used: boolean }>(
      "SELECT attempts_left, used FROM otp_challenges WHERE vid = $1 LIMIT 1",
      [decoded.vid]
    )
      .then((r) => r.rows[0] ?? null)
      .catch(() => null);
  }

  const mem = getMemoryChallenges().get(decoded.vid);
  const alreadyUsed = Boolean(persistentRow?.used) || Boolean(mem?.used);
  if (alreadyUsed) {
    return {
      ok: false,
      code: "EXPIRED_OR_MISSING",
      message: "این کد قبلاً استفاده شده است. لطفاً کد جدید دریافت کنید.",
    };
  }

  const attemptsLeft =
    typeof persistentRow?.attempts_left === "number"
      ? persistentRow.attempts_left
      : mem?.attemptsLeft ?? decoded.maxAttempts;

  if (attemptsLeft <= 0) {
    return {
      ok: false,
      code: "TOO_MANY_ATTEMPTS",
      message: "تعداد تلاش‌های مجاز به پایان رسید. لطفاً کد جدید درخواست کنید.",
    };
  }

  const candidateHash = crypto
    .createHmac("sha256", getSigningKey())
    .update(`otp:${decoded.vid}:${mobile}:${cleanCode}`)
    .digest("hex");

  const expectedBuf = Buffer.from(decoded.otpHash, "hex");
  const candidateBuf = Buffer.from(candidateHash, "hex");
  const isMatch =
    expectedBuf.length === candidateBuf.length &&
    crypto.timingSafeEqual(expectedBuf, candidateBuf);

  if (!isMatch) {
    const nextAttempts = Math.max(0, attemptsLeft - 1);
    getMemoryChallenges().set(decoded.vid, {
      attemptsLeft: nextAttempts,
      used: false,
      expiresAtMs: decoded.exp,
    });
    if (isPostgresConfigured() && persistentRow) {
      await pgQuery("UPDATE otp_challenges SET attempts_left = $1 WHERE vid = $2", [
        nextAttempts,
        decoded.vid,
      ]).catch(() => undefined);
    }
    if (nextAttempts <= 0) {
      return {
        ok: false,
        code: "TOO_MANY_ATTEMPTS",
        message: "تعداد تلاش‌های مجاز به پایان رسید. لطفاً کد جدید درخواست کنید.",
      };
    }
    return {
      ok: false,
      code: "INVALID_CODE",
      message: "کد واردشده نادرست است.",
    };
  }

  getMemoryChallenges().set(decoded.vid, {
    attemptsLeft: 0,
    used: true,
    expiresAtMs: decoded.exp,
  });
  if (isPostgresConfigured() && persistentRow) {
    await pgQuery(
      "UPDATE otp_challenges SET used = TRUE, attempts_left = 0 WHERE vid = $1",
      [decoded.vid]
    ).catch(() => undefined);
  }

  return { ok: true, mobile };
}

/* =========================================================
 * USER PROFILES & POSTGRESQL RESOLUTION
 * ========================================================= */

export function sanitizeProfilePrefs(
  prefs: IncomingProfilePrefs | undefined,
  existing?: Record<string, unknown> | null
) {
  const exName =
    typeof existing?.display_name === "string" ? existing.display_name : "";
  const inName = typeof prefs?.displayName === "string" ? prefs.displayName.trim() : "";
  const displayName = (exName || inName || "کاربر روزچین").slice(0, 80);

  const exRole =
    typeof existing?.role_title === "string" && existing.role_title
      ? existing.role_title
      : null;
  const inRole =
    typeof prefs?.roleTitle === "string" && prefs.roleTitle.trim()
      ? prefs.roleTitle.trim().slice(0, 80)
      : null;

  const exBio =
    typeof existing?.bio === "string" && existing.bio ? existing.bio : null;
  const inBio =
    typeof prefs?.bio === "string" && prefs.bio.trim()
      ? prefs.bio.trim().slice(0, 300)
      : null;

  const rawAvatar =
    typeof existing?.avatar_color_index === "number"
      ? existing.avatar_color_index
      : typeof prefs?.avatarColorIndex === "number"
        ? prefs.avatarColorIndex
        : 0;
  const avatarColorIndex = Math.min(Math.max(Math.trunc(rawAvatar), 0), 10);

  const rawLang =
    typeof existing?.language === "string"
      ? existing.language
      : typeof prefs?.language === "string"
        ? prefs.language
        : "FA";
  const language = ALLOWED_LANGUAGES.has(rawLang) ? rawLang : "FA";

  const rawTheme =
    typeof existing?.theme_mode === "string"
      ? existing.theme_mode
      : typeof prefs?.themeMode === "string"
        ? prefs.themeMode
        : "LIGHT";
  const themeMode = ALLOWED_THEMES.has(rawTheme) ? rawTheme : "LIGHT";

  const rawAccent =
    typeof existing?.accent_palette === "string"
      ? existing.accent_palette
      : typeof prefs?.accentPalette === "string"
        ? prefs.accentPalette
        : "VIOLET";
  const accentPalette = ALLOWED_ACCENTS.has(rawAccent) ? rawAccent : "VIOLET";

  return {
    displayName,
    roleTitle: exRole ?? inRole,
    bio: exBio ?? inBio,
    avatarColorIndex,
    language,
    themeMode,
    accentPalette,
  };
}

export function mapUserRowToPublicDto(
  userId: string,
  provider: AuthProviderType,
  row: Record<string, unknown>
): PublicUserDto {
  return {
    userId,
    provider,
    displayName: String(row.display_name ?? "کاربر روزچین"),
    email: typeof row.email === "string" && row.email ? row.email : null,
    phoneNumber:
      typeof row.phone_number === "string" && row.phone_number
        ? row.phone_number
        : null,
    roleTitle:
      typeof row.role_title === "string" && row.role_title ? row.role_title : null,
    bio: typeof row.bio === "string" && row.bio ? row.bio : null,
    avatarColorIndex: Number(row.avatar_color_index ?? 0),
    language: String(row.language ?? "FA"),
    themeMode: String(row.theme_mode ?? "LIGHT"),
    accentPalette: String(row.accent_palette ?? "VIOLET"),
    accountStatus: row.account_status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
    adminNote:
      typeof row.admin_note === "string" && row.admin_note ? row.admin_note : null,
  };
}

export function makeDeterministicUserId(prefix: string, seed: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`roozchin_uid_v1:${prefix}:${seed}`, "utf8")
    .digest("hex")
    .slice(0, 28);
  return `${prefix}_${hash}`;
}

export class SuspendedAccountError extends Error {
  adminNote: string | null;
  constructor(adminNote: string | null) {
    super("دسترسی این حساب کاربری توسط مدیریت محدود شده است.");
    this.adminNote = adminNote;
  }
}

export async function resolveOrCreatePhoneUser(params: {
  normalizedMobile: string;
  prefs?: IncomingProfilePrefs;
  existingSessionUid?: string | null;
}): Promise<{ isNewAccount: boolean; user: PublicUserDto }> {
  const { normalizedMobile, prefs, existingSessionUid } = params;
  const phoneHash = hashPhoneAccountId(normalizedMobile);
  const masked = maskPhoneNumber(normalizedMobile);

  const phoneRes = await pgQuery(
    "SELECT * FROM phone_accounts WHERE phone_hash = $1 LIMIT 1",
    [phoneHash]
  );
  const phoneRow = phoneRes.rows[0] ?? null;
  const existingLinkedUid =
    typeof phoneRow?.linked_uid === "string" && isValidDocId(phoneRow.linked_uid)
      ? phoneRow.linked_uid
      : null;

  let resolvedUserId: string | null = null;
  let existingUserRow: Record<string, unknown> | null = null;

  if (existingLinkedUid) {
    const uRes = await pgQuery(
      "SELECT * FROM users WHERE user_id = $1 LIMIT 1",
      [existingLinkedUid]
    );
    if (uRes.rows[0]) {
      existingUserRow = uRes.rows[0];
      resolvedUserId = existingLinkedUid;
    }
  }

  if (!resolvedUserId) {
    const byPhone = await pgQuery(
      "SELECT * FROM users WHERE phone_number = $1 LIMIT 1",
      [normalizedMobile]
    );
    if (byPhone.rows[0]) {
      existingUserRow = byPhone.rows[0];
      resolvedUserId = String(byPhone.rows[0].user_id);
    }
  }

  if (!resolvedUserId && existingSessionUid && isValidDocId(existingSessionUid)) {
    const callerRes = await pgQuery(
      "SELECT * FROM users WHERE user_id = $1 LIMIT 1",
      [existingSessionUid]
    );
    if (callerRes.rows[0]) {
      existingUserRow = callerRes.rows[0];
      resolvedUserId = String(callerRes.rows[0].user_id);
    }
  }

  if (!resolvedUserId) {
    const candidateUid = makeDeterministicUserId("usr_ph", normalizedMobile);
    const candidateRes = await pgQuery(
      "SELECT * FROM users WHERE user_id = $1 LIMIT 1",
      [candidateUid]
    );
    if (candidateRes.rows[0]) {
      existingUserRow = candidateRes.rows[0];
    }
    resolvedUserId = candidateUid;
  }

  if (existingUserRow?.account_status === "SUSPENDED") {
    throw new SuspendedAccountError(
      typeof existingUserRow.admin_note === "string"
        ? existingUserRow.admin_note
        : null
    );
  }

  const isNewAccount = !existingUserRow && !phoneRow;

  const mergedPrefs = sanitizeProfilePrefs(
    {
      ...prefs,
      displayName:
        prefs?.displayName ||
        (typeof phoneRow?.display_name === "string" ? phoneRow.display_name : ""),
      roleTitle:
        prefs?.roleTitle ||
        (typeof phoneRow?.role_title === "string" ? phoneRow.role_title : undefined),
      bio:
        prefs?.bio ||
        (typeof phoneRow?.bio === "string" ? phoneRow.bio : undefined),
    },
    existingUserRow
  );

  const existingEmail =
    typeof existingUserRow?.email === "string"
      ? existingUserRow.email
      : typeof phoneRow?.linked_email === "string"
        ? phoneRow.linked_email
        : null;

  if (existingUserRow) {
    await pgQuery(
      "UPDATE users SET phone_number = $1, last_active_at = NOW(), updated_at = NOW() WHERE user_id = $2",
      [normalizedMobile, resolvedUserId]
    );
    existingUserRow.phone_number = normalizedMobile;
  } else {
    const inserted = await pgQuery(
      `INSERT INTO users (
         user_id, display_name, email, phone_number, role_title, bio,
         avatar_color_index, language, theme_mode, accent_palette,
         account_status, session_count, last_active_at, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',1,NOW(),NOW(),NOW())
       RETURNING *`,
      [
        resolvedUserId,
        mergedPrefs.displayName,
        existingEmail,
        normalizedMobile,
        mergedPrefs.roleTitle,
        mergedPrefs.bio,
        mergedPrefs.avatarColorIndex,
        mergedPrefs.language,
        mergedPrefs.themeMode,
        mergedPrefs.accentPalette,
      ]
    );
    existingUserRow = inserted.rows[0];
  }

  await pgQuery(
    `INSERT INTO phone_accounts (
       phone_hash, phone_masked, display_name, role_title, bio,
       avatar_color_index, language, theme_mode, accent_palette,
       linked_uid, linked_email, login_count, last_login_at, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,NOW(),NOW(),NOW())
     ON CONFLICT (phone_hash) DO UPDATE SET
       phone_masked = EXCLUDED.phone_masked,
       linked_uid = EXCLUDED.linked_uid,
       linked_email = COALESCE(EXCLUDED.linked_email, phone_accounts.linked_email),
       login_count = phone_accounts.login_count + 1,
       last_login_at = NOW(),
       updated_at = NOW()`,
    [
      phoneHash,
      masked,
      mergedPrefs.displayName,
      mergedPrefs.roleTitle,
      mergedPrefs.bio,
      mergedPrefs.avatarColorIndex,
      mergedPrefs.language,
      mergedPrefs.themeMode,
      mergedPrefs.accentPalette,
      resolvedUserId,
      existingEmail,
    ]
  );

  return {
    isNewAccount,
    user: mapUserRowToPublicDto(resolvedUserId, "PHONE", existingUserRow),
  };
}
