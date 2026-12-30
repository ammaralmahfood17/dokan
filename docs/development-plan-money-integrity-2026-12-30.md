# خطة إصلاح سلامة المال والفاتورة — 2026-12-30

> الشجرة: `master` · `f718463` · الشجرة نظيفة (لا تعديلات غير محفوظة).
> البوابات اليوم: `npx tsc --noEmit` = 0 · `npm run lint` = 0 · `npm test` = 821/821 · الـ migrations 118 = 118 في قاعدة الإنتاج.
> كل رقم في هذا الملف **مقيس** من الإنتاج (`DATABASE_URL` في `.env.local`) في هذه الجلسة، إلا ما وُسم «هدف».

## 0. العيوب المقيسة (F1…F5)

| ID | الخطورة | العيب | الدليل المقيس |
|---|---|---|---|
| F1 | 🔴 عالية | فاتورة الطاولة بعد إغلاق الجلسة ترجع **كل طلبات الطاولة** بدل جلسة الطلب | `GET /api/public/service-request-status?id=3b093103…` (طاولة 5) يردّ `total: 56.6` · 22 سطرًا · 220 طلبًا، والصحيح `2.8` · 6 طلبات (جلسة `06a76570` 18:57→21:05) |
| F2 | 🟠 متوسطة | `collect_table_session` يضبط `paid_at` بلا `amount_paid` | 781 من 1095 فاتورة (`71%`) فيها `amount_paid = 0` مع `gross > 0` (مثال `20261229-00138`: gross 0.900 · paid 0.000) و55 طلبًا في 29 ديسمبر كذلك |
| F3 | 🟠 متوسطة | لقطة الفاتورة تُصدر **قبل** كتابة سطر الـ ledger ⇒ طريقة الدفع مفقودة في كل الفواتير | `1095/1095` فاتورة `payment_methods = null`؛ فاتورة `20261229-00164` لها سطر `order_payments` فعلي و`payment_methods` فيها null |
| F4 | 🟡 منخفضة | `maybe_autoclose_settled_session` يعدّ طلبات الفاتورة المفتوحة بـ`table_id` بلا حدّ جلسة | طلب فاتورة قديم عالق على نفس الطاولة يمنع إغلاق جلسة لاحقة (حاليًا 0 صفوف عالقة) |
| F5 | 🟡 منخفضة | بوابة LCP الليلية متذبذبة | نفس الـsha `f718463`: رسب 12:15 (`/` 2677>2500 · منيو 3184>2900) ونجح 11:05؛ قياس محلي: 2146 / 2349 |

**الفحوص السليمة (لا تُفترض، تُسجّل):** `order_items` = `orders.total_amount` في 3548/3548 · لا `amount_paid > total` · لا طلب غير منتهٍ > 12 ساعة · 0 جلسة/طلب فاتورة عالق · 118 migration مطابقة للـledger · Sentry: لا خطأ جديد من 22 ديسمبر · prod 200 على `/`, `/estikana`, `/api/health/live`.

---

## 1. القرارات التي توقف الخطة (للمالك)

1. **لقطات الفواتير التاريخية (1095)**: هل نصلحها أم لا؟
   - **الموصى به (أ):** إصلاح للأمام فقط — الفواتير الصادرة وثائق مجمّدة و`hash` مربوط بها؛ من عدّلها كسر التحقق من نسخة مطبوعة.
   - (ب): سكربت إصلاح يعيد بناء `payload` و`hash` لنفس الرقم و`issued_at` (الموجة 6، لا تُنفّذ إلا بموافقة).
2. **بوابة LCP (F5)**: الموصى به تحويل `largest-contentful-paint` إلى `warn` وجعل بوابة المستخدم الحقيقي هي `scripts/cwv-report.mjs` (p75 ميداني > 2500 = فشل) في نفس الـworkflow. البديل: رفع الحد إلى 3200/3500 بلا إشارة ميدانية.

---

