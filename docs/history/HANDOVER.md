# دليل تسليم المشروع (Handover)

آخر تحديث: 2026-10-26 · الفرع `master` · الإصدار المُسلَّم: `c1499a9`

الغرض: كل ما لا يوجد داخل المستودع. الكود وحده لا ينقل ملكية المنتج — البند 2 و3 هما ما يجعل
التسليم تسليمًا فعليًا.

## 1. ما يُسلَّم ككود

| البند | الحالة | الدليل |
|---|---|---|
| الكود الكامل على `master` | ✅ | `git log --oneline -1` |
| CI أخضر على `master` (3 وظائف) | ✅ | `gh run list -R <buyer-owner>/dokan -L 1` |
| بوابات محلية: `tsc` / `lint` / `vitest` | ✅ | `npx tsc --noEmit && npm run lint && npx vitest run` (544 اختبارًا في 46 ملفًا) |
| `npm run env:check` (عقد متغيرات البيئة) | ✅ | كل متغير يقرأه الكود موثّق في `.env.example` |
| لا أسرار داخل المستودع ولا في تاريخه | ✅ | `git grep` على أنماط JWT/AWS/المفاتيح + فحص `-S` في السجل = صفر |
| ترخيص خط Noto Sans Arabic | ✅ | `public/fonts/OFL.txt` (يجب أن يبقى مع الملفات) |
| حزمة الوثائق | ✅ | `README.md`, `ARCHITECTURE.md`, `DATA-MODEL.md`, `DESIGN_SYSTEM.md`, `AGENTS.md`, `docs/adr/`, `docs/audit-2026-10/DEPLOY-RUNBOOK.md`, `POST-DEPLOY-MONITORING.md` |

## 2. الحسابات والبنية التي تنتقل ملكيتها (خارج المستودع)

كلها حاليًا باسم البائع. لا يمكن نقلها بأمر واحد، وتحتاج موافقة/دعوة على كل جهة:

| الأصل | المعرّف | طريقة النقل |
|---|---|---|
| مستودع GitHub | `ammaralmahfood17/dokan` | Settings → Transfer ownership إلى حساب/منظمة المشتري |
| مشروع Vercel | `dokan` · فريق `ammaralmahfood17s-projects` | انقل المشروع إلى فريق المشتري (Project → Settings → Transfer) |
| نطاق `dokanstore.xyz` | مسجّل عبر Vercel، ينتهي 2027-06-11 | ينقل مع مشروع Vercel، أو نقل ملكية النطاق صراحةً |
| مشروع Supabase | `ehbsdfnyetvszjcftaxh` | نقل ملكية المنظمة، أو تصدير القاعدة وإعادة التهيئة على مشروع المشتري |
| Cloudflare Turnstile | site key + secret | إعادة إنشاء المفتاحين على حساب المشتري |
| Sentry | org + project + auth token | إنشاء مشروع المشتري أو نقل الـ org |
| بوت Telegram | `@dokanplatformchat_bot` | BotFather لا ينقل الملكية — إما بوت جديد للمشتري أو بقاء البوت باسم البائع |
| مفاتيح Web Push (VAPID) | زوج المفاتيح في Vercel | يجب توليد زوج جديد؛ المفاتيح القديمة تبقى مرتبطة بمتصفحات البائع |
| مسجّل البريد المعاملاتي | (إن وجد) | حساب المشتري |

## 3. بعد النقل: تدوير كل سر (إلزامي)

نقل الحساب لا يعني إلغاء صلاحية البائع السابقة. دوّر كل ما يلي في يوم التسليم:

1. `SUPABASE_SERVICE_ROLE_KEY` + `ANON_KEY` + كلمة مرور القاعدة (`DATABASE_URL`).
2. `TURNSTILE_SECRET` / `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
3. `HEALTH_TOKEN` (`openssl rand -hex 32`).
4. زوج VAPID.
5. توكن بوت Telegram (BotFather → Revoke) و`TELEGRAM_WEBHOOK_SECRET`.
6. `SENTRY_AUTH_TOKEN` وإعادة ربط DSN.
7. GitHub: إلغاء أي Personal Access Token/Deploy Key قديم، وتشغيل `gh auth logout` محليًا.
8. Vercel: إزالة كل عضو قديم من الفريق والتحقق من نطاق النشر.

القائمة الكاملة للمتغيرات ومصدرها: `.env.example` (موثّق سطرًا بسطر) + `docs/audit-2026-10/DEPLOY-RUNBOOK.md` §1.

## 4. البيانات الموجودة الآن في القاعدة (قرار تجاري، ليس تقنيًا)

- التاجر الحالي: `estikana` فقط (معه موظفون، منتجات، طاولات، طلبات، وجهة تنبيهات Telegram + جهازَي push).
- حساب `fofo@gmail.com` موجود بلا أي صف في `staff_members` — ليس تاجرًا ولا يجب إعادة إنشائه.
- يجب أن يقرر البائع قبل التسليم: هل تنتقل بيانات التاجر مع القاعدة أم تُفرَّغ؟ نقل بيانات تاجر حقيقي
  إلى مشترٍ يحتاج موافقة التاجر. الإجراء: تصدير البيانات للتاجر ثم تشغيل
  `scripts/sweep-test-data.mjs` بعد أخذ نسخة احتياطية.

## 5. ما يخصّ المشتري أن يعيد ضبطه في المستودع

- عناوين الإنتاج مثبّتة في الاختبارات والأدوات: `dokanstore.xyz` و`estikana` في
  `e2e/*`، `lighthouserc.js`، `.env.example`، `scripts/`. لا شيء منها في كود التطبيق، لكن أول
  تشغيل لـ e2e سيصيب موقع البائع إن لم تُحدَّث `E2E_BASE_URL`.
- المخطط: `supabase/migrations/` تُطبَّق بالترتيب عبر `npx supabase db push`؛ CI يبني قاعدة جديدة
  ويشغّل تأكيدات pgTAP للأمان على كل دفعة.
- اختبارات E2E لا تعمل في CI (تعمل مقابل بيئة إنتاج حقيقية وتكتب بيانات) — قبول المشتري يجب أن
  يشمل تشغيلها يدويًا على بيئته.

## 6. تحقّق التسليم (5 دقائق)

```bash
npm ci && npm run env:check && npx tsc --noEmit && npm run lint && npx vitest run
curl -s https://<buyer-domain>/api/health          # {"status":"ok"...}
gh run list -R <buyer-owner>/dokan -L 1            # success
```

بند ناقص واحد متبقٍ: **لا يوجد ملف `LICENSE` ولا عقد نقل ملكية فكرية.** للبيع يجب مستند مكتوب
(Assignment of IP) يحدد ما يُنقل: الكود، التصميم، النطاق، البيانات، والعلامة «دكان».
