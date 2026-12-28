/* الفكر الصاعد — shared helpers: API, formatting, UI primitives */
(function () {
  // Backend: Cloudflare Worker (cloudflare/worker.js) — every read/write goes through its `api`
  // endpoint. The old ForgeBase address still works as a relay for apps installed before the move.
  // `key` is the old ForgeBase anon key (public, harmless); the Worker ignores it.
  const CONFIG = {
    url: 'https://api.alfikr.workers.dev',
    key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJmb3JnZWJhc2UiLCJyZWYiOiJlYXZ2bXlzdmJubGR6YWV2cnRraSIsInJvbGUiOiJhbm9uIiwia2lkIjoiNzM2NzI0ZGMtYzE2My00NTUxLWJhMjItZDYyNTVmNjE2OTAwIiwiaWF0IjoxNzk1MzY1MjkzfQ.cIKnLN2Ssm5Mdbb4FETwph0ti1F4n1D2Ly_Epcg5a1M',
  };
  // Formatting locale follows the chosen language (see i18n.js).
  const I = window.FikrI18n || { lang: 'ar', locale: 'ar-u-nu-latn', T: (x) => x };
  const L = () => I.locale;

  const ERRORS = {
    invalid_login: 'بيانات الدخول غير صحيحة',
    sms_not_configured: 'أضف مفتاح تقنيات في الإعدادات ← الرسائل النصية أولاً',
    sms_no_sender: 'اختر اسم المرسل في الإعدادات ← الرسائل النصية',
    sms_wrong_token: 'مفتاح تقنيات غير صحيح، انسخه من لوحة تقنيات مرة أخرى',
    too_many_attempts: 'محاولات كثيرة، حاول مرة أخرى بعد قليل',
    unauthorized: 'انتهت الجلسة، الرجاء تسجيل الدخول مجدداً',
    location_required: 'شغّل خدمة الموقع واسمح للمتصفح بالوصول إليها لتسجيل البصمة',
    photo_required: 'يجب التقاط صورة سيلفي واضحة لتسجيل البصمة',
    photo_upload_failed: 'تعذّر حفظ الصورة، حاول مرة أخرى',
    camera_denied: 'اسمح للتطبيق باستخدام الكاميرا من إعدادات المتصفح',
    bad_phone: 'رقم الجوال غير صحيح',
    bad_national_id: 'رقم الهوية / الإقامة يجب أن يتكون من 10 أرقام',
    duplicate_national_id: 'رقم الهوية / الإقامة مسجّل لموظف آخر',
    invalid_recovery: 'اسم المستخدم أو رمز الاسترداد غير صحيح',
    wrong_password: 'كلمة المرور الحالية غير صحيحة',
    bad_username: 'اسم المستخدم يجب أن يكون من 3 إلى 40 حرفاً إنجليزياً أو رقماً',
    bad_email: 'صيغة البريد الإلكتروني غير صحيحة',
    bad_housing: 'تحقق من بيانات سكن الموظفين: اكتب اسماً وإحداثيات صحيحة لكل سكن',
    password_reset_needed: 'تم نقل النظام إلى خادم جديد أسرع. اضغط «نسيت كلمة المرور؟» لتعيين كلمة مرور جديدة برمز يصل إلى إيميل الشركة',
    no_company_email: 'لا يوجد إيميل شركة في الإعدادات. استخدم الرمز الاحتياطي أو تواصل مع الدعم الفني',
    email_failed: 'تعذّر إرسال الإيميل، حاول مرة أخرى بعد قليل',
    code_expired: 'انتهت صلاحية الرمز، اطلب رمزاً جديداً',
    password_required: 'أدخل كلمة المرور الحالية للمتابعة',
    duplicate_phone: 'رقم الجوال مسجّل لموظف آخر',
    not_found: 'العنصر غير موجود',
    conflict: 'تعارض في البيانات، حدّث الصفحة وحاول مجدداً',
    already_checked_in: 'تم تسجيل حضورك مسبقاً اليوم',
    already_checked_out: 'تم تسجيل انصرافك مسبقاً اليوم',
    not_checked_in: 'يجب تسجيل الحضور أولاً',
    missing_fields: 'الرجاء تعبئة الحقول المطلوبة',
    bad_pin: 'الرمز السري يجب أن يكون من 4 إلى 8 أرقام',
    duplicate_code: 'الرقم الوظيفي مستخدم لموظف آخر',
    weak_password: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
    bad_timezone: 'المنطقة الزمنية غير صحيحة',
    network: 'تعذّر الاتصال بالخادم، تحقق من الإنترنت',
    pdf_required: 'الملف غير صالح، صوّر الصفحات مرة أخرى',
    pdf_too_large: 'الملف كبير جداً، قلّل عدد الصفحات',
  };

  class ApiError extends Error {
    constructor(code) { super(code); this.code = code; }
  }

  function errorText(err) {
    const code = (err && (err.code || err.message)) || 'network';
    if (/^sms_failed:/.test(code)) return I.T('تعذّر إرسال الرسالة') + ': ' + code.slice(11);
    return ERRORS[code] || 'حدث خطأ غير متوقع، حاول مرة أخرى';
  }

  async function rpc(fn, args) {
    let res;
    try {
      res = await fetch(`${CONFIG.url}/functions/v1/api`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: CONFIG.key, Authorization: `Bearer ${CONFIG.key}` },
        body: JSON.stringify(Object.assign({ action: fn.replace(/^alfikr_/, '') }, args || {})),
      });
    } catch (e) {
      throw new ApiError('network');
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    if (!res.ok) throw new ApiError((data && data.message) || 'network');
    return data;
  }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  /* ── formatting ── */
  // All times are shown on the 12-hour clock (6:30 ص / 6:30 AM).
  function fmtTime(iso, tz) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString(L(), { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz });
  }
  // "HH:MM" (24-hour, as stored) → "6:30 ص" / "6:30 AM"
  // On screen each time is wrapped in a left-to-right isolate so "7:00 ص – 3:00 م" never gets
  // scrambled next to Arabic text; plain = true (Excel cells, SMS text) leaves the marks out.
  function fmtHM(hm, plain) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
    if (!m) return hm || '';
    const h = Number(m[1]) % 24;
    const pm = h >= 12;
    const ap = I.lang === 'en' ? (pm ? 'PM' : 'AM') : (pm ? 'م' : 'ص');
    const t = `${h % 12 || 12}:${m[2]} ${ap}`;
    return plain ? t : `\u2066${t}\u2069`;
  }
  // A 12-hour time picker: hour · minute · ص/م. The value is kept as "HH:MM" in a hidden input
  // (with the given attributes, e.g. id or name), so forms and code read it like a normal field.
  function time12(attrs, value) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(value || '')) || [0, '8', '00'];
    const h24 = Number(m[1]) % 24, min = m[2];
    const h12 = h24 % 12 || 12;
    const mins = []; for (let i = 0; i < 60; i += 5) mins.push(String(i).padStart(2, '0'));
    if (!mins.includes(min)) { mins.push(min); mins.sort(); }
    const en = I.lang === 'en';
    return `<span class="t12" data-t12><input type="hidden" ${attrs} value="${String(h24).padStart(2, '0')}:${min}">` +
      `<select class="input t12-h" aria-label="${en ? 'Hour' : 'الساعة'}">${[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => `<option value="${h}"${h === h12 ? ' selected' : ''}>${h}</option>`).join('')}</select>` +
      `<b>:</b><select class="input t12-m" aria-label="${en ? 'Minute' : 'الدقيقة'}">${mins.map((x) => `<option${x === min ? ' selected' : ''}>${x}</option>`).join('')}</select>` +
      `<select class="input t12-p" aria-label="${en ? 'AM / PM' : 'صباحاً / مساءً'}"><option value="am"${h24 < 12 ? ' selected' : ''}>${en ? 'AM' : 'ص'}</option><option value="pm"${h24 >= 12 ? ' selected' : ''}>${en ? 'PM' : 'م'}</option></select></span>`;
  }
  function bindTime12(root) {
    root.querySelectorAll('[data-t12]').forEach((w) => {
      if (w.dataset.bound) return; w.dataset.bound = '1';
      const hid = w.querySelector('input'), [sh, sm, sp] = w.querySelectorAll('select');
      const write = () => {
        const h = (Number(sh.value) % 12) + (sp.value === 'pm' ? 12 : 0);
        hid.value = `${String(h).padStart(2, '0')}:${sm.value}`;
        hid.dispatchEvent(new Event('input', { bubbles: true }));
        hid.dispatchEvent(new Event('change', { bubbles: true }));
      };
      [sh, sm, sp].forEach((s) => s.addEventListener('change', write));
    });
  }
  // After code sets the hidden value (e.g. a preset button), show it in the selects.
  function syncTime12(hid) {
    const w = hid && hid.closest('[data-t12]');
    const m = w && /^(\d{1,2}):(\d{2})/.exec(hid.value);
    if (!m) return;
    const [sh, sm, sp] = w.querySelectorAll('select');
    const h = Number(m[1]) % 24;
    sh.value = String(h % 12 || 12);
    if (![...sm.options].some((o) => o.value === m[2])) sm.add(new Option(m[2], m[2]));
    sm.value = m[2];
    sp.value = h >= 12 ? 'pm' : 'am';
  }
  function fmtDate(d, opts) {
    const date = typeof d === 'string' && d.length === 10 ? new Date(d + 'T12:00:00Z') : new Date(d);
    const o = Object.assign({ weekday: 'long', day: 'numeric', month: 'long' }, opts || {});
    if (typeof d === 'string' && d.length === 10) o.timeZone = 'UTC';
    return date.toLocaleDateString(L(), o);
  }
  function fmtHijri(tz) {
    try {
      const loc = I.lang === 'en' ? 'en-u-ca-islamic-umalqura' : 'ar-SA-u-ca-islamic-umalqura-nu-latn';
      return new Date().toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz });
    } catch (e) { return ''; }
  }
  function fmtDuration(ms) {
    if (ms == null || ms < 0) return '—';
    const m = Math.floor(ms / 60000);
    const h = Math.floor(m / 60);
    const mm = m % 60;
    if (I.lang === 'en') return h === 0 ? `${mm}m` : `${h}h${mm ? ' ' + mm + 'm' : ''}`;
    if (h === 0) return `${mm} د`;
    return `${h} س ${mm ? mm + ' د' : ''}`.trim();
  }
  function fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const p = (n) => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  }
  function todayISO(tz) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function addDays(iso, n) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '؟';
    const first = (w) => (w.length > 2 && w.startsWith('ال') ? w[2] : w[0]);
    return (first(parts[0]) + (parts[1] ? '\u200c' + first(parts[1]) : '')).toUpperCase();
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const STATUS = {
    present: { label: 'في الوقت', cls: 'ok' },
    late: { label: 'متأخر', cls: 'warn' },
    absent: { label: 'غائب', cls: 'bad' },
    out: { label: 'انصرف', cls: 'info' },
    off: { label: 'إجازة أسبوعية', cls: 'mute' },
  };
  function statusPill(status) {
    const s = STATUS[status] || { label: status, cls: 'mute' };
    return `<span class="pill ${s.cls}">${s.label}</span>`;
  }

  /* ── UI primitives ── */
  function toast(msg, type) {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3200);
  }

  function sheet(html, onMount, onClose) {
    const bd = document.createElement('div');
    bd.className = 'sheet-backdrop';
    const sh = document.createElement('div');
    sh.className = 'sheet';
    sh.setAttribute('role', 'dialog');
    sh.innerHTML = '<div class="grip"></div>' + html;
    document.body.append(bd, sh);
    document.body.style.overflow = 'hidden';
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (onClose) onClose();
      sh.classList.add('closing'); bd.classList.add('closing');
      document.body.style.overflow = '';
      setTimeout(() => { sh.remove(); bd.remove(); }, 250);
    };
    bd.addEventListener('click', close);
    sh.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    if (onMount) onMount(sh, close);
    return close;
  }

  function confirmSheet(title, text, okLabel) {
    return new Promise((resolve) => {
      let done = false;
      sheet(`<div class="confirm-box"><div class="ico">!</div><h3>${esc(title)}</h3>
        <p class="muted small">${esc(text)}</p></div>
        <div class="grid-2" style="margin-top:14px"><button class="btn ghost" data-close>إلغاء</button>
        <button class="btn danger" id="cfOk">${esc(okLabel || 'تأكيد')}</button></div>`,
      (el, close) => {
        el.querySelector('#cfOk').onclick = () => { done = true; close(); resolve(true); };
      }, () => { if (!done) resolve(false); });
    });
  }

  function busy(btn, on) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span>'; btn.disabled = true; }
    else { btn.innerHTML = btn.dataset.label || btn.innerHTML; btn.disabled = false; }
  }

  function countUp(el, to, dur) {
    const from = Number(el.dataset.v || 0);
    el.dataset.v = to;
    const start = performance.now();
    const d = dur || 700;
    const step = (now) => {
      const p = Math.min(1, (now - start) / d);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(from + (to - from) * e).toLocaleString(L());
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }

  function distanceM(lat1, lng1, lat2, lng2) {
    const R = 6371000, toR = (x) => (x * Math.PI) / 180;
    const dLat = toR(lat2 - lat1), dLng = toR(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M8 14h3M8 17h6"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.8 3 2.6 3.5 5.2"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l-5-5 5-5M5 12h12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5"/></svg>',
    finger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11v3a8 8 0 0 1-1.5 4.7"/><path d="M8.5 7.5A5 5 0 0 1 17 11v2.5a12 12 0 0 1-.7 4"/><path d="M5.6 9.4A8 8 0 0 1 12 3a8 8 0 0 1 8 8v1"/><path d="M8.5 11a3.5 3.5 0 0 1 7 0v2a10 10 0 0 1-2 6"/><path d="M5 13.5a12 12 0 0 0 1 4.5"/><path d="M8.6 14.5a10 10 0 0 1-.2 5.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19.5 7"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 1.8a8.2 8.2 0 1 1-4.3 15.2l-.3-.2-2.9.8.8-2.8-.2-.3A8.2 8.2 0 0 1 12 3.800zm-3.200 4c-.2 0-.5 0-.7.300-.3.300-1 .900-1 2.300s1 2.700 1.200 2.900c.1.200 2 3.100 4.900 4.300 2.400 1 2.900.800 3.400.700.500 0 1.700-.700 1.900-1.300.200-.700.200-1.200.200-1.300-.100-.200-.300-.200-.600-.400l-2-.900c-.200-.100-.500-.100-.700.100l-.900 1.100c-.100.200-.300.200-.600.100-.300-.200-1.200-.500-2.300-1.400-.800-.800-1.400-1.700-1.600-2-.100-.300 0-.400.100-.600l.500-.500.300-.500v-.500l-.900-2.200c-.200-.500-.500-.500-.700-.500z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/></svg>',
    id: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2.500"/><circle cx="8" cy="11" r="2.200"/><path d="M4.800 16c.600-1.400 1.800-2 3.200-2s2.600.600 3.200 2M14 10h5M14 14h4"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.600 6.200A9.700 9.700 0 0 1 12 6c6.400 0 10 6 10 6a17 17 0 0 1-3.200 3.800M6.300 7.300A17 17 0 0 0 2 12s3.600 6 10 6c1.300 0 2.500-.200 3.600-.700M9.900 9.900a3 3 0 0 0 4.200 4.200"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M16 7l3 3M14 9l2 2"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  };

  // Search that works the way people type Arabic names: every word may match on its own and in any
  // order ("محمد احمد" finds "محمد عبدالله أحمد"), أ/إ/آ = ا, ة = ه, ى = ي, Arabic digits = 0-9,
  // and "عبد الله" = "عبدالله". Numbers (3+ digits) match inside IDs / mobiles.
  function norm(v) {
    return String(v == null ? '' : v).toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/\s+/g, ' ').trim();
  }
  function match(query, fields) {
    const q = norm(query);
    if (!q) return true;
    const hay = norm((fields || []).join(' '));
    const digitsHay = (fields || []).map((f) => norm(f).replace(/\D/g, '')).join(' ');
    const ok = q.split(' ').every((w) => {
      if (hay.includes(w)) return true;
      const d = w.replace(/\D/g, '');
      return d.length >= 3 && d.length === w.length && digitsHay.includes(d);
    });
    return ok || hay.replace(/ /g, '').includes(q.replace(/ /g, ''));
  }

  // Store links for the employee apps. When BOTH are set, opening the employee website in a normal
  // browser shows a "download the app" screen instead (the apps themselves still load the site inside).
  // Add ?web=1 to the address to open the website anyway.
  const APP_LINKS = {
    ios: '',      // App Store / TestFlight link, e.g. https://apps.apple.com/app/id…
    android: 'https://github.com/ahmedps520-svg/alfikralsaad/releases/download/android-latest/alfikr-attendance.apk', // direct download (no Google Play)
  };

  // Bridge to the Android app (window.AlfikrNative). In a normal browser these are safe no-ops.
  // The app uses the token + shift state to share location ONLY while the employee is on shift.
  const N = window.AlfikrNative;
  const native = {
    present: !!N,
    setToken(t) { try { if (N && N.setToken) N.setToken(String(t || '')); } catch (e) {} },
    clearToken() { try { if (N && N.clearToken) N.clearToken(); } catch (e) {} },
    shiftOpen(b) { try { if (N && N.shiftOpen) N.shiftOpen(!!b); } catch (e) {} },
  };

  window.Fikr = {
    get LOCALE() { return L(); }, get lang() { return I.lang; }, T: I.T, langSwitch: (x) => (I.switchHtml ? I.switchHtml(x) : ''),
    CONFIG, rpc, errorText, store, fmtTime, fmtHM, time12, bindTime12, syncTime12, fmtDate, fmtHijri, fmtDuration, fmtClock, todayISO, addDays,
    initials, esc, statusPill, STATUS, toast, sheet, confirmSheet, busy, countUp, vibrate, distanceM, ICONS, native, APP_LINKS, norm, match,
  };
})();