## 2. ترتيب النشر (قاعدة ثابتة من `references/migration-gates.md`)

كل migration جديد يبدأ في `supabase/pending/` (لا `migrations/`) ← يُختبر على الـFresh database job ← بموافقة: `git mv` + سطر في `APPROVED.txt` + صف في `docs/audit-2026-10/MIGRATION-MANIFEST.md` ← push الـmigration **وحده** ← انتظار أثره في الإنتاج (poll على `pg_proc`) ← ثم push كود التطبيق. لا عكس.

**الموجات 1 و2 تلمسان نفس الدالة (`collect_table_session`) ⇒ تُدمجان في migration واحد**: `20261230…_collect_tender_first_and_amount_paid.sql`.

---

## 3. الموجات

### الموجة 0 — تحضير (10 دقائق)
- `git switch -c fix/money-integrity-20261230` من `f718463`.
- حفظ خطّ الأساس في `.hermes-scratch/money-baseline.txt`:
  ```bash
  psql "$DATABASE_URL" -Atc "select count(*) from invoices where kind='invoice'"
  psql "$DATABASE_URL" -Atc "select count(*) from invoices where (payload->'totals'->>'amount_paid')::numeric=0"
  psql "$DATABASE_URL" -Atc "select count(*) from orders where paid_at is not null and amount_paid=0"
  ```
- نسخ جسم الدوال **من الإنتاج** لا من الملفات:
  ```bash
  for f in "collect_table_session(uuid,text)" "mark_order_paid(uuid,text)" "maybe_autoclose_settled_session(uuid)"; do
    psql "$DATABASE_URL" -Atc "select pg_get_functiondef('public.$f'::regprocedure)" > ".hermes-scratch/live-$(echo $f|cut -d'(' -f1).sql"
  done
  ```
  (تذكير: الناتج ينتهي `$function$` بلا `;` — أضفها قبل أي `revoke`.)

### الموجة 1 — 🔴 F1: الفاتورة تتبع جلستها (كود فقط، بلا DDL)

**الملف:** `src/lib/table-bill-orders.ts` (جديد) + `src/app/api/public/service-request-status/route.ts`.

1. استخراج منطق اختيار الجلسة إلى دالة نقية قابلة للاختبار:
   ```ts
   // تُختار الجلسة التي كانت مفتوحة وقت طلب الفاتورة (sr.created_at)، لا «أحدث جلسة مفتوحة»
   export function pickBillSession<T extends { opened_at: string; closed_at: string | null }>(
     sessions: T[], requestCreatedAt: string
   ): T | null { … }   // opened_at <= at && (closed_at is null || closed_at >= at)، الأحدث opened_at
   ```
2. في `loadSessionOrders(supabase, tableId, projectId, requestCreatedAt)`:
   - استعلام `table_sessions` بشرط `.lte('opened_at', requestCreatedAt)` و`.or(\`closed_at.is.null,closed_at.gte.${requestCreatedAt}\`)` مرتب `opened_at desc` حدّ 1.
   - **إن لم توجد جلسة ⇒ `return []`** (لا `return` بلا فلترة كما اليوم).
   - طلبات الجلسة: `.eq('table_id', tableId).eq('project_id', projectId).neq('status','cancelled').gte('created_at', session.opened_at)` **و** إن كان `session.closed_at` غير null: `.lte('created_at', session.closed_at)`.
   - مرّر `row.created_at` من صف الطلب (أضفه إلى `.select`) إلى الدالة.
