import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAdminRequest,
  getAdminBootstrapState,
} from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const state = await getAdminBootstrapState();
    let principal = null;
    if (req.headers.get("authorization")?.startsWith("Bearer ")) {
      principal = await authenticateAdminRequest(req).catch(() => null);
    }
    return NextResponse.json({
      ok: true,
      ...state,
      principal,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        postgresConfigured: false,
        needsSetup: false,
        envAdminConfigured: false,
        adminEmailHint: null,
        principal: null,
      },
      { status: 500 }
    );
  }
}
