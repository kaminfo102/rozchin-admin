import { NextRequest, NextResponse } from "next/server";
import { authenticateAdminRequest } from "@/lib/adminAuth";
import {
  BannerActionType,
  BannerPlacement,
  BannerStyleVariant,
  PromoBannerInput,
  TargetLang,
  makeSafeDocId,
  validatePromoBanner,
} from "@/lib/adminModules";
import { pgLogAdminAction, pgQuery } from "@/lib/postgres";
import { isValidDocId } from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

function sanitizePlacement(val: unknown): BannerPlacement {
  if (
    val === "TODAY_BOTTOM" ||
    val === "CALENDAR_TOP" ||
    val === "GOALS_TOP" ||
    val === "ALL_SCREENS"
  ) {
    return val;
  }
  return "TODAY_TOP";
}

function sanitizeVariant(val: unknown): BannerStyleVariant {
  if (val === "COMPACT_STRIP" || val === "SPOTLIGHT_HERO") return val;
  return "CARD_GRADIENT";
}

function sanitizeActionType(val: unknown): BannerActionType {
  if (val === "URL" || val === "SCREEN") return val;
  return "NONE";
}

function sanitizeTargetLang(val: unknown): TargetLang {
  if (val === "FA" || val === "EN") return val;
  return "ALL";
}

export async function POST(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const rawId = typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined;
    if (rawId && !isValidDocId(rawId)) {
      return NextResponse.json(
        { ok: false, message: "شناسه بنر نامعتبر است." },
        { status: 400 }
      );
    }

    const input: PromoBannerInput = {
      id: rawId,
      title: String(body.title ?? ""),
      subtitle: String(body.subtitle ?? ""),
      badgeText: String(body.badgeText ?? ""),
      ctaText: String(body.ctaText ?? ""),
      actionType: sanitizeActionType(body.actionType),
      actionValue: String(body.actionValue ?? ""),
      imageUrl: String(body.imageUrl ?? ""),
      placement: sanitizePlacement(body.placement),
      styleVariant: sanitizeVariant(body.styleVariant),
      accentHex: String(body.accentHex ?? "#059669"),
      priority: Math.trunc(Number(body.priority) || 0),
      targetLang: sanitizeTargetLang(body.targetLang),
      dismissible: body.dismissible !== false,
      active: body.active !== false,
      startsAtMillis: Math.max(0, Math.trunc(Number(body.startsAtMillis) || 0)),
      endsAtMillis: Math.max(0, Math.trunc(Number(body.endsAtMillis) || 0)),
    };

    const err = validatePromoBanner(input);
    if (err) {
      return NextResponse.json({ ok: false, message: err }, { status: 400 });
    }

    const id = rawId || makeSafeDocId("bn");
    await pgQuery(
      `INSERT INTO promo_banners (
         id, title, subtitle, badge_text, cta_text, action_type, action_value,
         image_url, placement, style_variant, accent_hex, priority, target_lang,
         dismissible, active, starts_at_ms, ends_at_ms, impression_count, click_count,
         created_by, created_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,0,0,$18,NOW(),NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         badge_text = EXCLUDED.badge_text,
         cta_text = EXCLUDED.cta_text,
         action_type = EXCLUDED.action_type,
         action_value = EXCLUDED.action_value,
         image_url = EXCLUDED.image_url,
         placement = EXCLUDED.placement,
         style_variant = EXCLUDED.style_variant,
         accent_hex = EXCLUDED.accent_hex,
         priority = EXCLUDED.priority,
         target_lang = EXCLUDED.target_lang,
         dismissible = EXCLUDED.dismissible,
         active = EXCLUDED.active,
         starts_at_ms = EXCLUDED.starts_at_ms,
         ends_at_ms = EXCLUDED.ends_at_ms,
         updated_at = NOW()`,
      [
        id,
        input.title.trim(),
        input.subtitle.trim(),
        input.badgeText.trim(),
        input.ctaText.trim(),
        input.actionType,
        input.actionValue.trim(),
        input.imageUrl.trim(),
        input.placement,
        input.styleVariant,
        input.accentHex.trim(),
        input.priority,
        input.targetLang,
        input.dismissible,
        input.active,
        input.startsAtMillis,
        input.endsAtMillis,
        admin.email,
      ]
    );

    await pgLogAdminAction({
      actorEmail: admin.email,
      action: rawId ? "UPDATE_PROMO_BANNER" : "CREATE_PROMO_BANNER",
      target: id,
      summary: `بنر «${input.title.trim()}» در جایگاه ${input.placement} ذخیره شد.`,
      severity: "INFO",
    });

    return NextResponse.json({ ok: true, id });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در ذخیره بنر تبلیغاتی." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      id?: unknown;
      active?: unknown;
    };
    const id = String(body.id ?? "").trim();
    if (!isValidDocId(id)) {
      return NextResponse.json(
        { ok: false, message: "شناسه بنر نامعتبر است." },
        { status: 400 }
      );
    }

    const active = Boolean(body.active);
    const updated = await pgQuery<{ title: string }>(
      "UPDATE promo_banners SET active = $1, updated_at = NOW() WHERE id = $2 RETURNING title",
      [active, id]
    );
    if (updated.rowCount === 0) {
      return NextResponse.json(
        { ok: false, message: "بنر موردنظر یافت نشد." },
        { status: 404 }
      );
    }

    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "TOGGLE_PROMO_BANNER",
      target: id,
      summary: `وضعیت بنر «${updated.rows[0]?.title || id}» به ${active ? "فعال" : "متوقف"} تغییر کرد.`,
      severity: "INFO",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در تغییر وضعیت بنر." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await authenticateAdminRequest(req);
    if (!admin) {
      return NextResponse.json(
        { ok: false, message: "نشست مدیریت نامعتبر است." },
        { status: 401 }
      );
    }

    const id = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!isValidDocId(id)) {
      return NextResponse.json(
        { ok: false, message: "شناسه بنر نامعتبر است." },
        { status: 400 }
      );
    }

    const del = await pgQuery<{ title: string }>(
      "DELETE FROM promo_banners WHERE id = $1 RETURNING title",
      [id]
    );
    await pgLogAdminAction({
      actorEmail: admin.email,
      action: "DELETE_PROMO_BANNER",
      target: id,
      summary: `بنر «${del.rows[0]?.title || id}» حذف شد.`,
      severity: "WARNING",
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "خطا در حذف بنر تبلیغاتی." },
      { status: 500 }
    );
  }
}