3. **لا** نعتمد على `orders.session_id` كفلتر وحيد: 26/3708 طلب فيها `session_id` فارغ؛ نافذة الوقت تحافظ على سلوك اليوم عند وجود جلسة مفتوحة حرفيًا.
4. **اختبارات وحدة** `src/lib/table-bill-orders.test.ts`: طلب داخل الجلسة المفتوحة · طلب بعد الإغلاق (تُختار الجلسة القديمة لا الجديدة) · جلسة أُغلقت ثم أُعيد فتحها لضيف آخر بعد الطلب (تُستبعد الجديدة) · لا جلسة ⇒ `null` ⇒ فاتورة فارغة · طلب قبل أي جلسة.
5. **التحقق بعد النشر** (نفس الطلب الحقيقي):
   ```bash
   curl -s "https://dokanstore.xyz/api/public/service-request-status?projectSlug=estikana&id=3b093103-6f21-4c1f-8d00-c30b5bbf7b40" | jq '.bill.total'   # المطلوب 2.8
   ```
   وفحص معاكس: فاتورة جلسة **مفتوحة** لا تتغير قيمتها عن اليوم (قبل/بعد على طاولة مفتوحة إن وُجدت).
6. **التراجع:** commit واحد للـroute + الـlib؛ لا schema.

### الموجة 2+3 — 🟠 F2 + 🟠 F3: سطر الدفع أولًا و«المدفوع» لا يعود صفرًا (migration واحد)

**الملف:** `supabase/pending/20261230120000_collect_tender_first_and_amount_paid.sql`
(يكتب `collect_table_session` و`mark_order_paid` من جسميهما الحيّين، بنفس التوقيع والـgrants.)

**أ) `collect_table_session`** — الحلقة تُقلب: كتابة `order_payments` **قبل** `update orders set paid_at`:
```sql
for r in
  select id, total_amount, payment_method, project_id
    from public.orders
   where session_id = p_session_id and paid_at is null
     and status <> 'cancelled' and service_type is null
   for update
loop
  insert into public.order_payments (project_id, order_id, method, amount, created_by)
  select r.project_id, r.id, coalesce(r.payment_method, v_method, 'other'), r.total_amount, auth.uid()
   where r.total_amount > 0
     and not exists (select 1 from public.order_payments p where p.order_id = r.id and not p.is_change);

  update public.orders
     set paid_at = now(),
         payment_method = coalesce(v_method, payment_method),
         amount_paid = case when amount_paid = 0 then total_amount else amount_paid end
   where id = r.id;

  v_count := v_count + 1;
  v_amount := v_amount + coalesce(r.total_amount, 0);
  insert into public.order_audit_logs (order_id, project_id, event, actor_user_id, metadata)
  values (r.id, v_project, 'payment_collected', auth.uid(), jsonb_build_object(…كما اليوم…));
end loop;
```
(القفل موجود أصلًا على صف الجلسة `for update`؛ لا حاجة لقفل إضافي. `orders_protect_amounts` يحمي `total_amount` فقط فلا يعترض على `amount_paid`.)

**ب) `mark_order_paid`** — مسار «غير مدفوع»: نقل كتلة `insert into public.order_payments` إلى **قبل** `update orders set paid_at`. مسار «مدفوع سابقًا» يبقى كما هو (الفاتورة صدرت ولا تُعاد).

**ج) backfill في نفس الملف (idempotent):**
```sql
update public.orders
   set amount_paid = total_amount
 where paid_at is not null and amount_paid = 0 and total_amount > 0;
```
يتوقّع أثره: 781 صفًا (يُطبع العدد الفعلي). لا يُحرّك `total_amount`، لا يطلق `orders_issue_invoice_trg` (يشتغل على `update of paid_at` فقط).

**د) لماذا يُصلح هذا F3:** `orders_issue_invoice_trg` = `after update of paid_at when old null and new not null` ⇒ يصبح سطر الدفع موجودًا وقت الإصدار في اللقطتين الجديدتين ⇒ `payment_methods` غير null و`amount_paid = gross`.

