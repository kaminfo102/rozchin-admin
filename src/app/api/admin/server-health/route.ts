import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest, isEnvAdminConfigured } from "@/lib/adminAuth";
import {
  isPostgresConfigured,
  pgGetServerSmsApiKey,
  pgQuery,
} from "@/lib/postgres";
import { isJwtSecretConfigured } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await authenticateAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const postgresConfigured = isPostgresConfigured();
  let postgresOk = false;
  let backupVaultCount = 0;

  if (postgresConfigured) {
    try {
      await pgQuery("SELECT 1");
      postgresOk = true;
      const bRes = await pgQuery<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM user_backups"
      );
      backupVaultCount = Number(bRes.rows[0]?.cnt ?? 0);
    } catch {
      postgresOk = false;
    }
  }

  const jwtSecretConfigured = isJwtSecretConfigured();
  const envAdminConfigured = isEnvAdminConfigured();
  const smsKeyPresent = Boolean(await pgGetServerSmsApiKey().catch(() => ""));

  return NextResponse.json({
    ok: true,
    postgresConfigured,
    postgresOk,
    jwtSecretConfigured,
    envAdminConfigured,
    smsKeyPresent,
    backupVaultCount,
  });
}
