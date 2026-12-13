import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_EMAIL,
  FIREBASE_WEB_API_KEY,
  FIRESTORE_DATABASE_ID,
  PROJECT_ID,
} from "@/lib/firebase";
import {
  getServerFirestoreAccessToken,
  getServerSmsApiKey,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import { isJwtSecretConfigured } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

async function isAuthorizedAdmin(idToken: string): Promise<boolean> {
  if (!idToken) return false;
  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      FIREBASE_WEB_API_KEY
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      cache: "no-store",
    }
  );
  if (!lookupRes.ok) return false;
  const data = (await lookupRes.json().catch(() => ({}))) as {
    users?: Array<{ email?: string; emailVerified?: boolean }>;
  };
  const user = data.users?.[0];
  if (!user?.email || user.emailVerified !== true) return false;
  if (user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const allowRes = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      PROJECT_ID
    )}/databases/${encodeURIComponent(
      FIRESTORE_DATABASE_ID
    )}/documents/admin_allowlist/${encodeURIComponent(user.email)}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    }
  );
  if (!allowRes.ok) return false;
  const docJson = (await allowRes.json().catch(() => ({}))) as {
    fields?: { active?: { booleanValue?: boolean } };
  };
  return docJson.fields?.active?.booleanValue === true;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const allowed = await isAuthorizedAdmin(idToken).catch(() => false);
  if (!allowed) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const jwtSecretConfigured = isJwtSecretConfigured();
  const serviceAccountEnvPresent = isServerPersistenceConfigured();
  const firestoreAdminTokenOk = serviceAccountEnvPresent
    ? Boolean(await getServerFirestoreAccessToken().catch(() => null))
    : false;
  const smsKeyPresent = Boolean(await getServerSmsApiKey().catch(() => ""));

  return NextResponse.json({
    ok: true,
    jwtSecretConfigured,
    serviceAccountEnvPresent,
    firestoreAdminTokenOk,
    smsKeyPresent,
  });
}
