import { NextRequest, NextResponse } from "next/server";
import {
  fsGetDoc,
  fsPatchDoc,
  isServerPersistenceConfigured,
} from "@/lib/firestoreServer";
import { isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    if (!isServerPersistenceConfigured()) {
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

    const snap = await fsGetDoc(`promo_banners/${bannerId}`);
    if (!snap || snap.data.active !== true) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    if (type === "IMPRESSION") {
      const nextCount = Math.max(0, Number(snap.data.impressionCount ?? 0)) + 1;
      await fsPatchDoc(
        `promo_banners/${bannerId}`,
        { impressionCount: nextCount },
        ["impressionCount"]
      );
    } else {
      const nextCount = Math.max(0, Number(snap.data.clickCount ?? 0)) + 1;
      await fsPatchDoc(
        `promo_banners/${bannerId}`,
        { clickCount: nextCount },
        ["clickCount"]
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true, skipped: true });
  }
}
