# پنل مدیریت وب روزچین (Roozchin Admin Panel)

پنل مدیریت خارجی با **Next.js (App Router) + React + TypeScript + Tailwind CSS + Firebase** برای مدیریت زنده تنظیمات اپلیکیشن اندروید روزچین بدون نیاز به انتشار نسخه جدید APK.

## قابلیت‌های مدیریت زنده (`/app_config/settings`)
- فعال یا غیرفعال‌سازی ورود با **جیمیل (Google Sign-In)** و **شماره موبایل (OTP)**
- مدیریت زنده مشخصات قالب **sms.ir** (`smsTemplateName`, `smsTemplateId`, `smsOtpParamName`)
- کنترل دسترسی **همگام‌سازی ابری Firestore** و **بکاپ Google Drive**
- ارسال **اطلاعیه زنده** یا فعال‌سازی **حالت نگهداری (Maintenance Banner)** روی صفحه امروز اپلیکیشن

> **نکته امنیتی:** کلید `SMS_IR_API_KEY` هرگز در این پنل یا دیتابیس Firestore ذخیره نمی‌شود و فقط در بخش **Secrets** اپلیکیشن اندروید (`BuildConfig.SMS_IR_API_KEY`) نگهداری می‌شود. دسترسی نوشتن روی `/app_config/settings` در `firestore.rules` نیز منحصراً برای ایمیل تاییدشده `mirzae.uast@gmail.com` قفل شده است.

---

## راه‌اندازی و اجرا

### ۱. ثبت Web App در Firebase Console
1. وارد پروژه Firebase شوید: `gen-lang-client-0236964086`
2. از بخش **Project Settings → Your apps** گزینه **Add app → Web** را بزنید.
3. از بخش **Authentication → Settings → Authorized domains** دامنه لوکال (`localhost`) و دامنه نهایی (مثل Vercel یا Firebase Hosting) را تایید کنید.

### ۲. ساخت فایل `.env.local`
```bash
cd admin-web
cp .env.local.example .env.local
```
سپس مقادیر `NEXT_PUBLIC_FIREBASE_API_KEY` و `NEXT_PUBLIC_FIREBASE_APP_ID` را از تنظیمات Web App در `.env.local` قرار دهید.

### ۳. اجرا روی سیستم یا انتشار روی Vercel
```bash
npm install
npm run dev
```
سپس آدرس `http://localhost:3000` را باز کنید و با جیمیل `mirzae.uast@gmail.com` وارد شوید.

برای انتشار دائمی می‌توانید پوشه `admin-web` را مستقیماً به **Vercel** متصل کنید و همین متغیرهای محیطی `.env.local` را در بخش Environment Variables وارد نمایید.