**هـ) اختبار pgTAP** `supabase/tests/phase44_collect_tender_and_invoice.sql`:
- تهيئة جلسة + طلب غير مدفوع (fixture) ← `collect_table_session` ← تأكيد: `amount_paid = total_amount` · سطر ledger واحد · لقطة الفاتورة `payment_methods` غير null و`amount_paid = gross`.
- إعادة بناء نفس السيناريو لـ`mark_order_paid` (طلب مفرد).
- تأكيد `has_function_privilege('anon', …) = false` للدالتين + `prosrc LIKE '%amount_paid = case when amount_paid = 0%'` (قاعدة: أي rewrit يحدّث الـpattern في نفس الـcommit).
- **بدون Docker محليًا:** شغّل كتلة `DO $$` على replica الـpodman أو أرسلها للـFresh database job.

**و) التحقق بعد التطبيق (الإنتاج):**
```sql
select count(*) from invoices where kind='invoice'
  and (payload->'totals'->>'payment_methods') is null;         -- لا يزيد عن خط الأساس؛ يتوقف بعد أول طلب مدفوع
select amount_paid, total_amount from orders where id = '<أول طلب مقبوض بعد النشر>';  -- متساويان
```

### الموجة 4 — 🟡 F4: الطلب العالق لا يمنع إغلاق جلسة لاحقة
- **الملف:** `supabase/pending/20261230120100_autoclose_open_bills_scoped_to_session.sql`
- في `maybe_autoclose_settled_session` (من الجسم الحيّ) أضف إلى استعلام `v_open_bills`:
  ```sql
  and created_at >= v_session.opened_at
  ```
  و`created_at <= coalesce(v_session.closed_at, now())` غير لازم (الجلسة مفتوحة).
- pgTAP `phase45_autoclose_stale_bill.sql`: طلب فاتورة قديم غير محلول من جلسة سابقة + جلسة جديدة مستوفاة الشروط ⇒ تُغلق.
- **بديل أقل تعقيدًا** (إن رفض المالك DDL آخر): عند إغلاق الجلسة يُحلّ طلبات الفاتورة المفتوحة التابعة لها — تترك مسارًا أوسع أثرًا؛ لا أنصح به.

### الموجة 5 — 🟡 F5: بوابة LCP
- **الملف:** `lighthouserc.js` + `.github/workflows/quality-watch.yml`.
- `largest-contentful-paint` → `'warn'` في الفرعين (كما TBT) مع تعليق يذكر القياس: نفس الـsha 2677–3184، محليًا 2146/2349.
- إضافة خطوة `node scripts/cwv-report.mjs` (يخرج بـ1 عند تجاوز p75 الميداني 2500 للمنيو / 1800 للاندنج) إلى مهمة lighthouse — `DATABASE_URL` متاح كسرّ في الـworkflow (يتطلب إضافته كـsecret إن لم يكن).
- المكسب: الأحمر الليلي يصبح له معنى (حقيقي للمستخدم)، والـbytes/CLS/a11y تبقى صلبة.

### الموجة 6 — اختيارية، **بقرار المالك**: لقطات الفواتير التاريخية (قرار 1‑ب)
- سكربت `scripts/repair-invoice-snapshots.mjs --dry-run`: يعيد حساب `payload` (totals من `orders.amount_paid` + `order_payments`) لكل فاتورة `kind='invoice'` فيها `payment_methods` null، ويطبع: الرقم، القديم→الجديد، `hash` الجديد، العدد.
- بلا `--apply` لا يكتب شيئًا. التطبيق: تحديث `payload` و`hash` فقط (نفس `number`/`issued_at`/`id`)، وصف في `order_audit_logs` أو جدول تدقيق.
- إنفاذ: **لا** مسح لـ`invoices` بلا نسخة `pg_dump` أولًا.

---

## 4. خريطة التغطية (عيب ← موجة ← البوابة التي تسكره)

| العيب | الموجة | البوابة |
|---|---|---|
| F1 فاتورة الطاولة بعد الإغلاق | 1 | `table-bill-orders.test.ts` (5 حالات) + curl على الطلب الحقيقي = 2.8 |
| F2 `amount_paid = 0` | 2 | `phase44` pgTAP + `orders.amount_paid = total` بعد أول قبض + backfill count |
| F3 `payment_methods` null | 2 | `phase44` على لقطة الفاتورة + استعلام «فواتير بلا طريقة دفع» لا يزيد |
| F4 طلب عالق يمنع الإغلاق | 4 | `phase45` pgTAP |
| F5 LCP متذبذب | 5 | `cwv-report` p75 ميداني كبوابة + LCP تحذير |

