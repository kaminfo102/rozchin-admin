import { NextResponse } from "next/server";
import {
  dateToMillis,
  isPostgresConfigured,
  pgFetchPublicRemoteConfig,
  pgQuery,
} from "@/lib/postgres";
import { DEFAULT_REMOTE_CONFIG } from "@/lib/remoteConfig";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public read-only live configuration endpoint consumed by the Android app (`rozchin-admin.vercel.app/api/app-config`).
 * Backed directly by PostgreSQL — works globally without VPN or Firebase.
 */
export async function GET() {
  try {
    const configResult = await pgFetchPublicRemoteConfig();
    const { configExists, ...config } = configResult;

    let broadcasts: Array<Record<string, unknown>> = [];
    let banners: Array<Record<string, unknown>> = [];

    if (isPostgresConfigured()) {
      const [bcastRes, bannerRes] = await Promise.all([
        pgQuery(
          `SELECT id, title, body, category, action_label, action_url, target_lang, active, pinned, created_by, created_at
           FROM broadcast_notifications
           WHERE active = TRUE
           ORDER BY pinned DESC, created_at DESC
           LIMIT 40`
        ),
        pgQuery(
          `SELECT id, title, subtitle, badge_text, cta_text, action_type, action_value, image_url,
                  placement, style_variant, accent_hex, priority, target_lang, dismissible, active,
                  starts_at_ms, ends_at_ms, impression_count, click_count, created_by
           FROM promo_banners
           WHERE active = TRUE
           ORDER BY priority DESC, created_at DESC
           LIMIT 40`
        ),
      ]);

      broadcasts = bcastRes.rows.map((r) => ({
        id: String(r.id),
        title: String(r.title ?? ""),
        body: String(r.body ?? ""),
        category: String(r.category ?? "INFO"),
        actionLabel: String(r.action_label ?? ""),
        actionUrl: String(r.action_url ?? ""),
        targetLang: String(r.target_lang ?? "ALL"),
        active: Boolean(r.active),
        pinned: Boolean(r.pinned),
        createdBy: String(r.created_by ?? ""),
        createdAtMillis: dateToMillis(r.created_at as Date | string | null),
      }));

      banners = bannerRes.rows.map((r) => ({
        id: String(r.id),
        title: String(r.title ?? ""),
        subtitle: String(r.subtitle ?? ""),
        badgeText: String(r.badge_text ?? ""),
        ctaText: String(r.cta_text ?? ""),
        actionType: String(r.action_type ?? "NONE"),
        actionValue: String(r.action_value ?? ""),
        imageUrl: String(r.image_url ?? ""),
        placement: String(r.placement ?? "TODAY_TOP"),
        styleVariant: String(r.style_variant ?? "CARD_GRADIENT"),
        accentHex: String(r.accent_hex ?? "#059669"),
        priority: Number(r.priority ?? 0),
        targetLang: String(r.target_lang ?? "ALL"),
        dismissible: r.dismissible !== false,
        active: Boolean(r.active),
        startsAtMillis: Number(r.starts_at_ms ?? 0),
        endsAtMillis: Number(r.ends_at_ms ?? 0),
        impressionCount: Number(r.impression_count ?? 0),
        clickCount: Number(r.click_count ?? 0),
        createdBy: String(r.created_by ?? ""),
      }));
    }

    return NextResponse.json(
      {
        ok: true,
        configExists,
        fetchedAtMillis: Date.now(),
        config,
        broadcasts,
        banners,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        configExists: false,
        fetchedAtMillis: Date.now(),
        config: { ...DEFAULT_REMOTE_CONFIG, updatedAtMillis: 0 },
        broadcasts: [],
        banners: [],
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  }
}
