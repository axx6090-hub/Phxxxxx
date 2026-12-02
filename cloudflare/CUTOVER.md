# خطة تحويل balyiq.site من Vercel إلى Cloudflare

> ما تنطبق إلا بعد موافقة صاحب الموقع، وبعد ما يجرب الرابط التجريبي.

## الوضع الحالي (DNS عام، 2 ديسمبر 2026)
- Nameservers: Namecheap BasicDNS (`dns1/dns2.registrar-servers.com`).
- `balyiq.site` → A لـ Vercel. `www` و `api` و `admin` → CNAME لـ Vercel.
- البريد: تحويل إيميلات Namecheap (MX `eforward1..5.registrar-servers.com`) و SPF `include:spf.efwd.registrar-servers.com`.

## الخطوات بالترتيب
1. **قبل التحويل بيوم:** نزّل TTL للسجلات بـ Namecheap لـ 5 دقايق (إذا متاح).
2. **تصفير طلبات التجربة:** امسح جدول `blobs` بـ D1 `balyiq-orders`.
3. **إضافة الدومين لـ Cloudflare:** Add a domain → `balyiq.site` → خطة Free.
   - تأكد إن الفحص جاب سجلات MX و SPF أعلاه. إذا لا، أضفها يدوياً بنفس القيم والأولويات (10/10/10/15/20).
   - لا تنسخ سجلات Vercel (A و CNAME). الـ Custom Domains تعوضها.
4. **Namecheap → Domain → Nameservers → Custom DNS:** حط السيرفرين اللي يعطيهم Cloudflare.
   - من هاللحظة يوقف التحكم بالسجلات من Namecheap.
   - تحويل الإيميل يبقى شغال ما دام سجلات MX موجودة. للتعديل لاحقاً استخدم Cloudflare Email Routing (مجاني).
5. **بعد ما يصير الدومين Active بـ Cloudflare:**
   - `balyiq` → Settings → Domains & Routes → Custom domain: `balyiq.site` و `api.balyiq.site` و `www.balyiq.site`.
     - الـ worker يحوّل www للدومين الرئيسي.
   - `balyiq-admin` → Custom domain: `admin.balyiq.site`.
6. **نقل الطلبات:** اقرأ الطلبات من `api.balyiq.site` القديم قبل الخطوة 4، أو من Vercel مباشرة، وارفعها بـ `POST /api/import`.
7. **الحماية والإحصائيات (Free):**
   - Security → WAF → Rate limiting rule على `/api/orders` و `/api/admin/login`.
   - Bot Fight Mode شغال.
   - Web Analytics لـ `balyiq.site`.
7b. **فرع البيانات:** يبقى `cloudflare` هو فرع الإنتاج لـ Workers Builds و `STORE_BRANCH=cloudflare`. ما ندمج بـ `main` لأن الدمج يبني موقع Vercel الاحتياطي من جديد بملفات Cloudflare. `main` يبقى نسخة Vercel الاحتياطية.
8. **فحص:** المتجر، صفحة منتج، طلب تجربة (وبعدين امسحه)، دخول الأدمن من رابطه الخاص، الإيميل.
9. **Vercel:** يبقى شغال كاحتياط. إلغاؤه أو تنزيله بس بموافقة صاحب الموقع.

## رجوع (إذا صار شي)
رجّع Nameservers بـ Namecheap لـ Namecheap BasicDNS. سجلات Vercel القديمة بعدها محفوظة هناك.
