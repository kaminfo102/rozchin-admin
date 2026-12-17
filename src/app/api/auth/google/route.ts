import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      code: "GOOGLE_AUTH_RETIRED",
      message:
        "ورود با گوگل حذف شده است؛ لطفاً از ورود با شماره موبایل یا حساب ایمیل اختصاصی استفاده کنید.",
    },
    { status: 410 }
  );
}