**الحدود:** لا شيء من هذا يحتاج بيانات ميدانية جديدة؛ F5 هو الوحيد الذي يبدّل «بوابة مختبر» بـ«بوابة مستخدم حقيقي».

---

## 5. ترتيب التنفيذ (ملخّص)

1. موجة 0 (فرع + خط أساس) → 2. موجة 1 (كود F1، اختبار وحدة، push) → 3. موجتا 2+3 (migration واحد `pending` → CI → موافقة → push → استعلام تحقق) → 4. موجة 4 (migration ثانٍ، نفس المسار) → 5. موجة 5 (workflow) → 6. موجة 6 بانتظار قرار المالك.

**بوابات قبل كل push:** `npx tsc --noEmit` · `npm run lint` · `npm test` · `node scripts/check-migration-approval.mjs` (بعد `git add -N` للـmigration) · `node scripts/check-migration-naming.mjs` · `node scripts/check-env-contract.mjs` (لا env جديد في هذه الخطة).

---

## 6. سجل التنفيذ

_لم تُنفّذ أي موجة بعد — هذا مستند خطة._

| الموجة | الحالة | التاريخ | الدليل |
|---|---|---|---|
| 0 | ✅ (الفرع أُلغي — `master` هو الفرع الوحيد بقرار المالك) | 2026-12-30 | خط الأساس محفوظ |
| 1 | ✅ منشورة ومتحقَّقة | 2026-12-30 | `7c0156b` · 829/829 اختبار · الطلب الحقيقي صار 2.8 |
| 2+3 | ✅ منشورة ومتحقَّقة | 2026-12-30 | `ec42994` · migration `20261230120000` مطبَّق · 0 طلب amount_paid=0 |
| 4 | ✅ منشورة ومتحقَّقة | 2026-12-30 | `9215765` · migration `20261230120100` مطبَّق |
| 5 | ✅ | 2026-12-30 | `c4b228c` · Quality watch أخضر (`52779344417`) · LCP تحذير + بوابة p75 ميداني |
| 6 | ✅ منفَّذة 2026-12-30 | 2026-12-30 | `00f4960` · سكربت `scripts/repair-invoice-snapshots.mjs` · 1095 فاتورة: 0 methods null · 0 «مدفوع 0» · 0 hash خاطئ |

### سجل التنفيذ — الموجة 1 (`7c0156b`)

- `src/lib/table-bill-orders.ts`: `pickBillSession` (الجلسة المفتوحة وقت `sr.created_at`) و`sessionOrderBounds`.
- `service-request-status/route.ts`: يختار الجلسة بالوقت، يقيّد الطلبات بنافذة الجلسة + `project_id`، وبلا جلسة ⇒ `[]`.
- قياس: `tsc` 0 · `eslint` 0 · `npm test` **829/829** (8 اختبارات جديدة).
- التحقق من الإنتاج بعد النشر (17:27 UTC): نفس الطلب `3b093103…` — قبل: `56.6` / 22 سطرًا، بعد: `2.8` / 7 أسطر.
- انحراف عن الخطة: الموجة 0 قالت فرعًا — قرار المالك الثابت أن `master` هو الفرع الوحيد، فالدَّفع كان على `master` مباشرة.

### سجل التنفيذ — الموجة 2+3 (`b5677b3` pending ← `ec42994` approved)

