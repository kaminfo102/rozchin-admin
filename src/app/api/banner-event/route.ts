import { NextRequest, NextResponse } from "next/server";
import { isPostgresConfigured, pgQuery } from "@/lib/postgres";
import { isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (!isPostgresConfigured()) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const body = (await req.json().catch(() => ({}))) as {
      bannerId?: unknown;
      type?: unknown;
    };
    const bannerId = String(body.bannerId ?? "").trim();
    const type = String(body.type ?? "").trim();
    if (!isValidDocId(bannerId) || (type !== "IMPRESSION" && type !== "CLICK")) {
      return NextResponse.json({ ok: false, message: "Invalid event" }, { status: 400 });
    }

    if (type === "IMPRESSION") {
      await pgQuery(
        "UPDATE promo_banners SET impression_count = impression_count + 1 WHERE id = $1 AND active = TRUE",
        [bannerId]
      );
    } else {
      await pgQuery(
        "UPDATE promo_banners SET click_count = click_count + 1 WHERE id = $1 AND active = TRUE",
        [bannerId]
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true, skipped: true });
  }
}
