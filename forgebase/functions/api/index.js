// الفكر الصاعد — ForgeBase edge function `api`
// The website calls POST /functions/v1/api with { action, ...args }.
// Tables are locked with row-level security (no policies), so this function is the
// only way in. Employees sign in with their national ID / Iqama number + PIN (employees who
// have no ID on file yet can still use their mobile number). The admin signs in with a
// username + password and can recover access with a one-time recovery code. Every check-in/out must carry
// a live selfie (stored in the private `selfies` bucket) and the phone's GPS position,
// so the admin can see who checked in, where, and when. Employees can work anywhere and may
// check in/out several times a day (e.g. moving between sites); every print is kept in
// `punches`, and `attendance` holds the daily summary.

let PBKDF2_ITER = 120000; // HASH_ITER (env) overrides it — Cloudflare Workers allow at most 100,000
const MAX_PHOTO_BYTES = 600 * 1024;
const MAX_PDF_BYTES = 12 * 1024 * 1024;
const LOCATION_INTERVAL_S = 90;        // how often the phone shares its location during a shift
const LOCATION_RETENTION_DAYS = 45;    // location points older than this are deleted
const enc = new TextEncoder();

class Fail extends Error {
  constructor(code, status = 400) { super(code); this.status = status; }
}
export { Fail }; // used by the Cloudflare Worker adapter (cloudflare/worker.js)

/* ───────── helpers ───────── */
const b64 = (buf) => Buffer.from(buf).toString('base64');
const hex = (buf) => Buffer.from(buf).toString('hex');

async function pbkdf2(secret, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(secret)), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}
async function hashSecret(secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(await pbkdf2(secret, salt, PBKDF2_ITER))}`;
}
async function verifySecret(secret, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const [kind, iter, salt, hash] = stored.split('$');
  if (kind !== 'pbkdf2') return false;
  let got;
  try { got = Buffer.from(await pbkdf2(secret, Buffer.from(salt, 'base64'), Number(iter))); }
  catch { return false; } // e.g. a hash made with more iterations than this platform supports
  const want = Buffer.from(hash, 'base64');
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const newToken = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const addMs = (ms) => new Date(Date.now() + ms).toISOString();
const q = (v) => encodeURIComponent(v);

function localParts(tz, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const hour = p.hour === '24' ? '00' : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(hour) * 60 + Number(p.minute) };
}
function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const hmToMin = (hm) => { const [h, m] = String(hm || '00:00').split(':').map(Number); return h * 60 + (m || 0); };
const validHm = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.slice(0, 5));
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const str = (v, max = 120) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);
// Phone numbers match on their last 9 digits, so 0501234567, +966501234567 and 966501234567 are the same.
function phoneKey(v) {
  const digits = String(v || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
}

/* ───────── database (REST with the service key) ───────── */
// Western digits only: converts Arabic/Persian numerals and drops everything else.
function digits(v) {
  return String(v == null ? '' : v)
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '');
}
// Runs async jobs with a small concurrency limit; resolves to settled results in order.
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { ok: true, value: await fn(items[i], i) }; } catch (err) { out[i] = { ok: false, error: err }; }
    }
  }));
  return out;
}
// Sends an email through ForgeBase's email API (the key is the EMAIL_API_KEY project secret).
// Returns the delivery status: stored_locally, accepted, delivered, ... (see ForgeBase docs).
// EMAIL_FROM_ADDRESS (project env var) is the sending mailbox; the company name is shown as the sender.
async function sendEmail(env, { to, subject, text, html, fromName }) {
  const name = String(fromName || '').replace(/[<>"\r\n]/g, '').trim();
  // Brevo (free email service) when its key is set — does not depend on any PC or Gmail login.
  // BREVO_SENDER (or EMAIL_FROM_ADDRESS) must be a sender verified in the Brevo account.
  if (env.BREVO_API_KEY) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: name || 'الفكر الصاعد', email: env.BREVO_SENDER || env.EMAIL_FROM_ADDRESS },
        to: [{ email: to }], subject, htmlContent: html || undefined, textContent: text || undefined,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { console.error('brevo failed', res.status, JSON.stringify(d).slice(0, 300)); throw new Fail('email_failed', 502); }
    return 'accepted';
  }
  if (!env.EMAIL_API_KEY) throw new Fail('email_failed', 500);
  const from = env.EMAIL_FROM_ADDRESS ? (name ? `${name} <${env.EMAIL_FROM_ADDRESS}>` : env.EMAIL_FROM_ADDRESS) : undefined;
  const res = await fetch(`${new URL(env.FORGEBASE_URL).origin}/api/v1/emails`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ to, subject, text, html, from }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) { console.error('email failed', res.status, JSON.stringify(d).slice(0, 300)); throw new Fail('email_failed', 502); }
  return d.status || (d.recipients && d.recipients[0] && d.recipients[0].status) || 'queued';
}
// a****n@example.com
function maskEmail(e) {
  const [u, d] = String(e || '').split('@');
  if (!d) return '';
  return (u.length <= 2 ? u[0] + '*' : u[0] + '*'.repeat(Math.min(6, u.length - 2)) + u[u.length - 1]) + '@' + d;
}
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ── Branded emails ──
   Table layout with inline styles so it looks the same in Gmail, Outlook, Apple Mail and phone apps.
   The logo is a PNG on the GitHub Pages site (email apps do not show SVG). */
const SITE_URL = 'https://ahmedps520-svg.github.io/alfikralsaad/';
const MAIL_FONT = "Tahoma,'Segoe UI',Arial,sans-serif";
const MAIL_C = { brand: '#0f766e', ink: '#10201e', muted: '#62746f', line: '#e3ebe9', bg: '#eef3f2', gold: '#d9a13b' };
function mailTime(s) {
  try {
    return new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', { timeZone: s.timezone || 'Asia/Riyadh', dateStyle: 'full', timeStyle: 'short', hour12: true }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
}
// rows: [label, value] pairs shown as a small details table.
function mailDetails(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border:1px solid ${MAIL_C.line};border-radius:14px;background:#f7faf9">
${rows.map(([k, v], i) => `<tr><td style="padding:12px 16px;${i ? `border-top:1px solid ${MAIL_C.line};` : ''}font:13px ${MAIL_FONT};color:${MAIL_C.muted};white-space:nowrap" width="1%">${escHtml(k)}</td><td style="padding:12px 16px;${i ? `border-top:1px solid ${MAIL_C.line};` : ''}font:bold 14px ${MAIL_FONT};color:${MAIL_C.ink};text-align:left" dir="auto">${escHtml(v)}</td></tr>`).join('')}
</table>`;
}
function mailLayout(s, { title, preheader, badge, badgeColor, bodyHtml, enHtml }) {
  const company = escHtml(s.company_name || 'الفكر الصاعد');
  const contact = [s.company_phone && `<a href="tel:${escHtml(String(s.company_phone).replace(/[^\d+]/g, ''))}" style="color:${MAIL_C.muted};text-decoration:none" dir="ltr">${escHtml(s.company_phone)}</a>`,
    s.company_email && `<a href="mailto:${escHtml(s.company_email)}" style="color:${MAIL_C.muted};text-decoration:none" dir="ltr">${escHtml(s.company_email)}</a>`].filter(Boolean).join(' &nbsp;•&nbsp; ');
  const bc = badgeColor || MAIL_C.gold;
  return `<!doctype html>
<html lang="ar" dir="rtl" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escHtml(title)}</title>
<style>
  body{margin:0;padding:0;background:${MAIL_C.bg}}
  a{color:${MAIL_C.brand}}
  @media (max-width:600px){
    .px{padding-left:22px!important;padding-right:22px!important}
    .code{font-size:34px!important;letter-spacing:7px!important}
    .h1{font-size:21px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${MAIL_C.bg};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escHtml(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${MAIL_C.bg}">
<tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid ${MAIL_C.line};border-radius:22px;border-collapse:separate;overflow:hidden">
  <tr><td class="px" style="background:${MAIL_C.brand};background-image:linear-gradient(135deg,#14b8a6 0%,#0f766e 55%,#053b37 100%);padding:28px 32px;border-radius:21px 21px 0 0">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="padding-left:14px" valign="middle"><img src="${SITE_URL}assets/logo-email.png" width="52" height="52" alt="" style="display:block;border:0;border-radius:15px;box-shadow:0 6px 18px rgba(0,0,0,.18)"></td>
      <td valign="middle">
        <div style="font:bold 21px/1.3 ${MAIL_FONT};color:#ffffff">${company}</div>
        <div style="font:13px/1.5 ${MAIL_FONT};color:#ccfbf1">نظام الحضور والانصراف</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;line-height:4px;font-size:0;background:${MAIL_C.gold};background-image:linear-gradient(90deg,#f5d08a,#d9a13b)">&nbsp;</td></tr>
  <tr><td class="px" style="padding:32px 32px 8px;text-align:right" dir="rtl">
    ${badge ? `<div style="margin:0 0 14px"><span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${bc}1f;color:${bc};font:bold 12px ${MAIL_FONT}">${escHtml(badge)}</span></div>` : ''}
    <h1 class="h1" style="margin:0 0 12px;font:bold 24px/1.4 ${MAIL_FONT};color:${MAIL_C.ink}">${escHtml(title)}</h1>
    ${bodyHtml}
  </td></tr>
  ${enHtml ? `<tr><td class="px" style="padding:8px 32px 28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ${MAIL_C.line};padding-top:18px;font:12.5px/1.7 'Segoe UI',Arial,sans-serif;color:${MAIL_C.muted};text-align:left" dir="ltr">${enHtml}</td></tr></table>
  </td></tr>` : ''}
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
  <tr><td style="padding:22px 16px 8px;text-align:center;font:12px/1.8 ${MAIL_FONT};color:${MAIL_C.muted}" dir="rtl">
    <div style="font-weight:bold;color:${MAIL_C.ink}">${company}</div>
    ${contact ? `<div>${contact}</div>` : ''}
    <div>رسالة آلية من نظام الحضور، يرجى عدم الرد عليها.</div>
    <div dir="ltr" style="color:#94a3a0">Automated message — please do not reply.</div>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
const mailP = (html) => `<p style="margin:0 0 16px;font:15px/1.8 ${MAIL_FONT};color:#33433f">${html}</p>`;
const mailNote = (html, color = '#b45309', bg = '#fdf3e2') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr><td style="background:${bg};border-right:4px solid ${color};border-radius:12px;padding:14px 16px;font:13.5px/1.8 ${MAIL_FONT};color:#5b4310">${html}</td></tr></table>`;

function codeEmail(s, code, minutes) {
  const company = s.company_name || 'الفكر الصاعد';
  const text = `${company}\n\nرمز استرداد كلمة مرور لوحة التحكم: ${code}\nصالح لمدة ${minutes} دقائق، ولمرة واحدة فقط.\nإذا لم تطلب هذا الرمز فتجاهل هذه الرسالة، ولن يتغير شيء.\n\n—\n\nDashboard password recovery code: ${code}\nValid for ${minutes} minutes, once.\nIf you did not ask for it, ignore this email and nothing will change.`;
  const step = (n, t) => `<tr><td width="34" valign="top" style="padding:0 0 10px"><div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:#e6f4f1;color:${MAIL_C.brand};text-align:center;font:bold 12px ${MAIL_FONT}">${n}</div></td><td valign="top" style="padding:2px 0 10px;font:14px/1.6 ${MAIL_FONT};color:#33433f">${t}</td></tr>`;
  const bodyHtml = `${mailP('طلب أحدهم استرداد كلمة مرور لوحة التحكم. استخدم الرمز التالي لاختيار كلمة مرور جديدة:')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px"><tr><td align="center" style="background:#f0fdfa;border:1.5px dashed #5eead4;border-radius:18px;padding:22px 12px">
  <div style="font:bold 12px ${MAIL_FONT};color:${MAIL_C.muted};letter-spacing:.5px;margin-bottom:6px">رمز التحقق</div>
  <div class="code" dir="ltr" style="font:bold 40px/1.2 'SF Mono',Menlo,Consolas,'Courier New',monospace;letter-spacing:10px;color:${MAIL_C.brand};padding-left:10px">${code}</div>
  <div style="margin-top:12px"><span style="display:inline-block;padding:5px 12px;border-radius:999px;background:#ffffff;border:1px solid ${MAIL_C.line};font:12px ${MAIL_FONT};color:${MAIL_C.muted}">⏱ صالح ${minutes} دقائق &nbsp;•&nbsp; يُستخدم مرة واحدة</span></div>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px">
${step(1, 'ارجع إلى صفحة «نسيت كلمة المرور» في لوحة التحكم.')}
${step(2, 'أدخل الرمز أعلاه كما هو.')}
${step(3, 'اختر كلمة مرور جديدة، وسيتم تسجيل الخروج من جميع الأجهزة.')}
</table>
${mailNote('<b>لم تطلب هذا الرمز؟</b> تجاهل الرسالة ولن يتغير شيء في حسابك. لا تشارك الرمز مع أي شخص، حتى لو ادّعى أنه من الدعم الفني.')}`;
  const enHtml = `<b style="color:${MAIL_C.ink}">Password recovery code:</b> <b dir="ltr" style="color:${MAIL_C.brand};letter-spacing:2px">${code}</b><br>Valid for ${minutes} minutes and can be used once. If you did not ask for it, ignore this email — nothing will change. Never share this code.`;
  const html = mailLayout(s, { title: 'رمز استرداد كلمة المرور', preheader: `رمزك ${code} — صالح ${minutes} دقائق`, badge: 'أمان الحساب', bodyHtml, enHtml });
  return { subject: `${code} — رمز استرداد كلمة المرور | ${company}`, text, html };
}

