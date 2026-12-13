import crypto from "node:crypto";
import { NextRequest } from "next/server";
import {
  fsFindUsersByField,
  fsGetDoc,
  fsPatchDoc,
  fsSetDoc,
  fsTimestamp,
  getAllowedGoogleClientIds,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";

export type AuthProviderType = "PHONE" | "EMAIL" | "GOOGLE";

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
  __roozchinOtpSendRate?: Map<string, { lastSentMs: number; countWindowStartMs: number; count: number }>;
  __roozchinGoogleCerts?: { keys: JsonWebKeyWithKid[]; expiresAtMs: number };
};

interface JsonWebKeyWithKid extends crypto.JsonWebKey {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
}

function getSigningKey(): Buffer {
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

function b64UrlEncode(data: Buffer | string): string {
  return Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function b64UrlDecode(str: string): Buffer {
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

export function hashGoogleCredId(sub: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`roozchin_google_v1:${sub}`, "utf8")
    .digest("hex");
  return `gg_${digest}`;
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
      typ?: string;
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
    if (
      payload.provider !== "PHONE" &&
      payload.provider !== "EMAIL" &&
      payload.provider !== "GOOGLE"
    ) {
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
      userDoc: Record<string, unknown> | null;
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

  let userDoc: Record<string, unknown> | null = null;
  if (options.checkModeration !== false && isServerPersistenceConfigured()) {
    try {
      const snap = await fsGetDoc(`users/${claims.sub}`);
      userDoc = snap?.data ?? null;
      if (userDoc && userDoc.accountStatus === "SUSPENDED") {
        return {
          ok: false,
          status: 403,
          code: "SUSPENDED",
          message: "دسترسی حساب کاربری شما توسط مدیریت محدود شده است.",
          adminNote:
            typeof userDoc.adminNote === "string" ? userDoc.adminNote : null,
        };
      }
    } catch {
      // Allow token-authenticated check to bubble DB errors to route if needed
    }
  }

  return { ok: true, claims, userDoc };
}

/* =========================================================
 * OTP RATE LIMITING & SIGNED CHALLENGE STATE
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

  if (isServerPersistenceConfigured()) {
    await fsSetDoc(`otp_challenges/${vid}`, {
      vid,
      mobile: params.mobile,
      attemptsLeft: maxAttempts,
      used: false,
      expiresAtMillis,
      createdAt: fsTimestamp(now),
    }).catch(() => undefined);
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

  // Check persistent challenge guard first (cross-instance replay & brute-force protection)
  let persistentState: Record<string, unknown> | null = null;
  if (isServerPersistenceConfigured()) {
    persistentState = await fsGetDoc(`otp_challenges/${decoded.vid}`)
      .then((d) => d?.data ?? null)
      .catch(() => null);
  }

  const mem = getMemoryChallenges().get(decoded.vid);
  const alreadyUsed = Boolean(persistentState?.used) || Boolean(mem?.used);
  if (alreadyUsed) {
    return {
      ok: false,
      code: "EXPIRED_OR_MISSING",
      message: "این کد قبلاً استفاده شده است. لطفاً کد جدید دریافت کنید.",
    };
  }

  const attemptsLeft =
    typeof persistentState?.attemptsLeft === "number"
      ? persistentState.attemptsLeft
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
    if (isServerPersistenceConfigured() && persistentState) {
      await fsPatchDoc(
        `otp_challenges/${decoded.vid}`,
        { attemptsLeft: nextAttempts },
        ["attemptsLeft"]
      ).catch(() => undefined);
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

  // Mark challenge single-use
  getMemoryChallenges().set(decoded.vid, {
    attemptsLeft: 0,
    used: true,
    expiresAtMs: decoded.exp,
  });
  if (isServerPersistenceConfigured() && persistentState) {
    await fsPatchDoc(
      `otp_challenges/${decoded.vid}`,
      { used: true, attemptsLeft: 0 },
      ["used", "attemptsLeft"]
    ).catch(() => undefined);
  }

  return { ok: true, mobile };
}

/* =========================================================
 * GOOGLE ID TOKEN SERVER-SIDE VERIFICATION
 * ========================================================= */

async function fetchGoogleJwks(): Promise<JsonWebKeyWithKid[]> {
  const cached = g.__roozchinGoogleCerts;
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.keys;
  }

  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`GOOGLE_CERTS_HTTP_${res.status}`);
  }
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 3600) : 900;
  const json = (await res.json()) as { keys?: JsonWebKeyWithKid[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  g.__roozchinGoogleCerts = {
    keys,
    expiresAtMs: Date.now() + ttlSec * 1000,
  };
  return keys;
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  name: string;
}

export async function verifyGoogleIdTokenServerSide(
  idToken: string
): Promise<VerifiedGoogleIdentity> {
  const token = idToken.trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("توکن گوگل نامعتبر است.");
  }

  const allowedClientIds = await getAllowedGoogleClientIds();
  const nowSec = Math.floor(Date.now() / 1000);

  let verifiedPayload: {
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    aud?: string;
    iss?: string;
    exp?: number | string;
  } | null = null;

  try {
    const header = JSON.parse(b64UrlDecode(parts[0]).toString("utf8")) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== "RS256" || !header.kid) {
      throw new Error("Unsupported Google JWT header");
    }
    const keys = await fetchGoogleJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      throw new Error("Matching Google JWK not found");
    }
    const pubKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    const sigBuf = b64UrlDecode(parts[2]);
    if (!verifier.verify(pubKey, sigBuf)) {
      throw new Error("Google JWT signature mismatch");
    }
    verifiedPayload = JSON.parse(b64UrlDecode(parts[1]).toString("utf8"));
  } catch {
    // Fallback to Google tokeninfo endpoint only if JWK rotation/parse encountered an issue
    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
      { cache: "no-store" }
    );
    if (!infoRes.ok) {
      throw new Error("بررسی توکن گوگل توسط سرور انجام نشد.");
    }
    verifiedPayload = (await infoRes.json()) as typeof verifiedPayload;
  }

  if (!verifiedPayload) {
    throw new Error("اطلاعات حساب گوگل قابل استخراج نبود.");
  }

  const iss = String(verifiedPayload.iss || "");
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com") {
    throw new Error("صادرکننده توکن گوگل نامعتبر است.");
  }

  const aud = String(verifiedPayload.aud || "");
  if (!allowedClientIds.includes(aud)) {
    throw new Error("شناسه کلاینت گوگل با پیکربندی سرور مطابقت ندارد.");
  }

  const exp = Number(verifiedPayload.exp || 0);
  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw new Error("توکن گوگل منقضی شده است؛ لطفاً دوباره تلاش کنید.");
  }

  const emailVerified =
    verifiedPayload.email_verified === true ||
    verifiedPayload.email_verified === "true";
  const email = normalizeEmail(String(verifiedPayload.email || ""));
  const sub = String(verifiedPayload.sub || "").trim();

  if (!emailVerified || !email || !sub) {
    throw new Error("ایمیل حساب گوگل تایید شده نیست.");
  }

  return {
    sub,
    email,
    name: String(verifiedPayload.name || "").trim().slice(0, 80),
  };
}

