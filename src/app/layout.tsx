import type { Metadata } from "next";
import { Vazirmatn } from "next/font/google";
import "./globals.css";

const vazirmatn = Vazirmatn({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "پنل مدیریت روزچین | Roozchin Admin",
  description:
    "پنل مدیریت مستقل تنظیمات ورود، سرویس پیامک sms.ir، فضای پشتیبان ابری، اعلان‌ها و بنرهای اپلیکیشن روزچین",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <body className={`${vazirmatn.className} min-h-screen antialiased`}>
        {children}
      </body>
    </html>
  );
}
