import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  dateToMillis,
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
} from "@/lib/postgres";
import { authenticateUserRequest } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

const MAX_VAULT_BACKUP_BYTES = 8 * 1024 * 1024; // 8 MB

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
    const res = await pgQuery(
      "SELECT payload_base64, byte_length, sha256_hex, storage_provider, updated_at FROM user_backups WHERE user_id = $1 LIMIT 1",
      [uid]
    );

    if (res.rows.length === 0 || !res.rows[0].payload_base64) {
      return NextResponse.json({
        ok: true,
        exists: false,
        updatedAtMillis: 0,
        byteLength: 0,
        sha256Hex: "",
        backupBase64: "",
      });
    }

    const row = res.rows[0];
    return NextResponse.json({
      ok: true,
      exists: true,
      updatedAtMillis: dateToMillis(row.updated_at as Date | string | null),
      byteLength: Number(row.byte_length ?? 0),
      sha256Hex: String(row.sha256_hex ?? ""),
      storageProvider: String(row.storage_provider ?? "POSTGRES"),
      backupBase64: String(row.payload_base64),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VAULT_DOWNLOAD_FAILED",
        message: "دریافت نسخه پشتیبان رمزگذاری‌شده از سرور انجام نشد.",
      },
      { status: 500 }
    );
  }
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
    if (!config.driveBackupEnabled) {
      return NextResponse.json(
        {
          ok: false,
          code: "BACKUP_VAULT_DISABLED",
          message: "پشتیبان‌گیری ابری رمزگذاری‌شده موقتاً از پنل مدیریت غیرفعال است.",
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

    const body = (await req.json().catch(() => ({}))) as {
      backupBase64?: unknown;
      sha256Hex?: unknown;
    };

    const rawB64 = String(body.backupBase64 ?? "").replace(/\s+/g, "");
    if (!rawB64 || rawB64.length > Math.ceil(MAX_VAULT_BACKUP_BYTES * 1.4)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_PAYLOAD",
          message: "حجم فایل پشتیبان نامعتبر یا بیش از حد مجاز (۸ مگابایت) است.",
        },
        { status: 400 }
      );
    }

    const decoded = Buffer.from(rawB64, "base64");
    if (decoded.length === 0 || decoded.length > MAX_VAULT_BACKUP_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_PAYLOAD",
          message: "ساختار فایل پشتیبان معتبر نیست.",
        },
        { status: 400 }
      );
    }

    const computedSha = crypto.createHash("sha256").update(decoded).digest("hex");
    const providedSha = String(body.sha256Hex ?? "").trim().toLowerCase();
    if (providedSha && providedSha !== computedSha) {
      return NextResponse.json(
        {
          ok: false,
          code: "CHECKSUM_MISMATCH",
          message: "تطابق هش فایل پشتیبان تایید نشد؛ لطفاً دوباره آپلود کنید.",
        },
        { status: 400 }
      );
    }

    const normalizedBase64 = decoded.toString("base64");
    const uid = auth.claims.sub;

    await pgQuery(
      `INSERT INTO user_backups (user_id, payload_base64, byte_length, sha256_hex, storage_provider, updated_at)
       VALUES ($1, $2, $3, $4, 'POSTGRES', NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         payload_base64 = EXCLUDED.payload_base64,
         byte_length = EXCLUDED.byte_length,
         sha256_hex = EXCLUDED.sha256_hex,
         storage_provider = 'POSTGRES',
         updated_at = NOW()`,
      [uid, normalizedBase64, decoded.length, computedSha]
    );

    return NextResponse.json({
      ok: true,
      byteLength: decoded.length,
      sha256Hex: computedSha,
      updatedAtMillis: Date.now(),
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: "VAULT_UPLOAD_FAILED",
        message: "ذخیره نسخه پشتیبان رمزگذاری‌شده در سرور انجام نشد.",
      },
      { status: 500 }
    );
  }
}
