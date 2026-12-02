# صيدلية أيمن على Cloudflare (الخطة المجانية)

نفس المتجر والأدمن وسيرفر الطلبات اللي على Vercel، مبنية لـ Cloudflare Workers:

| Worker | الملف | الدومينات |
|---|---|---|
| `balyiq` | `wrangler.store.jsonc` | `balyiq.site`، `api.balyiq.site`، رابط تجريبي `balyiq.<account>.workers.dev` |
| `balyiq-admin` | `wrangler.admin.jsonc` | `admin.balyiq.site`، رابط تجريبي `balyiq-admin.<account>.workers.dev/<ADMIN_PATH_KEY>` |

- **البناء:** `bash cloudflare/build.sh` من جذر المستودع (يبني React مع `REACT_APP_HOST=cloudflare`، يسوي نسخ WebP للصور بـ `/_img/<عرض>/...`، وينسخ `ph-api` جنب الـ Worker).
- **النشر:** `cd cloudflare && npx wrangler deploy -c wrangler.store.jsonc` (ونفسه للأدمن).
- **الطلبات** تنحفظ بقاعدة D1 اسمها `balyiq-orders` (مجانية وما تحتاج بطاقة). `shims/vercel-blob.js` يعوّض Vercel Blob، فكود `ph-api` نفسه ما تغيّر.
- **الأسرار** (تنضاف من لوحة Cloudflare كـ Secret، مو بالكود): `ADMIN_PASSWORD`، `ADMIN_PATH_KEY`، `ADMIN_URL`، `STORE_GITHUB_TOKEN`، `GROQ_API_KEY` على `balyiq`، و `ADMIN_PATH_KEY` على `balyiq-admin`.
- **نقل الطلبات القديمة:** `POST /api/import` (للأدمن فقط) ياخذ `{ orders: [...] }` من السيرفر القديم وما يكرر طلب موجود.
- بوت واتساب للطلبات (الملغي) و Web Push مو مفعّلين هنا.

## إعداد Cloudflare (Workers Builds)

- العامل `balyiq` (المتجر + API): الفرع `cloudflare`، أمر البناء `bash cloudflare/build.sh`، أمر النشر `cd cloudflare && npx wrangler deploy -c wrangler.store.jsonc`.
- العامل `balyiq-admin` (لوحة الإدارة): نفس أمر البناء، أمر النشر `cd cloudflare && npx wrangler deploy -c wrangler.admin.jsonc`.
- قاعدة البيانات: D1 باسم `balyiq-orders`.

## قبل التحويل

- طلبات التجربة على الرابط التجريبي تنمسح من جدول `blobs` بقاعدة D1 قبل نقل الطلبات الحقيقية، حتى يكمل الترقيم من آخر رقم بـ Vercel.
- الطلبات تنقل بـ `POST /api/import` (للأدمن فقط).
