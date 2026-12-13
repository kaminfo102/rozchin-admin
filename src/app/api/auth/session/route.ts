import { NextRequest, NextResponse } from "next/server";
import {
  authenticateUserRequest,
  mapUserDocToPublicDto,
  signSessionJwt,
} from "@/lib/serverAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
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

  const { claims, userDoc } = auth;
  const user = userDoc
    ? mapUserDocToPublicDto(claims.sub, claims.provider, userDoc)
    : {
        userId: claims.sub,
        provider: claims.provider,
        displayName: "کاربر روزچین",
        email: claims.email ?? null,
        phoneNumber: claims.phone ?? null,
        roleTitle: null,
        bio: null,
        avatarColorIndex: 0,
        language: "FA",
        themeMode: "LIGHT",
        accentPalette: "MINT",
        accountStatus: "ACTIVE" as const,
        adminNote: null,
      };

  // Refresh token if within 14 days of expiry
  const remainingSec = claims.exp - Math.floor(Date.now() / 1000);
  let accessToken: string | undefined;
  let expiresAtMillis: number | undefined;
  if (remainingSec < 14 * 24 * 60 * 60) {
    const refreshed = signSessionJwt({
      sub: claims.sub,
      provider: claims.provider,
      email: user.email,
      phone: user.phoneNumber,
    });
    accessToken = refreshed.token;
    expiresAtMillis = refreshed.expiresAtMillis;
  }

  return NextResponse.json({
    ok: true,
    user,
    ...(accessToken ? { accessToken, expiresAtMillis } : {}),
  });
}

export async function DELETE() {
  return NextResponse.json({ ok: true });
}