function testEmail(s) {
  const company = s.company_name || 'الفكر الصاعد';
  const when = mailTime(s);
  const text = `${company}\n\nهذه رسالة تجريبية من لوحة تحكم الحضور. وصولها يعني أن رموز استرداد كلمة المرور ستصل إلى هذا الإيميل.\nوقت الإرسال: ${when}\n\nThis is a test message from the attendance dashboard. If you got it, password recovery codes will reach this inbox.`;
  const bodyHtml = `${mailP('وصلت هذه الرسالة من لوحة تحكم الحضور، وهذا يعني أن إعداد البريد يعمل بشكل صحيح وأن <b>رموز استرداد كلمة المرور ستصل إلى هذا الإيميل</b>.')}
<div style="margin:4px 0 22px">${mailDetails([['المرسل', company], ['المستلم', s.company_email || ''], ['وقت الإرسال', when]])}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px"><tr><td style="border-radius:12px;background:${MAIL_C.brand};background-image:linear-gradient(135deg,#14b8a6,#0f766e)">
  <a href="${SITE_URL}admin.html" style="display:inline-block;padding:13px 26px;font:bold 15px ${MAIL_FONT};color:#ffffff;text-decoration:none;border-radius:12px">فتح لوحة التحكم ←</a>
</td></tr></table>
${mailNote('لا حاجة لأي إجراء. يمكنك حذف هذه الرسالة.', MAIL_C.brand, '#ecfdf8').replace('#5b4310', '#134e48')}`;
  const enHtml = `<b style="color:${MAIL_C.ink}">Test email received ✓</b><br>This message came from your attendance dashboard. Email is set up correctly, so password recovery codes will reach this inbox. No action needed.`;
  const html = mailLayout(s, { title: 'إيميل الشركة جاهز ✓', preheader: 'البريد يعمل — رموز استرداد كلمة المرور ستصل إلى هذا الإيميل', badge: 'رسالة تجريبية', badgeColor: '#16a34a', bodyHtml, enHtml });
  return { subject: `✓ رسالة تجريبية | ${company}`, text, html };
}

function loginAlertEmail(s, meta) {
  const company = s.company_name || 'الفكر الصاعد';
  const when = mailTime(s);
  const dev = deviceLabel(meta && meta.ua);
  const ip = (meta && meta.ip) || '—';
  const text = `${company}\n\nتسجيل دخول جديد إلى لوحة التحكم\nالوقت: ${when}\nالجهاز: ${dev}\nعنوان IP: ${ip}\n\nإذا لم تكن أنت، غيّر كلمة المرور فوراً من الإعدادات (يسجّل ذلك الخروج من كل الأجهزة الأخرى).\n\nNew sign-in to the dashboard: ${when} · ${dev} · ${ip}. If this wasn't you, change the password now.`;
  const bodyHtml = `${mailP('تم تسجيل الدخول إلى لوحة تحكم الحضور الآن:')}
<div style="margin:4px 0 22px">${mailDetails([['الوقت', when], ['الجهاز', dev], ['عنوان IP', ip]])}</div>
${mailNote('<b>لم تكن أنت؟</b> غيّر كلمة المرور فوراً من الإعدادات ← الأمان، فهذا يسجّل الخروج من جميع الأجهزة الأخرى. ويمكنك أيضاً مراجعة الأجهزة المسجّلة وإخراج أي جهاز.')}`;
  const enHtml = `<b style="color:${MAIL_C.ink}">New sign-in to the dashboard</b><br>${escHtml(when)} · ${escHtml(dev)} · ${escHtml(ip)}<br>If this wasn't you, change the password in Settings → Security right away.`;
  return { subject: `تسجيل دخول جديد إلى لوحة التحكم | ${company}`, text,
    html: mailLayout(s, { title: 'تسجيل دخول جديد', preheader: `${dev} — ${when}`, badge: 'تنبيه أمني', bodyHtml, enHtml }) };
}

/* ── SMS via Taqnyat (https://api.taqnyat.sa) ──
   The admin pastes the Taqnyat bearer token in Settings; it is stored AES-GCM encrypted (PIN_KEY). */
const TAQNYAT = 'https://api.taqnyat.sa';
async function taqnyat(db, s, method, path, body) {
  const token = await decryptPin(db, s.sms_token_enc);
  if (!token) throw new Fail('sms_not_configured');
  const res = await fetch(TAQNYAT + path, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, d };
}
// 05xxxxxxxx / 5xxxxxxxx / +9665… / 009665… → 9665xxxxxxxx (Taqnyat wants international digits, no + or 00)
function intlPhone(phone) {
  let d = digits(phone);
  if (d.startsWith('00')) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) return '966' + d.slice(1);
  if (/^5\d{8}$/.test(d)) return '966' + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}