/* =========================================================
 * UNIFIED USER RESOLUTION & MODERATION
 * ========================================================= */

function sanitizeProfilePrefs(
  prefs: IncomingProfilePrefs | undefined,
  existing?: Record<string, unknown> | null
) {
  const exName = typeof existing?.displayName === "string" ? existing.displayName : "";
  const inName = typeof prefs?.displayName === "string" ? prefs.displayName.trim() : "";
  const displayName = (exName || inName || "کاربر روزچین").slice(0, 80);

  const exRole = typeof existing?.roleTitle === "string" ? existing.roleTitle : null;
  const inRole =
    typeof prefs?.roleTitle === "string" && prefs.roleTitle.trim()
      ? prefs.roleTitle.trim().slice(0, 80)
      : null;

  const exBio = typeof existing?.bio === "string" ? existing.bio : null;
  const inBio =
    typeof prefs?.bio === "string" && prefs.bio.trim()
      ? prefs.bio.trim().slice(0, 300)
      : null;

  const rawAvatar =
    typeof existing?.avatarColorIndex === "number"
      ? existing.avatarColorIndex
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
    typeof existing?.themeMode === "string"
      ? existing.themeMode
      : typeof prefs?.themeMode === "string"
        ? prefs.themeMode
        : "LIGHT";
  const themeMode = ALLOWED_THEMES.has(rawTheme) ? rawTheme : "LIGHT";

  const rawAccent =
    typeof existing?.accentPalette === "string"
      ? existing.accentPalette
      : typeof prefs?.accentPalette === "string"
        ? prefs.accentPalette
        : "MINT";
  const accentPalette = ALLOWED_ACCENTS.has(rawAccent) ? rawAccent : "MINT";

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

export function mapUserDocToPublicDto(
  userId: string,
  provider: AuthProviderType,
  data: Record<string, unknown>
): PublicUserDto {
  return {
    userId,
    provider,
    displayName: String(data.displayName ?? "کاربر روزچین"),
    email: typeof data.email === "string" && data.email ? data.email : null,
    phoneNumber:
      typeof data.phoneNumber === "string" && data.phoneNumber
        ? data.phoneNumber
        : null,
    roleTitle:
      typeof data.roleTitle === "string" && data.roleTitle ? data.roleTitle : null,
    bio: typeof data.bio === "string" && data.bio ? data.bio : null,
    avatarColorIndex: Number(data.avatarColorIndex ?? 0),
    language: String(data.language ?? "FA"),
    themeMode: String(data.themeMode ?? "LIGHT"),
    accentPalette: String(data.accentPalette ?? "MINT"),
    accountStatus: data.accountStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
    adminNote:
      typeof data.adminNote === "string" && data.adminNote ? data.adminNote : null,
  };
}

function makeDeterministicUserId(prefix: string, seed: string): string {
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

  const phoneSnap = await fsGetDoc(`phone_accounts/${phoneHash}`);
  const existingLinkedUid =
    typeof phoneSnap?.data.linkedUid === "string" &&
    isValidDocId(phoneSnap.data.linkedUid)
      ? phoneSnap.data.linkedUid
      : null;

  let resolvedUserId: string | null = null;
  let existingUserSnap: { id: string; data: Record<string, unknown> } | null = null;

  if (existingLinkedUid) {
    existingUserSnap = await fsGetDoc(`users/${existingLinkedUid}`);
    if (existingUserSnap) resolvedUserId = existingLinkedUid;
  }

  if (!resolvedUserId) {
    const byPhone = await fsFindUsersByField("phoneNumber", normalizedMobile, 2);
    if (byPhone.length > 0) {
      existingUserSnap = byPhone[0];
      resolvedUserId = byPhone[0].id;
    }
  }

  if (
    !resolvedUserId &&
    existingSessionUid &&
    isValidDocId(existingSessionUid)
  ) {
    const callerSnap = await fsGetDoc(`users/${existingSessionUid}`);
    if (callerSnap) {
      existingUserSnap = callerSnap;
      resolvedUserId = callerSnap.id;
    }
  }

  if (!resolvedUserId) {
    const candidateUid = makeDeterministicUserId("usr_ph", normalizedMobile);
    const candidateSnap = await fsGetDoc(`users/${candidateUid}`);
    if (candidateSnap) {
      existingUserSnap = candidateSnap;
    }
    resolvedUserId = candidateUid;
  }

  if (existingUserSnap?.data.accountStatus === "SUSPENDED") {
    throw new SuspendedAccountError(
      typeof existingUserSnap.data.adminNote === "string"
        ? existingUserSnap.data.adminNote
        : null
    );
  }

  const nowTs = fsTimestamp();
  const isNewAccount = !existingUserSnap && !phoneSnap;

  const mergedPrefs = sanitizeProfilePrefs(
    {
      ...prefs,
      displayName:
        prefs?.displayName ||
        (typeof phoneSnap?.data.displayName === "string"
          ? phoneSnap.data.displayName
          : ""),
      roleTitle:
        prefs?.roleTitle ||
        (typeof phoneSnap?.data.roleTitle === "string"
          ? phoneSnap.data.roleTitle
          : undefined),
      bio:
        prefs?.bio ||
        (typeof phoneSnap?.data.bio === "string" ? phoneSnap.data.bio : undefined),
    },
    existingUserSnap?.data
  );

  const existingEmail =
    typeof existingUserSnap?.data.email === "string"
      ? existingUserSnap.data.email
      : typeof phoneSnap?.data.linkedEmail === "string"
        ? phoneSnap.data.linkedEmail
        : null;

  if (existingUserSnap) {
    await fsPatchDoc(
      `users/${resolvedUserId}`,
      {
        phoneNumber: normalizedMobile,
        lastActiveAt: nowTs,
        updatedAt: nowTs,
      },
      ["phoneNumber", "lastActiveAt", "updatedAt"]
    );
    existingUserSnap.data.phoneNumber = normalizedMobile;
  } else {
    const userPayload: Record<string, unknown> = {
      userId: resolvedUserId,
      displayName: mergedPrefs.displayName,
      email: existingEmail,
      phoneNumber: normalizedMobile,
      roleTitle: mergedPrefs.roleTitle,
      bio: mergedPrefs.bio,
      avatarColorIndex: mergedPrefs.avatarColorIndex,
      language: mergedPrefs.language,
      themeMode: mergedPrefs.themeMode,
      accentPalette: mergedPrefs.accentPalette,
      accountStatus: "ACTIVE",
      sessionCount: 1,
      lastActiveAt: nowTs,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    await fsSetDoc(`users/${resolvedUserId}`, userPayload);
    existingUserSnap = { id: resolvedUserId, data: userPayload };
  }

  // Keep /phone_accounts/{phoneHash} in sync as well
  const prevLoginCount = Number(phoneSnap?.data.loginCount ?? 0);
  if (phoneSnap) {
    await fsPatchDoc(
      `phone_accounts/${phoneHash}`,
      {
        phoneMasked: masked,
        linkedUid: resolvedUserId,
        ...(existingEmail ? { linkedEmail: existingEmail } : {}),
        loginCount: Math.max(1, prevLoginCount + 1),
        lastLoginAt: nowTs,
        updatedAt: nowTs,
      },
      [
        "phoneMasked",
        "linkedUid",
        ...(existingEmail ? ["linkedEmail"] : []),
        "loginCount",
        "lastLoginAt",
        "updatedAt",
      ]
    );
  } else {
    await fsSetDoc(`phone_accounts/${phoneHash}`, {
      phoneHash,
      phoneMasked: masked,
      displayName: mergedPrefs.displayName,
      roleTitle: mergedPrefs.roleTitle,
      bio: mergedPrefs.bio,
      avatarColorIndex: mergedPrefs.avatarColorIndex,
      language: mergedPrefs.language,
      themeMode: mergedPrefs.themeMode,
      accentPalette: mergedPrefs.accentPalette,
      linkedUid: resolvedUserId,
      linkedEmail: existingEmail,
      loginCount: 1,
      lastLoginAt: nowTs,
      createdAt: nowTs,
      updatedAt: nowTs,
    });
  }

  return {
    isNewAccount,
    user: mapUserDocToPublicDto(resolvedUserId, "PHONE", existingUserSnap.data),
  };
}

export async function resolveOrCreateGoogleUser(params: {
  googleIdentity: VerifiedGoogleIdentity;
  prefs?: IncomingProfilePrefs;
  existingSessionUid?: string | null;
}): Promise<{ isNewAccount: boolean; user: PublicUserDto }> {
  const { googleIdentity, prefs, existingSessionUid } = params;
  const googleCredId = hashGoogleCredId(googleIdentity.sub);
  const credSnap = await fsGetDoc(`auth_credentials/${googleCredId}`);

  let resolvedUserId: string | null =
    typeof credSnap?.data.userId === "string" && isValidDocId(credSnap.data.userId)
      ? credSnap.data.userId
      : null;

  let existingUserSnap: { id: string; data: Record<string, unknown> } | null = null;

  if (resolvedUserId) {
    existingUserSnap = await fsGetDoc(`users/${resolvedUserId}`);
    if (!existingUserSnap) resolvedUserId = null;
  }

  if (!resolvedUserId) {
    const byEmail = await fsFindUsersByField("email", googleIdentity.email, 2);
    if (byEmail.length > 0) {
      existingUserSnap = byEmail[0];
      resolvedUserId = byEmail[0].id;
    }
  }

  // Support linking Google to an already authenticated Phone/Email session
  if (!resolvedUserId && existingSessionUid && isValidDocId(existingSessionUid)) {
    const callerSnap = await fsGetDoc(`users/${existingSessionUid}`);
    if (callerSnap) {
      existingUserSnap = callerSnap;
      resolvedUserId = callerSnap.id;
    }
  }

  if (!resolvedUserId) {
    const candidateUid = makeDeterministicUserId("usr_gg", googleIdentity.sub);
    const candidateSnap = await fsGetDoc(`users/${candidateUid}`);
    if (candidateSnap) existingUserSnap = candidateSnap;
    resolvedUserId = candidateUid;
  }

  if (existingUserSnap?.data.accountStatus === "SUSPENDED") {
    throw new SuspendedAccountError(
      typeof existingUserSnap.data.adminNote === "string"
        ? existingUserSnap.data.adminNote
        : null
    );
  }

  const nowTs = fsTimestamp();
  const isNewAccount = !existingUserSnap;

  const mergedPrefs = sanitizeProfilePrefs(
    {
      ...prefs,
      displayName: prefs?.displayName || googleIdentity.name,
    },
    existingUserSnap?.data
  );

  if (existingUserSnap) {
    const updateData: Record<string, unknown> = {
      email: googleIdentity.email,
      lastActiveAt: nowTs,
      updatedAt: nowTs,
    };
    const updateFields = ["email", "lastActiveAt", "updatedAt"];
    if (
      (!existingUserSnap.data.displayName ||
        existingUserSnap.data.displayName === "کاربر روزچین") &&
      googleIdentity.name
    ) {
      updateData.displayName = googleIdentity.name;
      existingUserSnap.data.displayName = googleIdentity.name;
      updateFields.push("displayName");
    }
    existingUserSnap.data.email = googleIdentity.email;
    await fsPatchDoc(`users/${resolvedUserId}`, updateData, updateFields);
  } else {
    const userPayload: Record<string, unknown> = {
      userId: resolvedUserId,
      displayName: mergedPrefs.displayName,
      email: googleIdentity.email,
      phoneNumber: null,
      roleTitle: mergedPrefs.roleTitle,
      bio: mergedPrefs.bio,
      avatarColorIndex: mergedPrefs.avatarColorIndex,
      language: mergedPrefs.language,
      themeMode: mergedPrefs.themeMode,
      accentPalette: mergedPrefs.accentPalette,
      accountStatus: "ACTIVE",
      sessionCount: 1,
      lastActiveAt: nowTs,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    await fsSetDoc(`users/${resolvedUserId}`, userPayload);
    existingUserSnap = { id: resolvedUserId, data: userPayload };
  }

  await fsSetDoc(`auth_credentials/${googleCredId}`, {
    credId: googleCredId,
    provider: "GOOGLE",
    userId: resolvedUserId,
    email: googleIdentity.email,
    googleSub: googleIdentity.sub,
    updatedAt: nowTs,
    createdAt: credSnap?.data.createdAt ?? nowTs,
  });

  // If user also has a phoneNumber, link email in /phone_accounts as well
  const linkedPhone =
    typeof existingUserSnap.data.phoneNumber === "string"
      ? normalizeIranMobile(existingUserSnap.data.phoneNumber)
      : null;
  if (linkedPhone) {
    const pHash = hashPhoneAccountId(linkedPhone);
    const pSnap = await fsGetDoc(`phone_accounts/${pHash}`).catch(() => null);
    if (pSnap) {
      await fsPatchDoc(
        `phone_accounts/${pHash}`,
        { linkedUid: resolvedUserId, linkedEmail: googleIdentity.email, updatedAt: nowTs },
        ["linkedUid", "linkedEmail", "updatedAt"]
      ).catch(() => undefined);
    }
  }

  return {
    isNewAccount,
    user: mapUserDocToPublicDto(resolvedUserId, "GOOGLE", existingUserSnap.data),
  };
}