- migration `20261230120000_collect_tender_first_and_amount_paid.sql`: كتابة `order_payments` قبل `update paid_at` في `collect_table_session` و`mark_order_paid`، و`amount_paid` يُملأ، وbackfill 781 صفًا.
- إثبات replica (podman `dokan-pg`): قبل → `amount_paid=0` و`payment_methods=null`؛ بعد → 3 طلبات `paid=total`، فاتورة الجمع `2.5 / benefitpay`، فاتورة المفرد `1.2 / cash`.
- dry-run على الإنتاج داخل `ROLLBACK`: `UPDATE 781` → المتبقي 0 → التراجع أعاد 781.
- CI من الصفر (`52774205753`): طُبّق من `pending` و`phase44` PASS — `Files=51, Tests=386, Result: PASS`.
- بعد التطبيق (17:59 UTC): `schema_migrations` فيه `20261230120000`، الدالتان فيهما `amount_paid = case when amount_paid = 0`، و`zero_paid_left = 0` · `paid_eq_total = 2083`.
- الفواتير الصادرة تبقى كما هي (1095 فيها `payment_methods` null) — قرار الموجة 6.

### سجل التنفيذ — الموجة 4 (`9215765`)

- migration `20261230120100_autoclose_open_bills_scoped_to_session.sql`: `created_at >= v_session.opened_at` في عدّ طلبات الفاتورة المفتوحة.
- replica: قبل → `closed_at = null` (محجوبة بالطلب العالق)؛ بعد → أُغلقت تلقائيًا.
- dry-run على الإنتاج داخل `ROLLBACK`: patched=t · تطبيق ثانٍ idempotent · rollback=f.
- CI من الصفر (`52776212678`): `phase45` PASS — `Files=52, Tests=390`.
- بعد التطبيق (18:19 UTC): الـledger فيه `20261230120100` والدالة تحمل الشرط الجديد.

### سجل التنفيذ — الموجة 5 (`c4b228c`)

- `lighthouserc.js`: `largest-contentful-paint` صار `warn` في الفرعين (القياس 2677–3245ms على نفس الـsha مقابل 2146/2349ms محليًا).
- `quality-watch.yml`: خطوة `Core Web Vitals (field p75)` = `node scripts/cwv-report.mjs` مع `CWV_WINDOW_DAYS=30`؛ أُضيف السرّ `DATABASE_URL` للمستودع (لازِم لأن عيّنة web-vitals 1 من 10 ⇒ نافذة 7 أيام ما فيها مسار > 20 عيّنة).
- تشغيل Quality watch استدعاء يدوي (`52779344417`) على `c4b228c` = **success**؛ LCP ظهر تحذيرًا لا خطأ، وخطوة الـp75 الميداني عملت (49 صفًا داخل الميزانية، بلا خرق).
- ملاحظة: السر الجديد يمنح الـrunner قراءة القاعدة بـ`postgres` — نفس ما يفعله `SUPABASE_SERVICE_ROLE_KEY` الموجود أصلًا.

### الموجة 6 — مفتوحة بقرار المالك

الفواتير الصادرة القديمة (1095، منها 781 `amount_paid=0` و1095 `payment_methods=null`) لم تُلمس: إصلاحها للأمام فقط كما في القرار الموصى به. سكربت الإصلاح التاريخي (`--dry-run`) جاهز للكتابة إن أردت العكس.

### سجل التنفيذ — الموجة 6 (`00f4960`) — 2026-12-30

- قرار المالك: إصلاح اللقطات التاريخية (اختيار «1»).
- `scripts/repair-invoice-snapshots.mjs`: dry-run افتراضيًا؛ يعيد كتابة `totals.amount_paid` و`totals.payment_methods` فقط من `orders.amount_paid` + `order_payments` (fallback `orders.payment_method`) ويعيد حساب `hash = sha256(payload::text)` داخل Postgres؛ `--apply` يكتب نسخة احتياطية في `.hermes-scratch/` أولًا.
- التطبيق: 1095 فاتورة أُصلحت (781 amount_paid، 1095 method)؛ بعده: `bad_hash=0` · `null_methods=0` · `zero_paid=0`.