// "06:30" → "6:30 ص" (12-hour clock, as shown everywhere else)
function hm12(hm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
  if (!m) return hm || '';
  const h = Number(m[1]) % 24;
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'م' : 'ص'}`;
}
// The reminder text, exactly as HR asked for it.
function reminderText(s, e, date) {
  const day = new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(date + 'T12:00:00Z'));
  return `السلام عليكم ${e.name}،\nنذكّرك بتسجيل بصمة الحضور اليوم (${day})، فدوامك يبدأ الساعة ${hm12(e.shift_start)}.\nنرجو التسجيل أو إفادتنا إن كان لديك عذر.\n— ${s.company_name || 'الفكر الصاعد'}`;
}
async function sendSms(db, s, phone, body) {
  const r = await taqnyat(db, s, 'POST', '/v1/messages', { recipients: [Number(phone)], body, sender: s.sms_sender });
  if (r.ok && Number(r.d.totalCount || 0) > 0) return { ok: true, messageId: String(r.d.messageId || ''), cost: String(r.d.cost || '') };
  const msg = r.status === 401 ? 'wrong_token' : (r.d && r.d.message) || (r.ok ? 'rejected' : `http_${r.status}`);
  return { ok: false, error: String(msg).slice(0, 200) };
}

// Same search rules as the dashboard (assets/core.js → match): words in any order, Arabic letter
// variants folded, "عبد الله" = "عبدالله", 3+ digit numbers match inside IDs / mobiles.
function searchNorm(v) {
  return String(v == null ? '' : v).toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\s+/g, ' ').trim();
}
function searchMatch(q, fields) {
  q = searchNorm(q);
  if (!q) return true;
  const hay = searchNorm(fields.join(' '));
  const digitsHay = fields.map((f) => searchNorm(f).replace(/\D/g, '')).join(' ');
  const ok = q.split(' ').every((w) => {
    if (hay.includes(w)) return true;
    const d = w.replace(/\D/g, '');
    return d.length >= 3 && d.length === w.length && digitsHay.includes(d);
  });
  return ok || hay.replace(/ /g, '').includes(q.replace(/ /g, ''));
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  const c = Array.from(b, (x) => RECOVERY_ALPHABET[x % RECOVERY_ALPHABET.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}
const cleanRecoveryCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const sameUser = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function makeDb(ctx) {
  const key = ctx.env.FORGEBASE_SERVICE_ROLE_KEY;
  const base = `${ctx.env.FORGEBASE_URL}/rest/v1/`;
  async function req(method, path, body, prefer) {
    const headers = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };
    if (prefer) headers.prefer = prefer;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      console.error('db error', method, path.split('?')[0], res.status, typeof data === 'string' ? data : JSON.stringify(data));
      if (res.status === 409 || /unique/i.test(JSON.stringify(data))) throw new Fail('conflict', 409);
      throw new Fail('server_error', 500);
    }
    return data;
  }
  return {
    select: (t, query = '') => req('GET', `${t}?${query}`),
    one: async (t, query) => ((await req('GET', `${t}?${query}&limit=1`)) || [])[0] || null,
    insert: async (t, row) => { const r = await req('POST', t, row, 'return=representation'); return Array.isArray(r) ? r[0] : r; },
    update: (t, query, patch) => req('PATCH', `${t}?${query}`, patch, 'return=representation'),
    remove: (t, query) => req('DELETE', `${t}?${query}`),
    env: ctx.env,
    async upload(bucket, path, bytes, type) {
      const res = await fetch(`${ctx.env.FORGEBASE_URL}/storage/v1/object/${bucket}/${path}`, {
        method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': type, 'x-upsert': 'true' }, body: bytes,
      });
      if (!res.ok) { console.error('upload failed', res.status, await res.text()); throw new Fail('photo_upload_failed', 500); }
    },
    async signed(bucket, path, expiresIn = 3600) {
      if (!path) return null;
      const res = await fetch(`${ctx.env.FORGEBASE_URL}/storage/v1/object/sign/${bucket}/${path}`, {
        method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn }),
      });
      if (!res.ok) { console.error('sign failed', res.status, await res.text()); return null; }
      const d = await res.json();
      const u = d.signedURL || d.signedUrl;
      if (!u) return null;
      return /^https?:/.test(u) ? u : `${ctx.env.FORGEBASE_URL}/storage/v1${u.startsWith('/') ? '' : '/'}${u}`;
    },
    removeFiles(bucket, paths) {
      if (!paths.length) return Promise.resolve();
      return fetch(`${ctx.env.FORGEBASE_URL}/storage/v1/object/${bucket}`, {
        method: 'DELETE', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: paths }),
      }).catch(() => {});
    },
  };
}

// Decodes the selfie the app sends (data URL or base64 JPEG/WebP) and checks it is a real image.
function decodePhoto(v) {
  if (typeof v !== 'string' || v.length < 100) throw new Fail('photo_required');
  const m = /^data:(image\/(?:jpeg|webp));base64,(.+)$/.exec(v);
  const type = m ? m[1] : 'image/jpeg';
  const bytes = Buffer.from(m ? m[2] : v, 'base64');
  if (bytes.length < 2000 || bytes.length > MAX_PHOTO_BYTES) throw new Fail('photo_required');
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isWebp = bytes.slice(0, 4).toString() === 'RIFF' && bytes.slice(8, 12).toString() === 'WEBP';
  if (!isJpeg && !isWebp) throw new Fail('photo_required');
  return { bytes, type: isWebp ? 'image/webp' : 'image/jpeg', ext: isWebp ? 'webp' : 'jpg' };
}

// Decodes a PDF the app built from photographed pages (data URL or base64) and checks it is a PDF.
function decodePdf(v) {
  if (typeof v !== 'string' || v.length < 200) throw new Fail('pdf_required');
  const m = /^data:application\/pdf;base64,(.+)$/.exec(v);
  const bytes = Buffer.from(m ? m[1] : v, 'base64');
  if (bytes.length > MAX_PDF_BYTES) throw new Fail('pdf_too_large');
  if (bytes.length < 500 || bytes.slice(0, 5).toString() !== '%PDF-') throw new Fail('pdf_required');
  return bytes;
}
async function docOut(db, d, emp) {
  return {
    id: d.id, title: d.title, note: d.note, pages: Number(d.pages), size_bytes: Number(d.size_bytes), created_at: d.created_at,
    url: await db.signed('documents', d.path),
    employee_id: d.employee_id, name: emp ? emp.name : undefined, phone: emp ? emp.phone : undefined,
  };
}

// PINs are hashed for sign-in AND encrypted (AES-GCM, key in the PIN_KEY secret) so the admin can view them.
let pinKeyPromise = null;
function pinKey(db) {
  if (!db.env.PIN_KEY) return Promise.resolve(null);
  if (!pinKeyPromise) pinKeyPromise = crypto.subtle.importKey('raw', Buffer.from(db.env.PIN_KEY, 'base64'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return pinKeyPromise;
}
async function encryptPin(db, pin) {
  const key = await pinKey(db);
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(pin));
  return `v1:${b64(iv)}:${b64(ct)}`;
}
async function decryptPin(db, stored) {
  try {
    const key = await pinKey(db);
    if (!key || !stored) return null;
    const [, iv, ct] = stored.split(':');
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv, 'base64') }, key, Buffer.from(ct, 'base64')));
  } catch { return null; }
}
const randomPin = () => String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));

// Settings rarely change, so each running instance keeps them for 30 seconds.
let settingsCache = null;
async function settings(db, fresh = false) {
  if (!fresh && settingsCache && Date.now() - settingsCache.t < 30e3) return settingsCache.v;
  const v = (await db.one('settings', 'id=eq.1&select=*')) || { company_name: 'الفكر الصاعد', timezone: 'Asia/Riyadh', grace_minutes: 15 };
  settingsCache = { v, t: Date.now() };
  return v;
}

async function checkRate(db, ident, max, windowMs) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const rows = await db.select('login_attempts', `select=id&ident=eq.${q(ident)}&at=gte.${q(since)}`);
  if ((rows || []).length >= max) throw new Fail('too_many_attempts', 429);
}
const recordFail = (db, ident) => db.insert('login_attempts', { ident, at: nowIso() });
const clearFails = (db, ident) => db.remove('login_attempts', `ident=eq.${q(ident)}`);

async function newSession(db, kind, employeeId, ttlMs, meta) {
  const token = newToken();
  await db.remove('sessions', `expires_at=lt.${q(nowIso())}`);
  await db.insert('sessions', {
    token_hash: await sha256(token), kind, employee_id: employeeId, expires_at: addMs(ttlMs),
    created_at: nowIso(), device: meta ? str(meta.ua, 300) : null, ip: meta ? str(meta.ip, 60) : null,
  });
  return token;
}
// "iPhone · Safari", "Android · Chrome", "Windows · Edge" … from a user-agent string.
function deviceLabel(ua) {
  ua = String(ua || '');
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'جهاز غير معروف';
  const br = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /; wv\)|WebView/.test(ua) ? 'App' : '';
  return br ? `${os} · ${br}` : os;
}
async function session(db, token, kind) {
  if (!token || typeof token !== 'string' || token.length > 100) throw new Fail('unauthorized', 401);
  const s = await db.one('sessions', `token_hash=eq.${await sha256(token)}&kind=eq.${kind}&select=*`);
  if (!s || s.expires_at < nowIso()) throw new Fail('unauthorized', 401);
  return s;
}
async function requireEmployee(db, token) {
  const s = await session(db, token, 'employee');
  const e = await db.one('employees', `id=eq.${q(s.employee_id)}&select=*`);
  if (!e || !Number(e.active)) throw new Fail('unauthorized', 401);
  return e;
}
const requireAdmin = (db, token) => session(db, token, 'admin');

function empOut(e) {
  return {
    id: e.id, code: e.code, name: e.name, national_id: e.national_id || null, phone: e.phone, job_title: e.job_title, department: e.department,
    shift_start: e.shift_start, shift_end: e.shift_end, active: !!Number(e.active), created_at: e.created_at,
  };
}

// Validates employee fields and returns the columns to write. `cur` is the existing row when
// updating (then only fields present in `p` change); `all` is every employee (for uniqueness).
async function employeeRow(db, p, cur, all) {
  const has = (k) => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined && p[k] !== null;
  const others = all.filter((x) => !cur || x.id !== cur.id);
  const row = {};
  if (!cur || has('name')) { row.name = str(p.name); if (!row.name) throw new Fail('missing_fields'); }
  if (!cur || has('national_id')) {
    const nid = digits(p.national_id);
    if (nid && !/^\d{10}$/.test(nid)) throw new Fail('bad_national_id');
    if (!nid && (!cur || cur.national_id)) throw new Fail('bad_national_id'); // required, and cannot be removed
    if (nid && others.some((x) => x.national_id === nid)) throw new Fail('duplicate_national_id');
    row.national_id = nid || null;
  }
  if (!cur || has('phone')) {
    const phone = str(p.phone, 30);
    const key = phone ? phoneKey(phone) : null;
    if (phone && !key) throw new Fail('bad_phone');
    if (key && others.some((x) => x.phone_key === key)) throw new Fail('duplicate_phone');
    const pd = digits(phone);
    // spreadsheets drop the leading zero of 05xxxxxxxx; put it back
    row.phone = phone ? (/^5\d{8}$/.test(pd) ? '0' + pd : (phone.trim().startsWith('+') ? '+' : '') + pd) : null;
    row.phone_key = key;
  }
  const nidNow = 'national_id' in row ? row.national_id : cur && cur.national_id;
  const keyNow = 'phone_key' in row ? row.phone_key : cur && cur.phone_key;
  if (!nidNow && !keyNow) throw new Fail('bad_national_id');
  if (!cur || (has('code') && str(p.code, 40))) {
    let code = str(p.code, 40);
    if (!code) code = String(Math.max(1000, ...all.map((x) => Number(x.code) || 0)) + 1);
    if (others.some((x) => String(x.code) === code)) throw new Fail('duplicate_code');
    row.code = code;
  }
  if (!cur || has('job_title')) row.job_title = str(p.job_title);
  if (!cur || has('department')) row.department = str(p.department);
  for (const [k, dflt] of [['shift_start', '08:00'], ['shift_end', '16:00']]) {
    if (has(k) && validHm(String(p[k]))) row[k] = String(p[k]).slice(0, 5);
    else if (!cur) row[k] = dflt;
  }
  if (!cur || has('active')) row.active = p.active === false || p.active === 'false' || p.active === 0 ? 0 : 1;
  const pin = has('pin') ? digits(p.pin) : '';
  if (has('pin') && String(p.pin).trim() && !/^\d{4,8}$/.test(pin)) throw new Fail('bad_pin');
  if (!cur && !pin) throw new Fail('bad_pin');
  if (pin) { row.pin_hash = await hashSecret(pin); row.pin_enc = await encryptPin(db, pin); row._pin = pin; }
  return row;
}
const EMP_COLS = 'id,code,national_id,phone_key';

// Staff housing (Settings → سكن الموظفين): a selfie taken within HOUSING_RADIUS_M metres of one
// is flagged red for the admin. Stored in settings.housing as JSON [{name, lat, lng}].
const HOUSING_RADIUS_M = 100;
function housingList(s) {
  try {
    const list = JSON.parse((s && s.housing) || '[]');
    return Array.isArray(list) ? list.filter((h) => h && Number.isFinite(Number(h.lat)) && Number.isFinite(Number(h.lng))) : [];
  } catch { return []; }
}
function metresBetween(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
// The housing a point is at ({name, metres}), or null.
function housingAt(list, lat, lng) {
  if (lat == null || lng == null || !list.length) return null;
  let best = null;
  for (const h of list) {
    const m = metresBetween(Number(lat), Number(lng), Number(h.lat), Number(h.lng));
    if (m <= HOUSING_RADIUS_M && (!best || m < best.metres)) best = { name: String(h.name || 'سكن الموظفين'), metres: Math.round(m) };
  }
  return best;
}

// One attendance record for the admin, with short-lived signed URLs for its selfies.
async function recordOut(db, r, withPhotos = true, housing = []) {
  const [inUrl, outUrl] = withPhotos ? await Promise.all([db.signed('selfies', r.in_photo), db.signed('selfies', r.out_photo)]) : [null, null];
  return {
    attendance_id: r.id, check_in: r.check_in, check_out: r.check_out, last_in: r.last_in, worked_minutes: Number(r.worked_minutes || 0),
    in_lat: r.in_lat, in_lng: r.in_lng, in_accuracy: r.in_accuracy, in_site: r.in_site, in_photo_url: inUrl,
    out_lat: r.out_lat, out_lng: r.out_lng, out_accuracy: r.out_accuracy, out_site: r.out_site, out_photo_url: outUrl,
    in_housing: housingAt(housing, r.in_lat, r.in_lng), out_housing: housingAt(housing, r.out_lat, r.out_lng),
  };
}

// One print (check-in or check-out) with a signed URL for its selfie.
async function punchOut(db, p, emp, withPhoto = true, housing = []) {
  return {
    id: p.id, type: p.type, at: p.at, work_date: p.work_date, lat: p.lat, lng: p.lng, accuracy: p.accuracy, site: p.site,
    housing: housingAt(housing, p.lat, p.lng), car: Number(p.car) === 1, car_checked: p.car != null,
    photo_url: withPhoto ? await db.signed('selfies', p.photo) : null,
    employee_id: p.employee_id, name: emp ? emp.name : '—', phone: emp ? emp.phone : null,
    national_id: emp ? emp.national_id || null : null,
  };
}

/* ───────── employee actions ───────── */
const actions = {
  // Sign in with national ID / Iqama (10 digits) + PIN. An employee whose ID has not been
  // added yet can still sign in with the mobile number they were registered with.
  async emp_login(db, a) {
    const raw = digits(a.p_id != null ? a.p_id : a.p_phone);
    const ident = 'emp:' + (raw.slice(-10) || 'invalid');
    await checkRate(db, ident, 6, 10 * 60e3);
    let e = null;
    if (/^\d{10}$/.test(raw)) e = await db.one('employees', `national_id=eq.${raw}&select=*`);
    if (!e && phoneKey(raw)) {
      const byPhone = await db.one('employees', `phone_key=eq.${phoneKey(raw)}&select=*`);
      if (byPhone && !byPhone.national_id) e = byPhone;
    }
    if (!e || !Number(e.active) || !(await verifySecret(digits(a.p_pin), e.pin_hash))) {
      await recordFail(db, ident);
      throw new Fail('invalid_login', 401);
    }
    await clearFails(db, ident);
    return { token: await newSession(db, 'employee', e.id, 60 * 86400e3, a.__meta) };
  },

  async emp_logout(db, a) {
    if (a.p_token) await db.remove('sessions', `token_hash=eq.${await sha256(String(a.p_token))}`);
    return { ok: true };
  },

  async emp_me(db, a) {
    const [e, s] = await Promise.all([requireEmployee(db, a.p_token), settings(db)]);
    const today = localParts(s.timezone).date;
    const [hist, prints] = await Promise.all([
      db.select('attendance', `employee_id=eq.${q(e.id)}&work_date=gt.${addDays(today, -31)}&select=work_date,check_in,check_out,last_in,worked_minutes,status,in_site,out_site&order=work_date.desc`),
      db.select('punches', `employee_id=eq.${q(e.id)}&work_date=eq.${today}&select=type,at,site&order=at.asc`),
    ]);
    const sites = [];
    hist.forEach((h) => [h.in_site, h.out_site].forEach((x) => { if (x && !sites.includes(x) && sites.length < 6) sites.push(x); }));
    return {
      employee: empOut(e),
      company: s.company_name, timezone: s.timezone, grace_minutes: Number(s.grace_minutes),
      server_now: nowIso(),
      today: hist.find((h) => h.work_date === today) || null,
      today_punches: prints,
      history: hist,
      recent_sites: sites,
    };
  },

  // Check-in / check-out: needs a live selfie AND the phone's GPS position (location must be on).
  // Employees can be at any site; the position, accuracy and site name are logged for the admin.
  async emp_punch(db, a) {
    const [e, s] = await Promise.all([requireEmployee(db, a.p_token), settings(db)]);
    const type = a.p_type;
    if (type !== 'in' && type !== 'out') throw new Fail('bad_type');
    const lat = num(a.p_lat), lng = num(a.p_lng), acc = num(a.p_accuracy);
    if (lat === null || lng === null || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Fail('location_required');
    }
    const photo = decodePhoto(a.p_photo);
    const site = str(a.p_site, 80);

    const local = localParts(s.timezone);
    const rec = await db.one('attendance', `employee_id=eq.${q(e.id)}&work_date=eq.${local.date}&select=*`);
    const isIn = !!(rec && rec.last_in);
    if (type === 'in' && isIn) throw new Fail('already_checked_in');
    if (type === 'out' && !isIn) throw new Fail('not_checked_in');

    const at = nowIso();
    const path = `${e.id}/${local.date}-${type}-${hex(crypto.getRandomValues(new Uint8Array(4)))}.${photo.ext}`;
    const accuracy = acc !== null && isFinite(acc) ? Math.round(acc) : null;
    const punchId = uuid();
    // Photo upload and the print record run in parallel; if either fails, both are undone.
    const [up, pr] = await Promise.allSettled([
      db.upload('selfies', path, photo.bytes, photo.type),
      db.insert('punches', { id: punchId, employee_id: e.id, work_date: local.date, type, at, lat, lng, accuracy, site, photo: path }),
    ]);
    if (up.status === 'rejected' || pr.status === 'rejected') {
      if (pr.status === 'fulfilled') await db.remove('punches', `id=eq.${q(punchId)}`);
      if (up.status === 'fulfilled') db.removeFiles('selfies', [path]);
      throw (up.status === 'rejected' ? up.reason : pr.reason);
    }

    let row;
    try {
      if (type === 'in' && !rec) {
        const status = local.minutes > hmToMin(e.shift_start) + Number(s.grace_minutes) ? 'late' : 'present';
        row = await db.insert('attendance', {
          id: uuid(), employee_id: e.id, work_date: local.date, check_in: at, last_in: at, worked_minutes: 0, status,
          in_lat: lat, in_lng: lng, in_accuracy: accuracy, in_site: site, in_photo: path,
        });
      } else if (type === 'in') {
        // back at work later the same day (e.g. at another site)
        [row] = await db.update('attendance', `id=eq.${q(rec.id)}`, { last_in: at, check_out: null });
      } else {
        const minutes = Math.max(0, Math.round((Date.parse(at) - Date.parse(rec.last_in)) / 60000));
        [row] = await db.update('attendance', `id=eq.${q(rec.id)}`, {
          check_out: at, last_in: null, worked_minutes: Number(rec.worked_minutes || 0) + minutes,
          out_lat: lat, out_lng: lng, out_accuracy: accuracy, out_site: site, out_photo: path,
        });
      }
    } catch (err) {
      await db.remove('punches', `id=eq.${q(punchId)}`);
      db.removeFiles('selfies', [path]);
      if (err.status === 409) throw new Fail('already_checked_in');
      throw err;
    }
    return { ok: true, type, at, status: row.status, check_in: row.check_in, check_out: row.check_out, worked_minutes: Number(row.worked_minutes || 0) };
  },

  // Live location during a shift (the Android app's foreground service calls this while the
  // employee is checked in, with their consent). A point is stored ONLY while a shift is open
  // (attendance.last_in is set); once the employee checks out the server replies shift:false and
  // the app stops sharing. The server also decides the cadence (interval_s) so the phone saves battery.
  async emp_location_ping(db, a) {
    const [e, s] = await Promise.all([requireEmployee(db, a.p_token), settings(db)]);
    const local = localParts(s.timezone);
    const rec = await db.one('attendance', `employee_id=eq.${q(e.id)}&work_date=eq.${local.date}&select=last_in`);
    const open = !!(rec && rec.last_in);
    if (!open) return { ok: true, shift: false }; // off-shift → app stops sharing, nothing stored
    const lat = num(a.p_lat), lng = num(a.p_lng);
    if (lat === null || lng === null || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { ok: true, shift: true, interval_s: LOCATION_INTERVAL_S }; // keep going, skip a bad fix
    }
    const acc = num(a.p_accuracy), spd = num(a.p_speed), bat = num(a.p_battery);
    await db.insert('locations', {
      id: uuid(), employee_id: e.id, work_date: local.date, at: nowIso(),
      lat, lng,
      accuracy: acc !== null && isFinite(acc) ? Math.round(acc) : null,
      speed: spd !== null && isFinite(spd) && spd >= 0 ? Math.round(spd * 10) / 10 : null,
      battery: bat !== null && isFinite(bat) ? Math.max(0, Math.min(100, Math.round(bat))) : null,
    });
    // Housekeeping: drop points older than the retention window, rarely (so it isn't run every ping).
    if (crypto.getRandomValues(new Uint32Array(1))[0] % 50 === 0) {
      db.remove('locations', `work_date=lt.${q(addDays(local.date, -LOCATION_RETENTION_DAYS))}`).catch(() => {});
    }
    return { ok: true, shift: true, interval_s: LOCATION_INTERVAL_S };
  },

  // Dashboard: everyone currently on shift (checked in, not out) with their most recent point.
  async admin_live(db, a) {
    const [, s] = await Promise.all([requireAdmin(db, a.p_token), settings(db)]);
    const today = localParts(s.timezone).date;
    const [onShift, emps, pts] = await Promise.all([
      db.select('attendance', `work_date=eq.${today}&last_in=not.is.null&select=employee_id,last_in,in_site`),
      db.select('employees', 'select=id,name,phone,job_title,department'),
      db.select('locations', `work_date=eq.${today}&select=employee_id,at,lat,lng,accuracy,speed,battery&order=at.desc`),
    ]);
    const empById = {}; emps.forEach((x) => { empById[x.id] = x; });
    const last = {}; // latest point per employee (pts is newest-first)
    pts.forEach((p) => { if (!last[p.employee_id]) last[p.employee_id] = p; });
    const rows = onShift.map((r) => {
      const e = empById[r.employee_id] || {};
      const p = last[r.employee_id] || null;
      return {
        employee_id: r.employee_id, name: e.name, phone: e.phone, job_title: e.job_title, department: e.department,
        since: r.last_in, site: r.in_site,
        point: p ? { at: p.at, lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed, battery: p.battery } : null,
      };
    });
    return { server_now: nowIso(), today, timezone: s.timezone, rows };
  },

  // Dashboard: one employee's path for a day (default today), oldest-first, for drawing a trail.
  async admin_trail(db, a) {
    const [, s] = await Promise.all([requireAdmin(db, a.p_token), settings(db)]);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a.p_date || '')) ? a.p_date : localParts(s.timezone).date;
    const id = str(a.p_employee_id, 60);
    if (!id) throw new Fail('missing_fields');
    const [emp, pts] = await Promise.all([
      db.one('employees', `id=eq.${q(id)}&select=id,name,phone,job_title,department`),
      db.select('locations', `employee_id=eq.${q(id)}&work_date=eq.${date}&select=at,lat,lng,accuracy,speed,battery&order=at.asc&limit=2000`),
    ]);
    return { date, timezone: s.timezone, employee: emp || null, points: pts || [] };
  },

  // Dashboard live tracker: EVERY active employee with today's state, worked time and — only for
  // those on shift right now — their latest location point. Off-shift employees never get a location.
  //   state: working (checked in now) · done (checked out) · not_yet (shift hasn't started)
  //          · absent (shift started, no check-in) · weekend (day off, no check-in)
  async admin_tracker(db, a) {
    const [, s] = await Promise.all([requireAdmin(db, a.p_token), settings(db)]);
    const local = localParts(s.timezone);
    const today = local.date;
    const weekend = String(s.weekend_days == null ? '5' : s.weekend_days).split(',').filter((x) => x !== '').map(Number);
    const isWeekend = weekend.includes(new Date(today + 'T12:00:00Z').getUTCDay());
    const [emps, att] = await Promise.all([
      db.select('employees', 'select=id,name,phone,national_id,code,job_title,department,shift_start,shift_end,active&order=name.asc'),
      db.select('attendance', `work_date=eq.${today}&select=employee_id,check_in,check_out,last_in,worked_minutes,status,in_site,out_site`),
    ]);
    const attBy = {}; att.forEach((r) => { attBy[r.employee_id] = r; });
    const active = emps.filter((e) => Number(e.active));
    const working = active.filter((e) => attBy[e.id] && attBy[e.id].last_in);
    // latest point per on-shift employee (one small query each, so no row cap can hide anyone)
    const ptBy = {};
    if (db.sql) {
      const rows = await db.sql(`SELECT l.employee_id, l.at, l.lat, l.lng, l.accuracy, l.speed, l.battery FROM locations l
        JOIN (SELECT employee_id, MAX(at) AS m FROM locations WHERE work_date = ?1 GROUP BY employee_id) x
          ON x.employee_id = l.employee_id AND x.m = l.at WHERE l.work_date = ?1`, [today]);
      rows.forEach((p) => { ptBy[p.employee_id] = { at: p.at, lat: p.lat, lng: p.lng, accuracy: p.accuracy, speed: p.speed, battery: p.battery }; });
    } else {
      const pts = await Promise.all(working.map((e) => db.one('locations',
        `employee_id=eq.${q(e.id)}&work_date=eq.${today}&select=at,lat,lng,accuracy,speed,battery&order=at.desc`)));
      working.forEach((e, i) => { ptBy[e.id] = pts[i]; });
    }
    const rows = active.map((e) => {
      const r = attBy[e.id];
      let state;
      if (r && r.last_in) state = 'working';
      else if (r && r.check_in) state = 'done';
      else if (isWeekend) state = 'weekend';
      else state = local.minutes < hmToMin(e.shift_start) ? 'not_yet' : 'absent';
      return {
        employee_id: e.id, name: e.name, phone: e.phone, national_id: e.national_id, code: e.code,
        job_title: e.job_title, department: e.department, shift_start: e.shift_start, shift_end: e.shift_end,
        state, status: r ? r.status : null,
        check_in: r ? r.check_in : null, last_in: r ? r.last_in : null, check_out: r ? r.check_out : null,
        worked_minutes: r ? Number(r.worked_minutes || 0) : 0, in_site: r ? r.in_site : null, out_site: r ? r.out_site : null,
        point: state === 'working' ? (ptBy[e.id] || null) : null,
      };
    });
    return { server_now: nowIso(), today, timezone: s.timezone, weekend: isWeekend, rows };
  },

  // The employee app reports location problems (error code, browser, app or web) so HR can see
  // the real cause when someone can't check in. Max 30 reports per employee per day.
  async emp_client_log(db, a) {
    const e = await requireEmployee(db, a.p_token);
    const since = new Date(Date.now() - 86400e3).toISOString();
    const recent = await db.select('client_logs', `employee_id=eq.${q(e.id)}&at=gte.${q(since)}&select=id&limit=31`);
    if (recent.length >= 30) return { ok: true };
    await db.insert('client_logs', {
      id: uuid(), employee_id: e.id, at: nowIso(), kind: str(a.p_kind, 40) || 'location',
      code: str(a.p_code, 20), message: str(a.p_message, 200), device: str(a.__meta && a.__meta.ua, 300),
      platform: str(a.p_platform, 40), in_app: a.p_in_app ? 1 : 0, permission: str(a.p_permission, 20),
    });
    return { ok: true };
  },

  // Settings → SMS: save the Taqnyat token (write-only) and sender name.
  async admin_save_sms(db, a) {
    await requireAdmin(db, a.p_token);
    const patch = {};
    if (a.p_clear) { patch.sms_token_enc = null; }
    else if (str(a.p_sms_token, 400)) {
      if (!db.env.PIN_KEY) throw new Fail('server_error', 500);
      patch.sms_token_enc = await encryptPin(db, str(a.p_sms_token, 400));
    }
    if (a.p_sender !== undefined) patch.sms_sender = str(a.p_sender, 40) || null;
    if (Object.keys(patch).length) { await db.update('settings', 'id=eq.1', patch); settingsCache = null; }
    const s = await settings(db, true);
    return { ok: true, sms_configured: !!s.sms_token_enc, sms_sender: s.sms_sender || '' };
  },
  // Settings → SMS: balance + the sender names on the Taqnyat account.
  async admin_sms_status(db, a) {
    await requireAdmin(db, a.p_token);
    const s = await settings(db, true);
    const [bal, snd] = await Promise.all([taqnyat(db, s, 'GET', '/account/balance'), taqnyat(db, s, 'GET', '/v1/messages/senders')]);
    if (bal.status === 401 || snd.status === 401) throw new Fail('sms_wrong_token');
    return {
      balance: bal.ok ? { amount: bal.d.balance, currency: bal.d.currency, status: bal.d.accountStatus, expires: bal.d.accountExpiryDate } : null,
      senders: snd.ok && Array.isArray(snd.d.senders) ? snd.d.senders.map((x) => ({ name: x.senderName, status: x.status, destination: x.destination })) : [],
      sender: s.sms_sender || '',
    };
  },
  async admin_sms_test(db, a) {
    await requireAdmin(db, a.p_token);
    await checkRate(db, 'sms_test', 5, 15 * 60e3);
    await recordFail(db, 'sms_test');
    const s = await settings(db, true);
    if (!s.sms_sender) throw new Fail('sms_no_sender');
    const phone = intlPhone(a.p_phone);
    if (!phone) throw new Fail('bad_phone');
    const r = await sendSms(db, s, phone, `رسالة تجريبية من نظام الحضور — ${s.company_name || 'الفكر الصاعد'}. وصولها يعني أن الرسائل النصية تعمل.`);
    if (!r.ok) throw new Fail(r.error === 'wrong_token' ? 'sms_wrong_token' : 'sms_failed:' + r.error, 502);
    return { ok: true, cost: r.cost };
  },
  // Today screen: SMS check-in reminders. Skips anyone who already checked in today, has no mobile,
  // or was already reminded today (unless p_force) — so a double tap never costs twice.
  async admin_send_reminders(db, a) {
    await requireAdmin(db, a.p_token);
    const s = await settings(db, true);
    if (!s.sms_token_enc) throw new Fail('sms_not_configured');
    if (!s.sms_sender) throw new Fail('sms_no_sender');
    const ids = (Array.isArray(a.p_employee_ids) ? a.p_employee_ids : []).map((x) => str(x, 64)).filter(Boolean).slice(0, 40);
    if (!ids.length) throw new Fail('missing_fields');
    const today = localParts(s.timezone).date;
    const inList = `(${ids.map((x) => `"${x.replace(/["\\,()]/g, '')}"`).join(',')})`;
    const [emps, att, logs] = await Promise.all([
      db.select('employees', `id=in.${inList}&select=id,name,phone,shift_start,active`),
      db.select('attendance', `work_date=eq.${today}&employee_id=in.${inList}&select=employee_id,check_in`),
      db.select('sms_log', `work_date=eq.${today}&kind=eq.reminder&status=eq.sent&employee_id=in.${inList}&select=employee_id`),
    ]);
    const checkedIn = new Set(att.filter((r) => r.check_in).map((r) => r.employee_id));
    const reminded = new Set(logs.map((r) => r.employee_id));
    const out = { sent: [], skipped: [], failed: [] };
    const queue = [];
    for (const e of emps) {
      if (!Number(e.active)) { out.skipped.push({ id: e.id, name: e.name, reason: 'inactive' }); continue; }
      if (checkedIn.has(e.id)) { out.skipped.push({ id: e.id, name: e.name, reason: 'checked_in' }); continue; }
      if (reminded.has(e.id) && !a.p_force) { out.skipped.push({ id: e.id, name: e.name, reason: 'already_reminded' }); continue; }
      const phone = intlPhone(e.phone);
      if (!phone) { out.skipped.push({ id: e.id, name: e.name, reason: 'no_phone' }); continue; }
      queue.push({ e, phone });
    }
    // a few at a time; every send is logged in one bulk insert at the end
    const smsRows = [];
    for (let i = 0; i < queue.length; i += 5) {
      await Promise.all(queue.slice(i, i + 5).map(async ({ e, phone }) => {
        const r = await sendSms(db, s, phone, reminderText(s, e, today));
        smsRows.push({ id: uuid(), employee_id: e.id, phone, work_date: today, at: nowIso(), kind: 'reminder',
          status: r.ok ? 'sent' : 'failed', message_id: r.messageId || null, cost: r.cost || null, error: r.ok ? null : r.error });
        (r.ok ? out.sent : out.failed).push({ id: e.id, name: e.name, error: r.error, cost: r.cost });
      }));
      if (out.failed.some((f) => f.error === 'wrong_token')) break; // no point continuing with a bad token
    }
    if (smsRows.length) await db.insert('sms_log', smsRows);
    return out;
  },
  // Today screen: who was already reminded today (to show a ✓ next to their name).
  async admin_reminded_today(db, a) {
    await requireAdmin(db, a.p_token);
    const s = await settings(db);
    const today = localParts(s.timezone).date;
    const logs = await db.select('sms_log', `work_date=eq.${today}&kind=eq.reminder&status=eq.sent&select=employee_id,at`);
    return { today, items: logs };
  },

  // Settings → security: devices signed in to the dashboard.
  async admin_sessions(db, a) {
    await requireAdmin(db, a.p_token);
    const mine = await sha256(String(a.p_token));
    const rows = await db.select('sessions', `kind=eq.admin&expires_at=gt.${q(nowIso())}&select=token_hash,created_at,device,ip,expires_at&order=expires_at.desc`);
    return { items: rows.map((r) => ({
      id: r.token_hash.slice(0, 16), current: r.token_hash === mine,
      created_at: r.created_at || addMs(-7 * 86400e3 + (Date.parse(r.expires_at) - Date.now())), // older sessions: start ≈ expiry − 7 days
      device: r.device ? deviceLabel(r.device) : null, ip: r.ip || null, expires_at: r.expires_at,
    })) };
  },
  async admin_end_session(db, a) {
    await requireAdmin(db, a.p_token);
    const mine = await sha256(String(a.p_token));
    const rows = await db.select('sessions', `kind=eq.admin&select=token_hash`);
    const targets = rows.filter((r) => r.token_hash !== mine && (a.p_all ? true : r.token_hash.slice(0, 16) === String(a.p_id || '')));
    await Promise.all(targets.map((r) => db.remove('sessions', `token_hash=eq.${q(r.token_hash)}`)));
    return { ok: true, ended: targets.length };
  },
  // Settings → location problems reported by employees' phones.
  async admin_client_logs(db, a) {
    await requireAdmin(db, a.p_token);
    const [rows, emps] = await Promise.all([
      db.select('client_logs', 'select=*&order=at.desc&limit=100'),
      db.select('employees', 'select=id,name,phone'),
    ]);
    const by = {}; emps.forEach((e) => { by[e.id] = e; });
    return { items: rows.map((r) => ({ ...r, name: (by[r.employee_id] || {}).name || null, phone: (by[r.employee_id] || {}).phone || null,
      device_label: deviceLabel(r.device) })) };
  },

  // Safety papers: the app photographs the pages and builds one PDF on the phone; this stores it.
  async emp_upload_doc(db, a) {
    const e = await requireEmployee(db, a.p_token);
    const title = str(a.p_title, 100);
    if (!title) throw new Fail('missing_fields');
    const pdf = decodePdf(a.p_pdf);
    const pages = Math.min(200, Math.max(1, Math.round(Number(a.p_pages) || 1)));
    const id = uuid(), created_at = nowIso();
    const path = `${e.id}/${created_at.slice(0, 10)}-${hex(crypto.getRandomValues(new Uint8Array(6)))}.pdf`;
    await db.upload('documents', path, pdf, 'application/pdf');
    let row;
    try {
      row = await db.insert('documents', { id, employee_id: e.id, title, note: str(a.p_note, 300), pages, size_bytes: pdf.length, path, created_at });
    } catch (err) { db.removeFiles('documents', [path]); throw err; }
    return docOut(db, row);
  },

  async emp_docs(db, a) {
    const e = await requireEmployee(db, a.p_token);
    const docs = await db.select('documents', `employee_id=eq.${q(e.id)}&select=*&order=created_at.desc&limit=100`);
    return Promise.all(docs.map((d) => docOut(db, d)));
  },

  /* ───────── admin actions ───────── */
  async admin_login(db, a) {
    await checkRate(db, 'admin', 8, 15 * 60e3);
    const s = await settings(db, true);
    // A password saved before the move to Cloudflare uses more PBKDF2 rounds than Workers can check
    // (max 100,000): ask for a reset by email instead of reporting a wrong password.
    const rounds = Number(String(s.admin_pass_hash || '').split('$')[1]) || 0;
    if (db.env && Number(db.env.HASH_ITER) > 0 && rounds > 100000 && sameUser(a.p_username, s.admin_username)) {
      throw new Fail('password_reset_needed', 401);
    }
    const okPass = await verifySecret(String(a.p_password || ''), s.admin_pass_hash);
    if (!okPass || !sameUser(a.p_username, s.admin_username)) {
      await recordFail(db, 'admin');
      throw new Fail('invalid_login', 401);
    }
    await clearFails(db, 'admin');
    const token = await newSession(db, 'admin', null, 7 * 86400e3, a.__meta);
    // Tell the company email about every dashboard sign-in (never blocks the login).
    if (s.company_email) {
      try { await sendEmail(db.env, { to: s.company_email, fromName: s.company_name, ...loginAlertEmail(s, a.__meta) }); }
      catch (e) { console.error('login alert failed', e && e.message); }
    }
    return { token };
  },

  // Forgot password: username + the one-time recovery code (created in Settings) sets a new
  // password. The used code stops working and a fresh one is returned to be saved.
  async admin_recover(db, a) {
    await checkRate(db, 'admin_recover', 5, 30 * 60e3);
    const s = await settings(db, true);
    const code = cleanRecoveryCode(a.p_code);
    const ok = s.recovery_hash && code.length === 12 && (await verifySecret(code, s.recovery_hash)) && sameUser(a.p_username, s.admin_username);
    if (!ok) { await recordFail(db, 'admin_recover'); throw new Fail('invalid_recovery', 401); }
    const pass = String(a.p_new_password || '');
    if (pass.length < 6) throw new Fail('weak_password');
    const next = newRecoveryCode();
    await db.update('settings', 'id=eq.1', { admin_pass_hash: await hashSecret(pass), recovery_hash: await hashSecret(cleanRecoveryCode(next)) });
    settingsCache = null;
    await Promise.all([db.remove('sessions', 'kind=eq.admin'), clearFails(db, 'admin_recover'), clearFails(db, 'admin')]);
    return { ok: true, recovery_code: next };
  },

  // Forgot password, step 1: emails a 6-digit code to the company email (valid 10 minutes).
  async admin_forgot_send(db, a) {
    await checkRate(db, 'admin_forgot', 4, 15 * 60e3);
    const s = await settings(db, true);
    await recordFail(db, 'admin_forgot'); // every request counts toward the limit
    if (!sameUser(a.p_username, s.admin_username)) throw new Fail('invalid_recovery', 401);
    if (!s.company_email) throw new Fail('no_company_email');
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    await db.update('settings', 'id=eq.1', {
      email_code_hash: await hashSecret(code), email_code_expires: addMs(10 * 60e3), email_code_tries: 0,
    });
    settingsCache = null;
    const status = await sendEmail(db.env, { to: s.company_email, fromName: s.company_name, ...codeEmail(s, code, 10) });
    return { ok: true, email: maskEmail(s.company_email), delivery: status };
  },

  // Forgot password, step 2: the emailed code sets a new password (5 tries per code).
  async admin_forgot_reset(db, a) {
    await checkRate(db, 'admin_recover', 8, 30 * 60e3);
    const s = await settings(db, true);
    const code = digits(a.p_code);
    const live = s.email_code_hash && s.email_code_expires > nowIso() && Number(s.email_code_tries || 0) < 5;
    if (!live) throw new Fail('code_expired');
    if (!sameUser(a.p_username, s.admin_username) || code.length !== 6 || !(await verifySecret(code, s.email_code_hash))) {
      await db.update('settings', 'id=eq.1', { email_code_tries: Number(s.email_code_tries || 0) + 1 });
      settingsCache = null;
      await recordFail(db, 'admin_recover');
      throw new Fail('invalid_recovery', 401);
    }
    const pass = String(a.p_new_password || '');
    if (pass.length < 6) throw new Fail('weak_password');
    await db.update('settings', 'id=eq.1', { admin_pass_hash: await hashSecret(pass), email_code_hash: null, email_code_expires: null, email_code_tries: 0 });
    settingsCache = null;
    await Promise.all([db.remove('sessions', 'kind=eq.admin'), clearFails(db, 'admin_recover'), clearFails(db, 'admin_forgot'), clearFails(db, 'admin')]);
    return { ok: true };
  },

  // Sends a test message to the company email so the admin can check that codes will arrive.
  async admin_test_email(db, a) {
    await requireAdmin(db, a.p_token);
    await checkRate(db, 'admin_test_email', 5, 15 * 60e3);
    await recordFail(db, 'admin_test_email');
    const s = await settings(db, true);
    if (!s.company_email) throw new Fail('no_company_email');
    const status = await sendEmail(db.env, { to: s.company_email, fromName: s.company_name, ...testEmail(s) });
    return { ok: true, email: s.company_email, delivery: status };
  },

  // Changing the password needs the current password; other devices are signed out.
  async admin_change_password(db, a) {
    const sess = await requireAdmin(db, a.p_token);
    await checkRate(db, 'admin_pw', 8, 15 * 60e3);
    const s = await settings(db, true);
    if (!(await verifySecret(String(a.p_current || ''), s.admin_pass_hash))) { await recordFail(db, 'admin_pw'); throw new Fail('wrong_password', 401); }
    const pass = String(a.p_new || '');
    if (pass.length < 6) throw new Fail('weak_password');
    await db.update('settings', 'id=eq.1', { admin_pass_hash: await hashSecret(pass) });
    settingsCache = null;
    await Promise.all([db.remove('sessions', `kind=eq.admin&token_hash=neq.${sess.token_hash}`), clearFails(db, 'admin_pw')]);
    return { ok: true };
  },

  // Creates (or replaces) the recovery code. It is returned once and only its hash is stored.
  async admin_new_recovery_code(db, a) {
    await requireAdmin(db, a.p_token);
    await checkRate(db, 'admin_pw', 8, 15 * 60e3);
    const s = await settings(db, true);
    if (!(await verifySecret(String(a.p_password || ''), s.admin_pass_hash))) { await recordFail(db, 'admin_pw'); throw new Fail('wrong_password', 401); }
    const code = newRecoveryCode();
    await db.update('settings', 'id=eq.1', { recovery_hash: await hashSecret(cleanRecoveryCode(code)) });
    settingsCache = null;
    await clearFails(db, 'admin_pw');
    return { ok: true, recovery_code: code };
  },

  async admin_logout(db, a) {
    if (a.p_token) await db.remove('sessions', `token_hash=eq.${await sha256(String(a.p_token))}&kind=eq.admin`);
    return { ok: true };
  },

  async admin_overview(db, a) {
    const [, s] = await Promise.all([requireAdmin(db, a.p_token), settings(db)]);
    const today = localParts(s.timezone).date;
    const date = validDate(a.p_date) ? a.p_date : today;
    const [emps, att, cars] = await Promise.all([
      db.select('employees', 'active=eq.1&select=*'),
      db.select('attendance', `work_date=gte.${addDays(date, -6)}&work_date=lte.${date}&select=*`),
      db.select('punches', `work_date=eq.${date}&car=eq.1&select=employee_id`),
    ]);
    const inCar = new Set(cars.map((p) => p.employee_id));
    const active = new Set(emps.map((e) => e.id));
    const rows = await Promise.all(emps.map(async (e) => {
      const r = att.find((x) => x.employee_id === e.id && x.work_date === date);
      return {
        id: e.id, code: e.code, name: e.name, national_id: e.national_id || null, phone: e.phone, department: e.department, job_title: e.job_title,
        shift_start: e.shift_start, shift_end: e.shift_end, status: r ? r.status : 'absent',
        ...(r ? await recordOut(db, r, true, housingList(s)) : { attendance_id: null, check_in: null, check_out: null }),
        car: inCar.has(e.id),
      };
    }));
    rows.sort((x, y) => (x.check_in && y.check_in ? x.check_in.localeCompare(y.check_in) : x.check_in ? -1 : y.check_in ? 1 : x.name.localeCompare(y.name, 'ar')));
    const week = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(date, -i);
      const day = att.filter((x) => x.work_date === d && active.has(x.employee_id));
      week.push({ d, on_time: day.filter((x) => x.status === 'present').length, late: day.filter((x) => x.status === 'late').length });
    }
    return { date, today, company: s.company_name, timezone: s.timezone, rows, week };
  },

  async admin_list(db, a) {
    // Data is fetched alongside the session check, but nothing is returned unless the check passes.
    const [, emps, s] = await Promise.all([requireAdmin(db, a.p_token), db.select('employees', 'select=*&order=created_at.asc'), settings(db)]);
    return {
      employees: await Promise.all(emps.map(async (e) => ({ ...empOut(e), pin: await decryptPin(db, e.pin_enc) }))),
      settings: {
        company_name: s.company_name, timezone: s.timezone, grace_minutes: Number(s.grace_minutes),
        company_email: s.company_email || '', company_phone: s.company_phone || '', gm_phone: s.gm_phone || '',
        admin_username: s.admin_username, has_recovery_code: !!s.recovery_hash,
        weekend_days: String(s.weekend_days == null ? '5' : s.weekend_days).split(',').filter((x) => x !== '').map(Number),
        sms_configured: !!s.sms_token_enc, sms_sender: s.sms_sender || '',
        housing: housingList(s), housing_radius_m: HOUSING_RADIUS_M,
      },
    };
  },

  // Create (no id) or update (with id; only the fields sent are changed).
  async admin_save_employee(db, a) {
    await requireAdmin(db, a.p_token);
    const p = a.p || {};
    const id = str(p.id, 64);
    const all = await db.select('employees', `select=${EMP_COLS}`);
    let cur = null;
    if (id) { cur = await db.one('employees', `id=eq.${q(id)}&select=*`); if (!cur) throw new Fail('not_found', 404); }
    const row = await employeeRow(db, p, cur, all);
    const pin = row._pin || null; delete row._pin;
    let saved;
    if (!cur) saved = await db.insert('employees', { id: uuid(), created_at: nowIso(), ...row });
    else {
      saved = Object.keys(row).length ? (await db.update('employees', `id=eq.${q(id)}`, row))[0] : cur;
      if (pin || row.active === 0) await db.remove('sessions', `employee_id=eq.${q(id)}`);
    }
    return { ...empOut(saved), pin: pin || await decryptPin(db, saved.pin_enc) };
  },

  // Adds or updates many employees from a spreadsheet (up to 60 rows per call). A row matches an
  // existing employee by national ID, or by mobile when that employee has no ID yet.
  async admin_import_employees(db, a) {
    await requireAdmin(db, a.p_token);
    const rows = Array.isArray(a.p_rows) ? a.p_rows.slice(0, 45) : [];
    const all = await db.select('employees', 'select=*');
    const jobs = [];
    const results = [];
    const seen = new Set();
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i] && typeof rows[i] === 'object' ? { ...rows[i] } : {};
      try {
        const nid = digits(p.national_id), key = p.phone ? phoneKey(p.phone) : null;
        if (nid && seen.has(nid)) throw new Fail('duplicate_national_id'); // the same ID twice in one file
        if (nid) seen.add(nid);
        const cur = (nid && all.find((x) => x.national_id === nid)) || (key && all.find((x) => !x.national_id && x.phone_key === key)) || null;
        if (!cur && !String(p.pin || '').trim()) p.pin = randomPin();
        if (cur) for (const k of Object.keys(p)) if (p[k] === '' || p[k] == null) delete p[k]; // blank cells keep current values
        const row = await employeeRow(db, p, cur, all);
        delete row._pin;
        const id = cur ? cur.id : uuid();
        if (cur) Object.assign(cur, row); else all.push({ id, ...row });
        jobs.push({ i, id, cur: !!cur, row });
        results[i] = { ok: true, action: cur ? 'updated' : 'created' };
      } catch (err) {
        results[i] = { ok: false, error: err instanceof Fail ? err.message : 'server_error' };
      }
    }
    const written = await pool(jobs, 6, (j) => (j.cur
      ? (Object.keys(j.row).length ? db.update('employees', `id=eq.${q(j.id)}`, j.row) : null)
      : db.insert('employees', { id: j.id, created_at: nowIso(), ...j.row })));
    written.forEach((w, k) => { if (!w.ok) results[jobs[k].i] = { ok: false, error: w.error instanceof Fail ? w.error.message : 'server_error' }; });
    return { results };
  },

  // Sets the same working hours for many employees at once.
  async admin_bulk_hours(db, a) {
    await requireAdmin(db, a.p_token);
    const ids = (Array.isArray(a.p_ids) ? a.p_ids : []).map((x) => String(x)).filter((x) => /^[\w-]{1,64}$/.test(x)).slice(0, 500);
    if (!ids.length || !validHm(String(a.p_shift_start)) || !validHm(String(a.p_shift_end))) throw new Fail('missing_fields');
    const patch = { shift_start: String(a.p_shift_start).slice(0, 5), shift_end: String(a.p_shift_end).slice(0, 5) };
    let updated = 0;
    for (let i = 0; i < ids.length; i += 40) { // one update per 40 employees
      const part = ids.slice(i, i + 40);
      const rows = await db.update('employees', `id=in.(${part.map((x) => `"${x}"`).join(',')})`, patch);
      updated += (rows || []).length;
    }
    return { ok: true, updated };
  },

  // Sets a new PIN (the given one, or a random 4-digit PIN) and signs the employee out everywhere.
  async admin_reset_pin(db, a) {
    await requireAdmin(db, a.p_token);
    const id = str(a.p_id, 64);
    if (!id) throw new Fail('missing_fields');
    const pin = str(a.p_pin, 20) || randomPin();
    if (!/^\d{4,8}$/.test(pin)) throw new Fail('bad_pin');
    const [saved] = await db.update('employees', `id=eq.${q(id)}`, { pin_hash: await hashSecret(pin), pin_enc: await encryptPin(db, pin) });
    if (!saved) throw new Fail('not_found', 404);
    await db.remove('sessions', `employee_id=eq.${q(id)}`);
    return { ok: true, pin };
  },

  async admin_delete_employee(db, a) {
    await requireAdmin(db, a.p_token);
    const id = str(a.p_id, 64);
    if (!id) throw new Fail('missing_fields');
    const prints = await db.select('punches', `employee_id=eq.${q(id)}&select=photo`);
    await db.removeFiles('selfies', prints.map((r) => r.photo).filter(Boolean));
    await db.remove('sessions', `employee_id=eq.${q(id)}`);
    await db.remove('punches', `employee_id=eq.${q(id)}`);
    await db.remove('attendance', `employee_id=eq.${q(id)}`);
    const docs = await db.select('documents', `employee_id=eq.${q(id)}&select=path`);
    await db.removeFiles('documents', docs.map((d) => d.path));
    await db.remove('documents', `employee_id=eq.${q(id)}`);
    await db.remove('employees', `id=eq.${q(id)}`);
    return { ok: true };
  },

  async admin_attendance(db, a) {
    await requireAdmin(db, a.p_token);
    if (!validDate(a.p_from) || !validDate(a.p_to)) throw new Fail('missing_fields');
    let query = `work_date=gte.${a.p_from}&work_date=lte.${a.p_to}&select=*&order=work_date.desc,check_in.asc`;
    if (a.p_employee) query += `&employee_id=eq.${q(String(a.p_employee))}`;
    const [att, emps, s] = await Promise.all([db.select('attendance', query), db.select('employees', 'select=id,code,name,phone,department'), settings(db)]);
    const housing = housingList(s);
    return Promise.all(att.map(async (r) => {
      const e = emps.find((x) => x.id === r.employee_id) || {};
      return { ...(await recordOut(db, r, !!a.p_photos, housing)), id: r.id, work_date: r.work_date, status: r.status,
        employee_id: r.employee_id, code: e.code, name: e.name || '—', phone: e.phone, department: e.department };
    }));
  },

  // Every print ever (newest first), with photo and location. Page with p_before (the last `at` seen).
  async admin_punches(db, a) {
    await requireAdmin(db, a.p_token);
    const withPhotos = a.p_photos !== false; // exports skip photo links and may ask for bigger pages
    const limit = Math.min(withPhotos ? 100 : 500, Math.max(1, Math.round(Number(a.p_limit) || 40)));
    let query = `select=*&order=at.desc&limit=${limit}`;
    if (validDate(a.p_from)) query += `&work_date=gte.${a.p_from}`;
    if (validDate(a.p_to)) query += `&work_date=lte.${a.p_to}`;
    if (a.p_before && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(a.p_before)) query += `&at=lt.${q(a.p_before)}`;
    const emps = await db.select('employees', 'select=id,name,phone,national_id,code,department');
    // Search: name, ID / Iqama, mobile, employee no. or department of the employee
    const term = searchNorm(String(a.p_q || '').slice(0, 60));
    let ids = a.p_employee ? [String(a.p_employee)] : null;
    if (term) {
      const hit = emps.filter((e) => searchMatch(term, [e.name, e.department, e.national_id, e.phone, e.code]));
      const hitIds = hit.map((e) => e.id).filter((id) => !ids || ids.includes(id));
      if (!hitIds.length) return { items: [], next_before: null };
      ids = hitIds;
    }
    if (ids) query += ids.length === 1 ? `&employee_id=eq.${q(ids[0])}` : `&employee_id=in.(${ids.map((x) => `"${String(x).replace(/["\\]/g, '')}"`).join(',')})`;
    const [prints, s] = await Promise.all([db.select('punches', query), settings(db)]);
    const housing = housingList(s);
    // «late»/«present» as decided at check-in, with the shift the employee had that day (it may have changed since).
    const status = new Map();
    if (prints.length) {
      const dates = prints.map((p) => p.work_date).sort();
      let dq = `work_date=gte.${dates[0]}&work_date=lte.${dates[dates.length - 1]}&select=employee_id,work_date,status`;
      if (ids && ids.length === 1) dq += `&employee_id=eq.${q(ids[0])}`;
      (await db.select('attendance', dq)).forEach((r) => status.set(r.employee_id + '|' + r.work_date, r.status));
    }
    const items = await Promise.all(prints.map(async (p) => ({
      ...(await punchOut(db, p, emps.find((e) => e.id === p.employee_id), withPhotos, housing)),
      day_status: status.get(p.employee_id + '|' + p.work_date) || null,
    })));
    return { items, next_before: prints.length === limit ? prints[prints.length - 1].at : null };
  },

  // Selfies taken inside a car. The dashboard looks at each new photo in the admin's browser
  // (assets/car-check.js) and saves only the answer: punches.car = 1 car, 0 not, NULL not checked yet.
  async admin_car_pending(db, a) {
    await requireAdmin(db, a.p_token);
    const limit = Math.min(100, Math.max(1, Math.round(Number(a.p_limit) || 40)));
    const rows = await db.select('punches', `car=is.null&photo=not.is.null&select=id,photo&order=at.desc&limit=${limit}`);
    return { items: await Promise.all(rows.map(async (p) => ({ id: p.id, photo_url: await db.signed('selfies', p.photo) }))) };
  },
  // p_items: [{id, car}] from the automatic check (never replaces an answer already saved),
  // or p_id + p_car when the admin corrects one print.
  async admin_car_save(db, a) {
    await requireAdmin(db, a.p_token);
    if (a.p_id) {
      const rows = await db.update('punches', `id=eq.${q(String(a.p_id))}`, { car: a.p_car ? 1 : 0 });
      if (!rows.length) throw new Fail('not_found', 404);
      return { ok: true };
    }
    if (!Array.isArray(a.p_items) || a.p_items.length > 100) throw new Fail('missing_fields');
    for (const car of [1, 0]) {
      const ids = a.p_items.filter((x) => x && x.id && (x.car ? 1 : 0) === car).map((x) => String(x.id).replace(/[^\w-]/g, ''));
      for (let i = 0; i < ids.length; i += 90) {
        await db.update('punches', `id=in.(${ids.slice(i, i + 90).map((x) => `"${x}"`).join(',')})&car=is.null`, { car });
      }
    }
    return { ok: true };
  },

  // All uploaded safety papers (newest first). Page with p_before (the last created_at seen).
  async admin_docs(db, a) {
    await requireAdmin(db, a.p_token);
    const limit = Math.min(100, Math.max(1, Math.round(Number(a.p_limit) || 40)));
    let query = `select=*&order=created_at.desc&limit=${limit}`;
    if (a.p_employee) query += `&employee_id=eq.${q(String(a.p_employee))}`;
    if (a.p_before && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(a.p_before)) query += `&created_at=lt.${q(a.p_before)}`;
    // Search by employee name / ID / mobile (same rules as every other search box).
    const term = searchNorm(String(a.p_q || '').slice(0, 60));
    let emps = null;
    if (term) {
      emps = await db.select('employees', 'select=id,name,phone,national_id,code');
      const ids = emps.filter((e) => searchMatch(term, [e.name, e.national_id, e.phone, e.code])).map((e) => e.id)
        .filter((id) => !a.p_employee || id === String(a.p_employee));
      if (!ids.length) return { items: [], next_before: null };
      query += ids.length === 1 ? `&employee_id=eq.${q(ids[0])}` : `&employee_id=in.(${ids.map((x) => `"${String(x).replace(/["\\,()]/g, '')}"`).join(',')})`;
    }
    const [docs, empList] = await Promise.all([db.select('documents', query), emps ? Promise.resolve(emps) : db.select('employees', 'select=id,name,phone')]);
    emps = empList;
    const items = await Promise.all(docs.map((d) => docOut(db, d, emps.find((e) => e.id === d.employee_id) || { name: '—' })));
    return { items, next_before: docs.length === limit ? docs[docs.length - 1].created_at : null };
  },

  async admin_delete_doc(db, a) {
    await requireAdmin(db, a.p_token);
    const id = str(a.p_id, 64);
    if (!id) throw new Fail('missing_fields');
    const d = await db.one('documents', `id=eq.${q(id)}&select=path`);
    if (d) await db.removeFiles('documents', [d.path]);
    await db.remove('documents', `id=eq.${q(id)}`);
    return { ok: true };
  },

  async admin_delete_attendance(db, a) {
    await requireAdmin(db, a.p_token);
    const id = str(a.p_id, 64);
    if (!id) throw new Fail('missing_fields');
    const r = await db.one('attendance', `id=eq.${q(id)}&select=employee_id,work_date`);
    if (r) {
      const day = `employee_id=eq.${q(r.employee_id)}&work_date=eq.${r.work_date}`;
      const prints = await db.select('punches', `${day}&select=photo`);
      await db.removeFiles('selfies', prints.map((x) => x.photo).filter(Boolean));
      await db.remove('punches', day);
    }
    await db.remove('attendance', `id=eq.${q(id)}`);
    return { ok: true };
  },

  async admin_save_settings(db, a) {
    await requireAdmin(db, a.p_token);
    const p = a.p || {};
    const patch = {};
    if (str(p.company_name)) patch.company_name = str(p.company_name);
    if (str(p.timezone, 60)) {
      try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }); } catch { throw new Fail('bad_timezone'); }
      patch.timezone = p.timezone;
    }
    if (p.grace_minutes !== undefined && p.grace_minutes !== '') {
      const g = Math.round(Number(p.grace_minutes));
      if (!isFinite(g) || g < 0 || g > 240) throw new Fail('missing_fields');
      patch.grace_minutes = g;
    }
    const cur = await settings(db, true);
    if (p.company_email !== undefined) {
      const email = str(p.company_email, 120);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail('bad_email');
      // the company email receives password recovery codes, so changing it needs the password
      if ((email || null) !== (cur.company_email || null)) {
        await checkRate(db, 'admin_pw', 8, 15 * 60e3);
        if (!(await verifySecret(String(p.current_password || ''), cur.admin_pass_hash))) {
          if (p.current_password) await recordFail(db, 'admin_pw');
          throw new Fail(p.current_password ? 'wrong_password' : 'password_required', 401);
        }
        patch.company_email = email;
        patch.email_code_hash = null; patch.email_code_expires = null; patch.email_code_tries = 0;
      }
    }
    if (p.company_phone !== undefined) patch.company_phone = str(p.company_phone, 30);
    if (p.gm_phone !== undefined) {
      const gm = str(p.gm_phone, 30);
      if (gm && digits(gm).length < 9) throw new Fail('bad_phone');
      patch.gm_phone = gm;
    }
    if (p.admin_username !== undefined) {
      const user = String(p.admin_username || '').trim();
      if (!/^[A-Za-z0-9._@-]{3,40}$/.test(user)) throw new Fail('bad_username');
      patch.admin_username = user;
    }
    if (p.weekend_days !== undefined) {
      const days = (Array.isArray(p.weekend_days) ? p.weekend_days : String(p.weekend_days).split(','))
        .map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6);
      patch.weekend_days = Array.from(new Set(days)).sort().join(',');
    }
    if (p.housing !== undefined) {
      if (!Array.isArray(p.housing) || p.housing.length > 20) throw new Fail('bad_housing');
      const list = p.housing.map((h) => ({ name: String((h && h.name) || '').trim().slice(0, 60), lat: Number(h && h.lat), lng: Number(h && h.lng) }));
      if (list.some((h) => !h.name || !(Math.abs(h.lat) <= 90) || !(Math.abs(h.lng) <= 180) || (h.lat === 0 && h.lng === 0))) throw new Fail('bad_housing');
      patch.housing = JSON.stringify(list.map((h) => ({ name: h.name, lat: Math.round(h.lat * 1e6) / 1e6, lng: Math.round(h.lng * 1e6) / 1e6 })));
    }
    // The password is changed with admin_change_password (needs the current password).
    if (Object.keys(patch).length) await db.update('settings', 'id=eq.1', patch);
    settingsCache = null;
    return { ok: true };
  },
};

/* ───────── entry ───────── */
export default async function handler(req, ctx) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return Response.json({ message: 'method_not_allowed' }, { status: 405 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ message: 'bad_request' }, { status: 400 }); }
  const fn = actions[String(body && body.action).replace(/^alfikr_/, '')];
  if (!fn || !Object.prototype.hasOwnProperty.call(actions, String(body.action).replace(/^alfikr_/, ''))) {
    return Response.json({ message: 'unknown_action' }, { status: 400 });
  }
  body.__meta = {
    ua: req.headers.get('user-agent') || '',
    ip: (req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0] || '').trim(),
  };
  if (ctx.env && Number(ctx.env.HASH_ITER) > 0) PBKDF2_ITER = Number(ctx.env.HASH_ITER);
  try {
    return Response.json(await fn((ctx.makeDb || makeDb)(ctx), body));
  } catch (err) {
    if (err instanceof Fail) return Response.json({ message: err.message }, { status: err.status });
    console.error('unhandled', err && err.stack ? err.stack : String(err));
    return Response.json({ message: 'server_error' }, { status: 500 });
  }
}
