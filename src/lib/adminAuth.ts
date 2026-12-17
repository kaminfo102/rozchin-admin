import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { AdminRole } from "@/lib/adminModules";
import { isPostgresConfigured, pgQuery } from "@/lib/postgres";
import {
  b64UrlDecode,
  b64UrlEncode,
  getSigningKey,
  hashPasswordScrypt,
  normalizeEmail,
  normalizeIranMobile,
  verifyPasswordScrypt,
} from "@/lib/serverAuth";

export interface AdminJwtClaims {
  scope: "roozchin_admin";
  sub: string;
  role: AdminRole;
  label: string;
  iat: number;
  exp: number;
}

export interface AdminPrincipal {
  email: string;
  role: AdminRole;
  label: string;
  phoneNumber: string;
}

function getEnvAdminEmail(): string {
  const raw = process.env.ADMIN_EMAIL?.trim() || "";
  return normalizeEmail(raw) || "admin@roozchin.local";
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || "";
}

function getEnvAdminPasswordHash(): string {
  return process.env.ADMIN_PASSWORD_HASH?.trim() || "";
}

function getEnvAdminPhone(): string | null {
  const raw = process.env.ADMIN_PHONE?.trim() || "";
  return raw ? normalizeIranMobile(raw) : null;
}

export function isEnvAdminConfigured(): boolean {
  return getEnvAdminPasscode().length >= 6 || getEnvAdminPasswordHash().length >= 20;
}

export async function getAdminBootstrapState(): Promise<{
  postgresConfigured: boolean;
  needsSetup: boolean;
  envAdminConfigured: boolean;
  adminEmailHint: string | null;
}> {
  const postgresConfigured = isPostgresConfigured();
  const envConfigured = isEnvAdminConfigured();
  if (!postgresConfigured) {
    return {
      postgresConfigured: false,
      needsSetup: false,
      envAdminConfigured: envConfigured,
      adminEmailHint: null,
    };
  }

  const countRes = await pgQuery<{ cnt: number }>(
    "SELECT COUNT(*)::int AS cnt FROM admin_users WHERE active = TRUE AND password_hash <> ''"
  );
  const dbCount = Number(countRes.rows[0]?.cnt ?? 0);
  const needsSetup = !envConfigured && dbCount === 0;

  return {
    postgresConfigured: true,
    needsSetup,
    envAdminConfigured: envConfigured,
    adminEmailHint: envConfigured ? getEnvAdminEmail() : null,
  };
}

export function verifyEnvPasscode(rawPassword: string): boolean {
  const envHash = getEnvAdminPasswordHash();
  if (envHash) {
    if (verifyPasswordScrypt(rawPassword, envHash)) return true;
  }
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const a = crypto.createHash("sha256").update(rawPassword, "utf8").digest();
    const b = crypto.createHash("sha256").update(envPasscode, "utf8").digest();
    return crypto.timingSafeEqual(a, b);
  }
  return false;
}

export async function authenticateAdminByPassword(
  rawEmail: string,
  rawPassword: string
): Promise<AdminPrincipal | null> {
  const email = normalizeEmail(rawEmail);
  if (!email || !rawPassword) return null;

  // Configured env super-admin overrides any claimed fallback hash
  const envEmail = getEnvAdminEmail();
  if (isEnvAdminConfigured() && email === envEmail && verifyEnvPasscode(rawPassword)) {
    return {
      email,
      role: "SUPER_ADMIN",
      label: "مدیر ارشد سیستم",
      phoneNumber: getEnvAdminPhone() || "",
    };
  }

  if (!isPostgresConfigured()) return null;
  const res = await pgQuery(
    "SELECT email, label, role, password_hash, phone_number, active FROM admin_users WHERE email = $1 LIMIT 1",
    [email]
  );
  const row = res.rows[0];
  if (!row || row.active !== true) return null;
  const hash = String(row.password_hash ?? "");
  if (!hash || !verifyPasswordScrypt(rawPassword, hash)) return null;

  const role: AdminRole =
    row.role === "SUPER_ADMIN" || row.role === "ADMIN" ? row.role : "MODERATOR";
  return {
    email: String(row.email),
    role,
    label: String(row.label || "مدیر"),
    phoneNumber: String(row.phone_number || ""),
  };
}

export async function findActiveAdminByPhone(
  normalizedMobile: string
): Promise<AdminPrincipal | null> {
  const envPhone = getEnvAdminPhone();
  if (envPhone && envPhone === normalizedMobile && isEnvAdminConfigured()) {
    return {
      email: getEnvAdminEmail(),
      role: "SUPER_ADMIN",
      label: "مدیر ارشد سیستم",
      phoneNumber: envPhone,
    };
  }

  if (!isPostgresConfigured()) return null;
  const res = await pgQuery(
    "SELECT email, label, role, phone_number, active FROM admin_users WHERE phone_number = $1 AND active = TRUE LIMIT 1",
    [normalizedMobile]
  );
  const row = res.rows[0];
  if (!row) return null;
  const role: AdminRole =
    row.role === "SUPER_ADMIN" || row.role === "ADMIN" ? row.role : "MODERATOR";
  return {
    email: String(row.email),
    role,
    label: String(row.label || "مدیر"),
    phoneNumber: String(row.phone_number || normalizedMobile),
  };
}

export function signAdminJwt(
  principal: AdminPrincipal,
  ttlSeconds = 8 * 60 * 60
): { token: string; expiresAtMillis: number } {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  const payload: AdminJwtClaims = {
    scope: "roozchin_admin",
    sub: principal.email,
    role: principal.role,
    label: principal.label,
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

export function verifyAdminJwt(token: string): AdminJwtClaims | null {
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
    ) as AdminJwtClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      payload.scope !== "roozchin_admin" ||
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function authenticateAdminRequest(
  req: NextRequest
): Promise<AdminPrincipal | null> {
  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const claims = verifyAdminJwt(token);
  if (!claims) return null;

  const envEmail = getEnvAdminEmail();
  if (isEnvAdminConfigured() && claims.sub === envEmail) {
    return {
      email: envEmail,
      role: "SUPER_ADMIN",
      label: claims.label || "مدیر ارشد سیستم",
      phoneNumber: getEnvAdminPhone() || "",
    };
  }

  if (!isPostgresConfigured()) return null;
  const res = await pgQuery(
    "SELECT email, label, role, phone_number, active FROM admin_users WHERE email = $1 LIMIT 1",
    [claims.sub.toLowerCase()]
  ).catch(() => null);
  const row = res?.rows[0];
  if (!row || row.active !== true) return null;

  const role: AdminRole =
    row.role === "SUPER_ADMIN" || row.role === "ADMIN" ? row.role : "MODERATOR";
  return {
    email: String(row.email),
    role,
    label: String(row.label || "مدیر"),
    phoneNumber: String(row.phone_number || ""),
  };
}

export function hashAdminPassword(rawPassword: string): string {
  return hashPasswordScrypt(rawPassword);
}
