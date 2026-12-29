/* الفكر الصاعد — admin dashboard (screens). Excel, payroll and printed reports live in admin-reports.js. */
(function () {
  const F = window.Fikr;
  const $ = (s, el) => (el || document).querySelector(s);
  const TOKEN_KEY = 'fikr.admin.token';
  const USER_KEY = 'fikr.admin.user';
  const TIMEZONES = ['Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Bahrain', 'Asia/Muscat', 'Asia/Baghdad', 'Asia/Amman', 'Africa/Cairo', 'Europe/Istanbul'];
  const WEAK_GPS_M = 100; // a print less accurate than this is flagged for review

  const state = {
    token: F.store.get(TOKEN_KEY), tab: 'today', tz: 'Asia/Riyadh', company: '',
    date: null, overview: null, filter: 'all', deptFilter: '', siteFilter: '', q: '',
    list: null, prints: null, recFrom: null, recTo: null, recEmp: '', recAudit: 'all', recQ: '',
    empQ: '', empDept: '', empStatus: 'all', bulk: false, selected: new Set(), showPins: false, shownPin: null,
    docs: null, docEmp: '', docQ: '', timer: null,
    trk: null, trkFilter: 'working', trkQ: '', trkDept: '', trkSkew: 0, map: null, mapLive: null,
  };

  document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = F.ICONS[el.dataset.icon]; });

  /* ───────── small helpers ───────── */
  const toDigits = (v) => String(v == null ? '' : v)
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '');
  // Mobile number in international form for wa.me links (05xxxxxxxx → 9665xxxxxxxx).
  function waPhone(phone) {
    let d = toDigits(phone);
    if (d.startsWith('00')) d = d.slice(2);
    if (/^05\d{8}$/.test(d)) return '966' + d.slice(1);
    if (/^5\d{8}$/.test(d)) return '966' + d;
    return d.length >= 10 ? d : '';
  }
  const waLink = (phone, text) => (waPhone(phone) ? `https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}` : '');
  const deptOf = (x) => (x.department || '').trim();
  // <select> options for a department filter, built from the people shown.
  function deptOptions(people, current) {
    const depts = Array.from(new Set(people.map(deptOf).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ar'));
    return '<option value="">كل الأقسام</option>' +
      depts.map((d) => `<option value="${F.esc(d)}" ${current === d ? 'selected' : ''}>${F.esc(d)}</option>`).join('') +
      (people.some((p) => !deptOf(p)) && depts.length ? `<option value="__none__" ${current === '__none__' ? 'selected' : ''}>بدون قسم</option>` : '');
  }
  const deptMatch = (x, f) => !f || (f === '__none__' ? !deptOf(x) : deptOf(x) === f);

  // Password box with a show/hide button.
  const pwdField = (id, attrs) => `<span class="pwd-wrap"><input class="input ltr" id="${id}" type="password" ${attrs || ''}>
    <button type="button" class="pwd-eye" data-eye aria-label="إظهار كلمة المرور">${F.ICONS.eye}</button></span>`;
  document.querySelectorAll('.pwd-eye').forEach((b) => { b.innerHTML = F.ICONS.eye; });
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('.pwd-eye');
    if (!b) return;
    const inp = b.parentElement.querySelector('input');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.innerHTML = show ? F.ICONS.eyeOff : F.ICONS.eye;
  });

  /* ───────── auth ───────── */
  function showLogin() {
    $('#app').classList.add('hidden');
    $('#tabbar').classList.add('hidden');
    document.querySelectorAll('.fab, .bulk-bar').forEach((f) => f.remove());
    $('#login').classList.remove('hidden');
    const saved = F.store.get(USER_KEY);
    if (saved && !$('#username').value) $('#username').value = saved;
    setTimeout(() => ($('#username').value ? $('#password') : $('#username')).focus(), 400);
  }
  function showApp() {
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#tabbar').classList.remove('hidden');
    go(state.tab);
  }
  async function signIn(username, password) {
    const r = await F.rpc('alfikr_admin_login', { p_username: username, p_password: password });
    state.token = r.token;
    F.store.set(TOKEN_KEY, r.token);
    F.store.set(USER_KEY, username);
    $('#password').value = '';
    showApp();
  }
  $('#loginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#loginBtn');
    F.busy(btn, true);
    try {
      await signIn($('#username').value.trim(), $('#password').value);
    } catch (e) {
      const c = $('.auth-card'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
      F.toast(e.code === 'invalid_login' ? 'اسم المستخدم أو كلمة المرور غير صحيحة' : F.errorText(e), 'bad');
    } finally { F.busy(btn, false); }
  });
  $('#forgotBtn').addEventListener('click', recoverySheet);

  // Forgot password: a 6-digit code is emailed to the company email; the backup code still works.
  function recoverySheet() {
    let cooldown = null;
    F.sheet(`<h3>استرجاع كلمة المرور</h3>
      <div id="rcStep1">
        <p class="muted small" style="margin-top:-8px">سنرسل رمز تحقق من 6 أرقام إلى إيميل الشركة المسجّل في الإعدادات.</p>
        <label class="field"><span>اسم المستخدم</span><input class="input ltr" id="rcUser" autocapitalize="none" spellcheck="false" value="${F.esc($('#username').value.trim())}"></label>
        <button class="btn block" id="rcSend">${F.ICONS.mail} إرسال الرمز إلى إيميل الشركة</button>
      </div>
      <div id="rcStep2" hidden>
        <div class="notice info" id="rcSent"></div>
        <label class="field" style="margin-top:12px"><span>رمز التحقق من الإيميل</span><input class="input pin-input" id="rcCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••"></label>
        <label class="field"><span>كلمة المرور الجديدة (6 أحرف على الأقل)</span>${pwdField('rcNew', 'autocomplete="new-password"')}</label>
        <label class="field"><span>تأكيد كلمة المرور الجديدة</span>${pwdField('rcNew2', 'autocomplete="new-password"')}</label>
        <button class="btn block" id="rcSave">تغيير كلمة المرور والدخول</button>
        <p class="center" style="margin:10px 0 0"><button type="button" class="link-btn" id="rcResend">إعادة إرسال الرمز</button></p>
      </div>
      <div id="rcBackup" hidden>
        <p class="muted small" style="margin-top:-8px">أدخل الرمز الاحتياطي الذي حفظته من الإعدادات.</p>
        <label class="field"><span>الرمز الاحتياطي</span><input class="input ltr code-input" id="rcBCode" placeholder="XXXX-XXXX-XXXX" maxlength="20" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>
        <label class="field"><span>كلمة المرور الجديدة (6 أحرف على الأقل)</span>${pwdField('rcBNew', 'autocomplete="new-password"')}</label>
        <label class="field"><span>تأكيد كلمة المرور الجديدة</span>${pwdField('rcBNew2', 'autocomplete="new-password"')}</label>
        <button class="btn block" id="rcBSave">تغيير كلمة المرور والدخول</button>
      </div>
      <p class="center" style="margin:12px 0 0"><button type="button" class="link-btn" id="rcToggle">لديك رمز احتياطي؟</button></p>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`,
    (el, close) => {
      const user = () => $('#rcUser', el).value.trim();
      const shake = () => { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };
      const step = (n) => { $('#rcStep1', el).hidden = n !== 1; $('#rcStep2', el).hidden = n !== 2; $('#rcBackup', el).hidden = n !== 3; };
      const resend = $('#rcResend', el);
      const startCooldown = () => {
        let left = 60;
        resend.disabled = true;
        clearInterval(cooldown);
        cooldown = setInterval(() => {
          left -= 1;
          resend.textContent = left > 0 ? `${F.T('إعادة إرسال الرمز')} (${left})` : F.T('إعادة إرسال الرمز');
          if (left <= 0) { clearInterval(cooldown); resend.disabled = false; }
        }, 1000);
      };
      async function send(btn) {
        if (!user()) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        F.busy(btn, true);
        try {
          const r = await F.rpc('alfikr_admin_forgot_send', { p_username: user() });
          $('#rcSent', el).innerHTML = `${F.ICONS.mail}<div><span>أرسلنا رمزاً من 6 أرقام إلى</span> <b class="num">${F.esc(r.email)}</b>. <span>صالح لمدة 10 دقائق.</span>
            ${r.delivery === 'stored_locally' ? '<div class="tiny" style="margin-top:6px"><b>تنبيه:</b> <span>إرسال الإيميلات غير مفعّل في ForgeBase بعد، فالرسالة محفوظة في صندوق البريد المحلي (لوحة ForgeBase ← Email ← Messages).</span></div>' : ''}</div>`;
          step(2);
          startCooldown();
          setTimeout(() => $('#rcCode', el).focus(), 100);
        } catch (e) { shake(); F.toast(F.errorText(e), 'bad'); } finally { F.busy(btn, false); }
      }
      $('#rcSend', el).onclick = (ev) => send(ev.currentTarget);
      resend.onclick = (ev) => send(ev.currentTarget);
      $('#rcToggle', el).onclick = () => {
        const toBackup = $('#rcBackup', el).hidden;
        step(toBackup ? 3 : 1);
        $('#rcToggle', el).textContent = F.T(toBackup ? 'استخدام إيميل الشركة' : 'لديك رمز احتياطي؟');
      };
      const finish = async (btn, fn, args, pass) => {
        F.busy(btn, true);
        try {
          const r = await F.rpc(fn, args);
          clearInterval(cooldown);
          close();
          $('#username').value = user();
          await signIn(user(), pass);
          if (r.recovery_code) showRecoveryCode(r.recovery_code, 'تم تغيير كلمة المرور. الرمز الذي استخدمته انتهى، وهذا رمز احتياطي جديد:');
          else F.toast('تم تغيير كلمة المرور', 'ok');
        } catch (e) { F.busy(btn, false); shake(); F.toast(F.errorText(e), 'bad'); }
      };
      const checkPass = (a, b) => {
        if (a.length < 6) { F.toast(F.errorText({ code: 'weak_password' }), 'bad'); return false; }
        if (a !== b) { F.toast('كلمتا المرور غير متطابقتين', 'bad'); return false; }
        return true;
      };
      $('#rcSave', el).onclick = (ev) => {
        const code = A.toDigits($('#rcCode', el).value), pass = $('#rcNew', el).value;
        if (code.length !== 6) return F.toast(F.errorText({ code: 'invalid_recovery' }), 'bad');
        if (!checkPass(pass, $('#rcNew2', el).value)) return;
        finish(ev.currentTarget, 'alfikr_admin_forgot_reset', { p_username: user(), p_code: code, p_new_password: pass }, pass);
      };
      $('#rcBSave', el).onclick = (ev) => {
        const code = $('#rcBCode', el).value.trim(), pass = $('#rcBNew', el).value;
        if (!user() || !code) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        if (!checkPass(pass, $('#rcBNew2', el).value)) return;
        finish(ev.currentTarget, 'alfikr_admin_recover', { p_username: user(), p_code: code, p_new_password: pass }, pass);
      };
    }, () => clearInterval(cooldown));
  }
  function showRecoveryCode(code, intro) {
    F.sheet(`<div class="confirm-box"><div class="ico" style="background:var(--ok-bg);color:var(--ok)">${F.ICONS.key}</div><h3>الرمز الاحتياطي</h3>
      <p class="muted small">${intro}</p></div>
      <div class="code-box num" id="rcShown">${F.esc(code)}</div>
      <p class="tiny" style="color:var(--warn);font-weight:600;margin:10px 0 0;text-align:center">احفظه الآن في مكان آمن. لن يُعرض مرة أخرى، ويعمل لمرة واحدة فقط.</p>
      <div class="grid-2" style="margin-top:14px"><button class="btn ghost" id="rcCopy">نسخ</button><button class="btn" data-close>حفظته</button></div>`,
    (el) => {
      $('#rcCopy', el).onclick = async () => {
        try { await navigator.clipboard.writeText(code); F.toast('تم نسخ الرمز', 'ok'); } catch (e) { F.toast(code); }
      };
    });
  }

  function logout(expired) {
    if (state.token && !expired) F.rpc('alfikr_admin_logout', { p_token: state.token }).catch(() => {});
    F.store.del(TOKEN_KEY);
    state.token = null;
    clearInterval(state.timer);
    showLogin();
    if (expired) F.toast(F.errorText({ code: 'unauthorized' }));
  }
  async function call(fn, args) {
    try {
      return await F.rpc(fn, Object.assign({ p_token: state.token }, args || {}));
    } catch (e) {
      if (e.code === 'unauthorized') logout(true);
      throw e;
    }
  }

  /* ───────── navigation ───────── */
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { F.vibrate(8); go(t.dataset.tab); }));
  function go(tab) {
    state.tab = tab;
    clearInterval(state.timer);
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    document.querySelectorAll('.fab, .bulk-bar').forEach((f) => f.remove());
    window.scrollTo({ top: 0 });
    ({ today: loadToday, map: loadMap, employees: loadEmployees, records: loadRecords, docs: loadDocs, settings: loadSettings })[tab]();
  }
  const view = (html) => { $('#view').innerHTML = html; };
  const hero = (title, sub, extra) => `
    <header class="hero compact"><div class="hero-top"><div><p class="sub">${sub}</p><h1>${title}</h1></div>
      <div class="row" style="gap:8px">${F.langSwitch('glass')}<button class="icon-btn" id="refreshBtn" aria-label="تحديث">${F.ICONS.refresh}</button></div></div>${extra || ''}</header>`;
  function bindRefresh(fn) {
    const b = $('#refreshBtn');
    if (b) b.onclick = () => { b.firstElementChild.style.animation = 'spin .8s linear infinite'; fn(true); };
  }
  function skeleton() {
    return `<div class="page"><div class="card lift"><div class="skel" style="height:112px"></div></div>
      <div class="card"><div class="skel" style="height:18px;width:40%"></div><div class="skel" style="height:120px;margin-top:12px"></div></div></div>`;
  }
  function fail(e) { F.toast(F.errorText(e), 'bad'); }
  // Keeps the caret in a search box while the list re-renders on every keystroke.
  function liveSearch(id, set, render) {
    const el = $('#' + id);
    el.oninput = () => { set(el.value); const p = el.selectionStart; render(); const n = $('#' + id); n.focus(); n.setSelectionRange(p, p); };
  }

  async function ensureList(force) {
    if (!state.list || force) {
      state.list = await call('alfikr_admin_list');
      state.tz = state.list.settings.timezone;
      state.company = state.list.settings.company_name;
    }
    return state.list;
  }

  /* ───────── TODAY ───────── */
  async function loadToday(force) {
    if (!state.overview || force !== true) view(hero('لوحة اليوم', F.esc(state.company || 'الفكر الصاعد')) + skeleton());
    try {
      const o = await call('alfikr_admin_overview', { p_date: state.date });
      state.overview = o; state.tz = o.timezone; state.company = o.company;
      try {
        await ensureList();
        if (state.list.settings.sms_configured && (!state.date || state.date === o.today)) {
          const rt = await call('alfikr_admin_reminded_today');
          state.reminded = new Set(rt.items.map((x) => x.employee_id));
        }
      } catch (e) { /* reminders are optional */ }
      if (!state.date) state.date = o.today;
      if (state.tab !== 'today') return; // the admin moved to another tab while this loaded
      renderToday();
      checkCars();
      clearInterval(state.timer);
      state.timer = setInterval(async () => {
        if (state.tab !== 'today' || document.hidden || document.querySelector('.sheet')) return;
        try { const o = await call('alfikr_admin_overview', { p_date: state.date }); state.overview = o; if (state.tab === 'today') renderToday(true); checkCars(); } catch (e) {}
      }, 30000);
    } catch (e) { fail(e); }
  }

  function bucket(r) {
    if (!r.check_in) return isOffDay(state.date) ? 'off' : 'absent'; // Friday (Settings) is a day off, not an absence
    if (!r.last_in) return 'out';
    return r.status;
  }
  // WhatsApp reminder for an employee who has not checked in.
  function reminderLink(r) {
    const date = F.fmtDate(state.date, { year: 'numeric' });
    const text = F.lang === 'en'
      ? `Hello ${r.name},\nA reminder to check in today (${date}). Your shift starts at ${F.fmtHM(r.shift_start, true)}.\nPlease check in, or let us know if you have an excuse.\n— ${state.company}`
      : `السلام عليكم ${r.name}،\nنذكّرك بتسجيل بصمة الحضور اليوم (${date})، فدوامك يبدأ الساعة ${F.fmtHM(r.shift_start, true)}.\nنرجو التسجيل أو إفادتنا إن كان لديك عذر.\n— ${state.company}`;
    return waLink(r.phone, text);
  }

  function renderToday(quiet) {
    const o = state.overview, rows = o.rows, tz = o.timezone;
    const total = rows.length;
    const present = rows.filter((r) => r.check_in).length;
    const late = rows.filter((r) => r.status === 'late').length;
    const out = rows.filter((r) => r.check_in && !r.last_in).length;
    const off = rows.filter((r) => bucket(r) === 'off').length;
    const absent = total - present - off;
    const pct = total ? Math.round((present / total) * 100) : 0;
    const C = 2 * Math.PI * 48;
    const isToday = state.date === o.today;
    const counts = { all: total, present, in: rows.filter((r) => r.last_in).length, late, absent, out, off, housing: rows.filter(rowHousing).length, car: rows.filter((r) => r.car).length };
    const sites = Array.from(new Set(rows.map((r) => (r.in_site || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ar'));
    if (state.siteFilter && !sites.includes(state.siteFilter)) state.siteFilter = '';

    const q = state.q.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      const b = bucket(r);
      if (state.filter === 'present' && !r.check_in) return false;
      if (state.filter === 'in' && !r.last_in) return false;
      if (state.filter === 'late' && r.status !== 'late') return false;
      if (state.filter === 'absent' && b !== 'absent') return false;
      if (state.filter === 'off' && b !== 'off') return false;
      if (state.filter === 'housing' && !rowHousing(r)) return false;
      if (state.filter === 'car' && !r.car) return false;
      if (state.filter === 'out' && b !== 'out') return false;
      if (!deptMatch(r, state.deptFilter)) return false;
      if (state.siteFilter && (r.in_site || '').trim() !== state.siteFilter) return false;
      return F.match(q, [r.name, r.code, r.national_id, r.phone, r.department, r.in_site]);
    });

    const maxWeek = Math.max(total, ...o.week.map((w) => w.on_time + w.late), 1);
    const bars = o.week.map((w, i) => {
      const on = (w.on_time / maxWeek) * 100, lt = (w.late / maxWeek) * 100;
      const day = new Date(w.d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'short', timeZone: 'UTC' });
      return `<div class="col ${w.d === state.date ? 'sel' : ''}" data-d="${w.d}" style="cursor:pointer" title="${w.on_time + w.late}">
        <div class="stack"><div class="seg on" style="height:${on}%;animation-delay:${i * 60}ms"></div><div class="seg late" style="height:${lt}%;animation-delay:${i * 60 + 80}ms"></div></div>
        <span class="lbl">${day}</span></div>`;
    }).join('');

    const chips = [['all', 'الكل'], ['present', 'حاضر'], ['in', 'في العمل'], ['late', 'متأخر'], ['absent', 'غائب'], ['out', 'انصرف']]
      .concat(off ? [['off', 'إجازة أسبوعية']] : [])
      .concat(counts.housing ? [['housing', '🏠 من السكن']] : [])
      .concat(counts.car ? [['car', '🚗 من السيارة']] : [])
      .map(([k, l]) => `<button class="chip ${state.filter === k ? 'active' : ''}" data-f="${k}">${l}<b>${counts[k]}</b></button>`).join('');

    const items = filtered.map((r, i) => {
      const b = bucket(r);
      const pill = b === 'out' ? `${F.statusPill(r.status)}` : F.statusPill(b === 'absent' || b === 'off' ? b : r.status);
      const wa = b === 'absent' && isToday ? reminderLink(r) : '';
      const smsOn = b === 'absent' && isToday && smsReady() && r.phone;
      const done = smsOn && state.reminded && state.reminded.has(r.id);
      const house = rowHousing(r);
      return `<div class="item tap ${house || r.car ? 'housing' : ''}" data-id="${r.id}" style="animation-delay:${Math.min(i, 14) * 30}ms">
        ${avatar(r)}
        <div class="meta"><div class="t">${F.esc(r.name)}</div>
          <div class="s">${r.in_site ? '📝 ' + F.esc(r.in_site) : F.esc(r.department || r.national_id || r.phone || '')}</div>
          ${house || r.car ? `<div class="flags">${housingFlag(house)}${carFlag(r.car)}</div>` : ''}</div>
        <div class="times">${r.check_in ? `حضور <b class="num">${F.fmtTime(r.check_in, tz)}</b><br>انصراف <b class="num">${r.last_in ? '—' : F.fmtTime(r.check_out, tz)}</b>` : `<span class="num">${F.fmtHM(r.shift_start)}</span>`}</div>
        ${smsOn ? `<button type="button" class="wa-btn sms-btn ${done ? 'done' : ''}" data-sms="${r.id}" data-stop aria-label="تذكير SMS" title="${done ? 'تم إرسال التذكير اليوم' : 'تذكير SMS'}">${done ? '✓' : 'SMS'}</button>` : ''}
        ${wa ? `<a class="wa-btn" href="${F.esc(wa)}" target="_blank" rel="noopener" data-stop aria-label="تذكير واتساب" title="تذكير واتساب">${F.ICONS.whatsapp}</a>` : ''}
        ${pill}
      </div>`;
    }).join('');

    const dateLabel = F.fmtDate(state.date, { year: 'numeric' });
    view(hero('لوحة اليوم', F.esc(o.company), `
      <div class="date-nav">
        <button class="icon-btn" id="prevDay" aria-label="اليوم السابق"><svg class="flip-ltr" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button>
        <input class="input" type="date" id="dateInp" value="${state.date}" max="${o.today}" aria-label="${dateLabel}">
        <button class="icon-btn" id="nextDay" aria-label="اليوم التالي" ${isToday ? 'disabled style="opacity:.4"' : ''}><svg class="flip-ltr" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m15 6-6 6 6 6"/></svg></button>
      </div>`) + `
    <div class="page">
      <div class="card lift">
        <div class="ring-row">
          <div class="ring"><svg viewBox="0 0 112 112"><circle class="track" cx="56" cy="56" r="48"/>
            <circle class="bar" cx="56" cy="56" r="48" stroke-dasharray="${C}" stroke-dashoffset="${quiet ? C - (C * pct) / 100 : C}" id="ringBar"/></svg>
            <div class="pct"><div><b class="num" id="pctNum">${quiet ? pct : 0}%</b><span>نسبة الحضور</span></div></div></div>
          <div class="tiles">
            <button type="button" class="tile tap ${state.filter === 'present' ? 'active' : ''}" data-tile="present" style="--c:var(--ok)"><div class="k">حاضر</div><div class="v" data-count="${present}">${quiet ? present : 0}</div></button>
            <button type="button" class="tile tap ${state.filter === 'late' ? 'active' : ''}" data-tile="late" style="--c:var(--warn);animation-delay:60ms"><div class="k">متأخر</div><div class="v" data-count="${late}">${quiet ? late : 0}</div></button>
            <button type="button" class="tile tap ${state.filter === 'absent' ? 'active' : ''}" data-tile="absent" style="--c:var(--bad);animation-delay:120ms"><div class="k">غائب</div><div class="v" data-count="${absent}">${quiet ? absent : 0}</div></button>
            <button type="button" class="tile tap ${state.filter === 'out' ? 'active' : ''}" data-tile="out" style="--c:var(--info);animation-delay:180ms"><div class="k">انصرف</div><div class="v" data-count="${out}">${quiet ? out : 0}</div></button>
          </div>
        </div>
        <p class="tiny muted center" style="margin:12px 0 0">${dateLabel} · ${total.toLocaleString(F.LOCALE)} موظف نشط${isToday ? ' · يتحدث تلقائياً' : ''}</p>
      </div>

      <div class="card">
        <div class="row between"><h3 style="margin:0">آخر 7 أيام</h3><span class="tiny muted">اضغط على يوم لعرضه</span></div>
        <div class="bars" id="bars">${bars}</div>
        <div class="legend"><span><i style="background:var(--brand)"></i>في الوقت</span><span><i style="background:var(--gold)"></i>متأخر</span></div>
      </div>

      <div class="section-title" id="todayList"><span>الموظفون <span class="tiny muted num">${filtered.length}</span></span>
        <div class="row" style="gap:6px">${isToday && smsReady() ? `<button class="chip" id="smsAll">${F.ICONS.mail} تذكير SMS للغائبين</button>` : ''}<button class="chip" id="printToday">${F.ICONS.printer} طباعة الكشف</button></div></div>
      <div class="search"><input class="input" id="q" placeholder="ابحث بالاسم أو الهوية أو الجوال أو الموقع" value="${F.esc(state.q)}">${F.ICONS.search}</div>
      <div class="filters">
        <select class="input" id="fDept" aria-label="القسم">${deptOptions(rows, state.deptFilter)}</select>
        <select class="input" id="fSite" aria-label="الموقع"><option value="">كل المواقع</option>${sites.map((x) => `<option value="${F.esc(x)}" ${state.siteFilter === x ? 'selected' : ''}>${F.esc(x)}</option>`).join('')}</select>
      </div>
      <div class="chips" style="margin-top:10px">${chips}</div>
      <div style="margin-top:6px">${total === 0 ? emptyEmployees() : filtered.length ? `<div class="list">${items}</div>` : '<div class="card empty"><div class="ico">🔎</div>لا توجد نتائج</div>'}</div>
    </div>`);

    // animate
    $('.tiles').querySelectorAll('[data-count]').forEach((el) => {
      if (quiet) el.textContent = Number(el.dataset.count).toLocaleString(F.LOCALE);
      else F.countUp(el, Number(el.dataset.count), 900);
    });
    if (!quiet) requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = $('#ringBar'); if (bar) bar.style.strokeDashoffset = C - (C * pct) / 100;
      const n = $('#pctNum'); if (n) animatePct(n, pct);
    }));

    bindRefresh(() => loadToday(true));
    $('#prevDay').onclick = () => { state.date = F.addDays(state.date, -1); loadToday(true); };
    $('#nextDay').onclick = () => { if (!isToday) { state.date = F.addDays(state.date, 1); loadToday(true); } };
    $('#dateInp').onchange = (e) => { if (e.target.value) { state.date = e.target.value; loadToday(true); } };
    $('#bars').querySelectorAll('.col').forEach((c) => c.onclick = () => { state.date = c.dataset.d; loadToday(true); });
    document.querySelectorAll('.chip[data-f]').forEach((c) => c.onclick = () => { state.filter = c.dataset.f; renderToday(true); });
    // The four summary boxes are shortcuts: tap → show those employees (tap again → everyone).
    document.querySelectorAll('[data-tile]').forEach((t) => t.onclick = () => {
      F.vibrate(8);
      state.filter = state.filter === t.dataset.tile ? 'all' : t.dataset.tile;
      renderToday(true);
      const l = $('#todayList');
      if (l && state.filter !== 'all') l.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    const ring = document.querySelector('.ring');
    if (ring) { ring.classList.add('tap'); ring.onclick = () => { state.filter = 'all'; renderToday(true); const l = $('#todayList'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; }
    $('#fDept').onchange = (e) => { state.deptFilter = e.target.value; renderToday(true); };
    $('#fSite').onchange = (e) => { state.siteFilter = e.target.value; renderToday(true); };
    $('#printToday').onclick = () => A.reports.printDaily(filtered);
    liveSearch('q', (v) => { state.q = v; }, () => renderToday(true));
    document.querySelectorAll('[data-stop]').forEach((a) => a.onclick = (ev) => ev.stopPropagation());
    document.querySelectorAll('[data-sms]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const r = rows.find((x) => String(x.id) === b.dataset.sms);
      if (r) smsReminderSheet([r]);
    });
    const smsAll = $('#smsAll');
    if (smsAll) smsAll.onclick = () => {
      // absent today, shift already started, has a mobile, not reminded yet
      const nowMin = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(new Date())) * 60 +
        Number(new Intl.DateTimeFormat('en-GB', { minute: 'numeric', timeZone: tz }).format(new Date()));
      const due = rows.filter((r) => bucket(r) === 'absent' && r.phone && hmMin(r.shift_start) <= nowMin && !(state.reminded && state.reminded.has(r.id)));
      if (!due.length) return F.toast('لا يوجد غائبون بدأ دوامهم ولم يُذكَّروا اليوم', 'bad');
      smsReminderSheet(due);
    };
    document.querySelectorAll('.item[data-id]').forEach((it) => it.onclick = () => dayDetail(rows.find((r) => r.id === it.dataset.id)));
    const addBtn = $('#goAddEmp'); if (addBtn) addBtn.onclick = () => { go('employees'); setTimeout(() => employeeForm(), 300); };
  }

  function animatePct(el, to) {
    const start = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - start) / 1100), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * e) + '%';
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function emptyEmployees() {
    return `<div class="card empty"><div class="ico">👥</div><div class="bold" style="color:var(--ink)">لا يوجد موظفون بعد</div>
      <p class="small">أضف موظفيك ليبدأوا بتسجيل الحضور من جوالاتهم</p><button class="btn" id="goAddEmp">${F.ICONS.plus} إضافة موظف</button></div>`;
  }

  // Photo cache keeps signed URLs stable between auto-refreshes (they are valid for 1 hour).
  const photoCache = {};
  function photo(r, kind) {
    const url = r[kind + '_photo_url'];
    if (!url || !r.attendance_id) return null;
    const k = r.attendance_id + kind, c = photoCache[k];
    if (c && Date.now() - c.t < 40 * 60e3) return c.url;
    photoCache[k] = { url, t: Date.now() };
    return url;
  }
  function avatar(r) {
    const u = photo(r, 'in');
    return u ? `<div class="avatar photo"><img src="${F.esc(u)}" alt="" loading="lazy"></div>` : `<div class="avatar">${F.esc(F.initials(r.name))}</div>`;
  }
  const workedMs = (r) => Number(r.worked_minutes || 0) * 60000 + (r.last_in ? Math.max(0, Date.now() - new Date(r.last_in)) : 0);
  const mapLink = (lat, lng, label) => (lat != null ? `<a class="tiny map-link" target="_blank" rel="noopener" href="https://maps.google.com/?q=${lat},${lng}">${label || 'الخريطة ↗'}</a>` : '');
  const typePill = (t) => `<span class="pill ${t === 'in' ? 'ok' : 'out'}">${t === 'in' ? 'حضور' : 'انصراف'}</span>`;

  // One print as a card: live selfie, type, time, site, GPS accuracy and a map link.
  function printCard(p, withDate) {
    const tz = state.tz;
    return `<div class="proof ${p.housing || p.car ? 'housing' : ''}">
      ${p.photo_url ? `<a class="proof-img" href="${F.esc(p.photo_url)}" target="_blank" rel="noopener"><img src="${F.esc(p.photo_url)}" alt="${p.type === 'in' ? 'صورة الحضور' : 'صورة الانصراف'}" loading="lazy"></a>` : '<div class="proof-img"><span>لا توجد صورة</span></div>'}
      <div class="proof-meta">${typePill(p.type)} <span class="num bold">${F.fmtTime(p.at, tz)}</span>
        ${withDate ? `<div class="tiny muted">${F.fmtDate(p.work_date, { year: 'numeric' })}</div>` : ''}
        ${p.housing ? `<div class="house-note">${F.esc(housingText(p.housing))} <span>(${p.housing.metres} م)</span></div>` : ''}
        ${p.car ? `<div class="house-note car-note">${CAR_TEXT}</div>` : ''}
        ${p.photo_url ? `<button type="button" class="link-btn" data-car="${p.id}" data-to="${p.car ? 0 : 1}">${p.car ? 'ليست سيارة؟ إلغاء' : 'تحديد: داخل سيارة'}</button>` : ''}
        ${p.site ? `<div class="tiny muted">📝 <span>ملاحظة الموظف</span>: ${F.esc(p.site)}</div>` : ''}
        <div>${mapLink(p.lat, p.lng)}${p.accuracy != null ? ` <span class="tiny muted">±${p.accuracy} م</span>` : ''}</div>
      </div></div>`;
  }

  // The admin can correct the automatic in-car answer on any photo.
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-car]');
    if (!b) return;
    b.disabled = true;
    try {
      const car = b.dataset.to === '1';
      await call('alfikr_admin_car_save', { p_id: b.dataset.car, p_car: car });
      (state.prints ? state.prints.items : []).forEach((p) => { if (p.id === b.dataset.car) p.car = car; });
      const box = b.closest('.proof'), note = box.querySelector('.car-note');
      if (note) note.remove();
      b.dataset.to = car ? '0' : '1';
      b.textContent = F.T(car ? 'ليست سيارة؟ إلغاء' : 'تحديد: داخل سيارة');
      if (car) b.insertAdjacentHTML('beforebegin', `<div class="house-note car-note">${F.T(CAR_TEXT)}</div>`);
      box.classList.toggle('housing', !!box.querySelector('.house-note'));
      F.toast('تم الحفظ', 'ok');
      if (state.tab === 'records') { const y = window.scrollY; renderPrints(); window.scrollTo({ top: y }); }
      else if (state.tab === 'today') { state.overview = await call('alfikr_admin_overview', { p_date: state.date }); renderToday(true); }
    } catch (e) { fail(e); }
    b.disabled = false;
  });

  // Day detail: every print of this employee on the chosen day.
  function dayDetail(r) {
    const wa = !r.check_in ? reminderLink(r) : '';
    F.sheet(`<div class="row" style="margin-bottom:14px">${avatar(r)}
      <div style="flex:1"><h3 style="margin:0">${F.esc(r.name)}</h3><div class="muted small">${F.esc(r.job_title || '')} <span class="code-tag num">${F.esc(r.national_id || r.phone || r.code)}</span></div></div>${F.statusPill(r.check_in ? r.status : bucket(r))}</div>
      ${rowHousing(r) ? `<div class="house-banner">${F.esc(housingText(rowHousing(r)))}</div>` : ''}
      ${r.car ? `<div class="house-banner">${CAR_TEXT}</div>` : ''}
      <div id="dayPrints">${r.check_in ? '<div class="proofs"><div class="skel" style="aspect-ratio:1"></div><div class="skel" style="aspect-ratio:1"></div></div>' : '<div class="card empty" style="box-shadow:none"><div class="ico">🕒</div>لم يسجّل حضوره في هذا اليوم</div>'}</div>
      <div class="card" style="box-shadow:none;margin-top:14px">
        <div class="kv"><span class="k">الدوام</span><span class="v num">${F.fmtHM(r.shift_start)} – ${F.fmtHM(r.shift_end)}</span></div>
        <div class="kv"><span class="k">مدة العمل</span><span class="v">${r.check_in ? F.fmtDuration(workedMs(r)) : '—'}</span></div>
        ${r.phone ? `<div class="kv"><span class="k">الجوال</span><span class="v num">${F.esc(r.phone)}</span></div>` : ''}
      </div>
      <button class="btn ghost block" id="dayHist" style="margin-top:14px">📅 سجل الدوام (كل الأشهر)</button>
      ${wa ? `<a class="btn wa block" style="margin-top:14px" target="_blank" rel="noopener" href="${F.esc(wa)}">${F.ICONS.whatsapp} إرسال تذكير واتساب</a>` : ''}
      ${r.attendance_id ? `<button class="btn soft-danger block" id="dayDel" style="margin-top:14px">${F.ICONS.trash} حذف بصمات هذا اليوم</button>` : ''}
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, async (el, close) => {
      $('#dayHist', el).onclick = () => { close(); setTimeout(() => historySheet(r), 260); };
      const del = $('#dayDel', el);
      if (del) del.onclick = async () => {
        close();
        if (!(await F.confirmSheet('حذف بصمات هذا اليوم', 'سيتم حذف كل بصمات وصور هذا الموظف لهذا اليوم، ويمكنه التسجيل من جديد.', 'حذف'))) return;
        try { await call('alfikr_admin_delete_attendance', { p_id: r.attendance_id }); F.toast('تم حذف السجل', 'ok'); state.prints = null; loadToday(true); } catch (e) { fail(e); }
      };
      if (!r.check_in) return;
      try {
        const res = await call('alfikr_admin_punches', { p_from: state.date, p_to: state.date, p_employee: r.id, p_limit: 100 });
        const box = $('#dayPrints', el);
        if (box) box.innerHTML = `<div class="proofs">${res.items.slice().reverse().map((p) => printCard(p)).join('')}</div>`;
      } catch (e) { fail(e); }
    });
  }

  /* ───────── EMPLOYEES ───────── */
  async function loadEmployees(force) {
    if (!state.list) view(hero('الموظفون', 'إدارة فريق العمل') + skeleton());
    try { await ensureList(force === true || !state.list); if (state.tab === 'employees') renderEmployees(); } catch (e) { fail(e); }
  }
  function renderEmployees() {
    document.querySelectorAll('.bulk-bar').forEach((b) => b.remove());
    const emps = state.list.employees;
    const q = state.empQ.trim().toLowerCase();
    const list = emps.filter((e) => {
      if (state.empStatus === 'active' && !e.active) return false;
      if (state.empStatus === 'inactive' && e.active) return false;
      if (!deptMatch(e, state.empDept)) return false;
      return F.match(q, [e.name, e.code, e.national_id, e.phone, e.department, e.job_title]);
    });
    const active = emps.filter((e) => e.active).length;
    const noId = emps.filter((e) => !e.national_id).length;
    // keep only selections that still exist
    state.selected = new Set([...state.selected].filter((id) => emps.some((e) => e.id === id)));
    const pinText = (e) => (e.pin ? (state.showPins || state.shownPin === e.id ? e.pin : '••••') : '—');
    const items = list.map((e, i) => `<div class="item tap emp-row ${state.bulk && state.selected.has(e.id) ? 'picked' : ''}" data-id="${e.id}" style="animation-delay:${Math.min(i, 14) * 30}ms">
      ${state.bulk ? `<span class="pick ${state.selected.has(e.id) ? 'on' : ''}" aria-hidden="true">${F.ICONS.check}</span>` : ''}
      <div class="avatar" ${e.active ? '' : 'style="filter:grayscale(1);opacity:.6"'}>${F.esc(F.initials(e.name))}</div>
      <div class="meta"><div class="t">${F.esc(e.name)} ${e.active ? '' : '<span class="pill mute">موقوف</span>'}</div>
        <div class="s">${e.national_id ? `🪪 <span class="num">${F.esc(e.national_id)}</span>` : '<span class="need-id">أضف رقم الهوية</span>'}${e.phone ? ` · 📱 <span class="num">${F.esc(e.phone)}</span>` : ''}</div>
        <div class="s">🕒 <span class="num">${F.fmtHM(e.shift_start)} – ${F.fmtHM(e.shift_end)}</span>${[e.job_title, e.department].filter(Boolean).length ? ' · ' + F.esc([e.job_title, e.department].filter(Boolean).join(' · ')) : ''}</div></div>
      ${state.bulk ? '' : `<button class="pin-chip" data-pin="${e.id}" aria-label="الرمز السري"><span class="tiny muted">الرمز</span> <b class="num">${pinText(e)}</b> ${e.pin ? F.ICONS.eye : ''}</button>
      <button class="icon-btn sm" data-reset="${e.id}" aria-label="إعادة تعيين الرمز السري" title="إعادة تعيين الرمز السري">${F.ICONS.key}</button>`}
    </div>`).join('');
    view(hero('الموظفون', `${active.toLocaleString(F.LOCALE)} نشط من ${emps.length.toLocaleString(F.LOCALE)}`) + `
      <div class="page"><div class="card lift" style="padding:12px">
        <div class="search"><input class="input" id="eq" placeholder="ابحث بالاسم أو الهوية أو الجوال أو القسم" value="${F.esc(state.empQ)}">${F.ICONS.search}</div>
        <div class="filters">
          <select class="input" id="eDept" aria-label="القسم">${deptOptions(emps, state.empDept)}</select>
          <select class="input" id="eStatus" aria-label="الحالة">
            <option value="all" ${state.empStatus === 'all' ? 'selected' : ''}>كل الحالات</option>
            <option value="active" ${state.empStatus === 'active' ? 'selected' : ''}>نشط</option>
            <option value="inactive" ${state.empStatus === 'inactive' ? 'selected' : ''}>موقوف</option>
          </select>
        </div>
        <div class="chips tools">
          <button class="chip ${state.bulk ? 'active' : ''}" id="toggleBulk">${F.ICONS.clock} دوام جماعي</button>
          <button class="chip ${state.showPins ? 'active' : ''}" id="togglePins">${state.showPins ? 'إخفاء الرموز' : 'إظهار الرموز'}</button>
          <button class="chip" id="expEmps">${F.ICONS.download} تصدير Excel</button>
          <button class="chip" id="impEmps">${F.ICONS.upload} استيراد Excel</button>
        </div>
        ${state.bulk ? `<div class="row between bulk-head"><span class="small">اختر الموظفين ثم عدّل دوامهم دفعة واحدة</span>
          <span class="row" style="gap:6px"><button class="chip" id="selAll">تحديد الكل</button><button class="chip" id="selNone">إلغاء التحديد</button></span></div>` : ''}
      </div>
        ${noId ? `<div class="notice warn">${F.ICONS.id}<div><b>${noId.toLocaleString(F.LOCALE)}</b> موظف بدون رقم هوية. يسجّلون الدخول برقم الجوال إلى أن تضيف رقم الهوية.</div></div>` : ''}
        <div style="margin-top:14px">${emps.length === 0 ? emptyEmployees() : list.length ? `<div class="list">${items}</div>` : '<div class="card empty"><div class="ico">🔎</div>لا توجد نتائج</div>'}</div>
      </div>`);
    bindRefresh(() => loadEmployees(true));
    liveSearch('eq', (v) => { state.empQ = v; }, renderEmployees);
    $('#eDept').onchange = (ev) => { state.empDept = ev.target.value; renderEmployees(); };
    $('#eStatus').onchange = (ev) => { state.empStatus = ev.target.value; renderEmployees(); };
    $('#toggleBulk').onclick = () => { state.bulk = !state.bulk; state.selected.clear(); renderEmployees(); };
    $('#togglePins').onclick = () => { state.showPins = !state.showPins; state.shownPin = null; renderEmployees(); };
    $('#expEmps').onclick = () => A.reports.exportEmployees(list);
    $('#impEmps').onclick = () => A.reports.importEmployees();
    if (state.bulk) {
      $('#selAll').onclick = () => { list.forEach((e) => state.selected.add(e.id)); renderEmployees(); };
      $('#selNone').onclick = () => { state.selected.clear(); renderEmployees(); };
    }
    document.querySelectorAll('.item[data-id]').forEach((it) => it.onclick = () => {
      const e = emps.find((x) => x.id === it.dataset.id);
      if (!state.bulk) return hoursSheet(e);
      if (state.selected.has(e.id)) state.selected.delete(e.id); else state.selected.add(e.id);
      const y = window.scrollY; renderEmployees(); window.scrollTo({ top: y });
    });
    document.querySelectorAll('[data-pin]').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      const e = emps.find((x) => x.id === b.dataset.pin);
      if (!e.pin) return F.toast('الرمز غير محفوظ، أعد تعيينه لعرضه');
      state.shownPin = state.shownPin === e.id ? null : e.id;
      renderEmployees();
    });
    document.querySelectorAll('[data-reset]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); resetPin(emps.find((x) => x.id === b.dataset.reset)); });
    const ab = $('#goAddEmp'); if (ab) ab.onclick = () => employeeForm();
    if (state.bulk) {
      document.querySelectorAll('.fab').forEach((f) => f.remove());
      if (state.selected.size) {
        const bar = document.createElement('div');
        bar.className = 'bulk-bar';
        bar.innerHTML = `<span><b class="num">${state.selected.size.toLocaleString(F.LOCALE)}</b> موظف محدد</span><button class="btn sm" id="bulkGo">${F.ICONS.clock} تعديل الدوام</button>`;
        document.body.appendChild(bar);
        $('#bulkGo', bar).onclick = () => bulkHoursSheet(emps.filter((e) => state.selected.has(e.id)));
      }
    } else addFab(() => employeeForm());
  }

  // Working-hours pickers shared by the single and the bulk sheets.
  const SHIFT_PRESETS = [['07:00', '15:00'], ['08:00', '16:00'], ['08:00', '17:00'], ['09:00', '17:00'], ['09:00', '18:00']];
  function shiftLength(a, b) {
    const toMin = (x) => { const [h, m] = String(x || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
    const mins = ((toMin(b) - toMin(a)) + 1440) % 1440 || 1440;
    return F.fmtDuration(mins * 60000);
  }
  const hoursCard = (a, b) => `<div class="hours-card">
      <div class="row between"><b>أوقات الدوام</b><span class="pill info" id="hLen">${shiftLength(a, b)}</span></div>
      <div class="form-row" style="margin-top:12px">
        <label class="field"><span>بداية الدوام</span>${F.time12('id="hStart"', a)}</label>
        <label class="field"><span>نهاية الدوام</span>${F.time12('id="hEnd"', b)}</label>
      </div>
      <div class="tiny muted" style="margin:-4px 0 8px">اختيار سريع</div>
      <div class="chips" id="hPresets">${SHIFT_PRESETS.map(([x, y]) => `<button type="button" class="chip ${x === a && y === b ? 'active' : ''}" data-a="${x}" data-b="${y}"><span class="num">${F.fmtHM(x)} – ${F.fmtHM(y)}</span></button>`).join('')}</div>
      <p class="tiny muted" style="margin:8px 0 0">يُحسب التأخير من بداية الدوام بعد مهلة التأخير المحددة في الإعدادات.</p>
    </div>`;
  function bindHours(el) {
    const start = $('#hStart', el), end = $('#hEnd', el), len = $('#hLen', el);
    const sync = () => {
      len.textContent = shiftLength(start.value, end.value);
      el.querySelectorAll('#hPresets .chip').forEach((c) => c.classList.toggle('active', c.dataset.a === start.value && c.dataset.b === end.value));
    };
    F.bindTime12(el);
    start.oninput = end.oninput = sync;
    el.querySelectorAll('#hPresets .chip').forEach((c) => c.onclick = () => { start.value = c.dataset.a; end.value = c.dataset.b; F.syncTime12(start); F.syncTime12(end); sync(); F.vibrate(8); });
    return { start, end };
  }

  // Tapping an employee: change their working hours, or jump to other actions.
  function hoursSheet(e) {
    F.sheet(`<div class="row" style="margin-bottom:16px"><div class="avatar" style="background:color-mix(in srgb,var(--brand) 12%,transparent);color:var(--brand);border:0">${F.esc(F.initials(e.name))}</div>
      <div style="flex:1"><h3 style="margin:0">${F.esc(e.name)}</h3><div class="muted small num">${F.esc(e.national_id || e.phone || '')}</div></div></div>
      <button class="btn soft block" id="hHist" style="margin-bottom:14px">📅 سجل الدوام — السنة الحالية والسابقة وكل الأشهر</button>
      ${hoursCard(e.shift_start, e.shift_end)}
      <button class="btn block" id="hSave" style="margin-top:16px">حفظ أوقات الدوام</button>
      <div class="grid-2" style="margin-top:10px">
        <button class="btn ghost" id="hEdit">${F.ICONS.user} تعديل البيانات</button>
        <button class="btn ghost" id="hPin">${F.ICONS.key} إعادة تعيين الرمز</button>
      </div>
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, (el, close) => {
      const { start, end } = bindHours(el);
      $('#hHist', el).onclick = () => { close(); setTimeout(() => historySheet(e), 260); };
      $('#hEdit', el).onclick = () => { close(); setTimeout(() => employeeForm(e), 260); };
      $('#hPin', el).onclick = () => { close(); setTimeout(() => resetPin(e), 260); };
      $('#hSave', el).onclick = async (ev) => {
        if (!start.value || !end.value) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          await call('alfikr_admin_save_employee', { p: { id: e.id, shift_start: start.value, shift_end: end.value } });
          e.shift_start = start.value; e.shift_end = end.value;
          close();
          F.toast('تم حفظ أوقات الدوام', 'ok');
          state.overview = null;
          if (state.tab === 'employees') renderEmployees();
        } catch (err) { fail(err); F.busy(btn, false); }
      };
    });
  }
  // The same working hours for every selected employee.
  function bulkHoursSheet(picked) {
    const first = picked[0];
    F.sheet(`<h3>تعديل الدوام الجماعي</h3>
      <p class="muted small" style="margin-top:-8px">ستُطبَّق الأوقات الجديدة على <b class="num">${picked.length.toLocaleString(F.LOCALE)}</b> موظف محدد.</p>
      ${hoursCard(first.shift_start, first.shift_end)}
      <button class="btn block" id="hSave" style="margin-top:16px">تطبيق على المحددين</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      const { start, end } = bindHours(el);
      $('#hSave', el).onclick = async (ev) => {
        if (!start.value || !end.value) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          await call('alfikr_admin_bulk_hours', { p_ids: picked.map((e) => e.id), p_shift_start: start.value, p_shift_end: end.value });
          picked.forEach((e) => { e.shift_start = start.value; e.shift_end = end.value; });
          close();
          F.toast('تم تحديث دوام الموظفين المحددين', 'ok');
          state.overview = null; state.bulk = false; state.selected.clear();
          if (state.tab === 'employees') renderEmployees();
        } catch (err) { fail(err); F.busy(btn, false); }
      };
    });
  }

  // Share sign-in details: straight to the employee's WhatsApp when a mobile is on file.
  function shareLogin(e, pin) {
    const link = location.href.replace(/admin\.html.*$/, '');
    const login = e.national_id || e.phone || '';
    const text = F.lang === 'en'
      ? `Hello ${e.name}\nAttendance link: ${link}\nID / Iqama number: ${login}\nPIN: ${pin}`
      : `مرحباً ${e.name}\nرابط تسجيل الحضور: ${link}\nرقم الهوية / الإقامة: ${login}\nالرمز السري: ${pin}`;
    const direct = waLink(e.phone, text);
    if (direct) window.open(direct, '_blank', 'noopener');
    else if (navigator.share) navigator.share({ title: F.T('الفكر الصاعد'), text }).catch(() => {});
    else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }
  function loginCard(e, pin) {
    F.sheet(`<div class="confirm-box"><div class="ico" style="background:var(--ok-bg);color:var(--ok)">✓</div><h3>${F.esc(e.name)}</h3>
      <p class="muted small">أرسل بيانات الدخول للموظف:</p></div>
      <div class="card" style="box-shadow:none"><div class="kv"><span class="k">الرابط</span><span class="v tiny num">${F.esc(location.href.replace(/admin\.html.*$/, ''))}</span></div>
      <div class="kv"><span class="k">${e.national_id ? 'رقم الهوية / الإقامة' : 'رقم الجوال'}</span><span class="v num">${F.esc(e.national_id || e.phone || '')}</span></div>
      <div class="kv"><span class="k">الرمز السري</span><span class="v num" style="font-size:20px;letter-spacing:.15em">${F.esc(pin)}</span></div></div>
      <div class="grid-2" style="margin-top:14px"><button class="btn ghost" id="shareBtn">${F.ICONS.whatsapp} مشاركة</button><button class="btn" data-close>تم</button></div>`,
    (el) => { $('#shareBtn', el).onclick = () => shareLogin(e, pin); });
  }
  function resetPin(e) {
    const suggestion = String(Math.floor(1000 + Math.random() * 9000));
    F.sheet(`<h3>إعادة تعيين الرمز السري</h3><p class="muted small" style="margin-top:-10px">${F.esc(e.name)} · <span class="num">${F.esc(e.national_id || e.phone || '')}</span></p>
      <label class="field"><span>الرمز السري الجديد</span><input class="input pin-input" id="newPin" inputmode="numeric" maxlength="8" value="${suggestion}"></label>
      <p class="tiny muted" style="margin-top:-6px">سيتم تسجيل خروج الموظف من جميع الأجهزة، ويدخل بالرمز الجديد.</p>
      <button class="btn block" id="pinSave">حفظ الرمز الجديد</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      $('#pinSave', el).onclick = async (ev) => {
        const pin = toDigits($('#newPin', el).value);
        if (!/^\d{4,8}$/.test(pin)) return F.toast(F.errorText({ code: 'bad_pin' }), 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          const r = await call('alfikr_admin_reset_pin', { p_id: e.id, p_pin: pin });
          e.pin = r.pin;
          close();
          F.toast('تم تغيير الرمز السري', 'ok');
          if (state.tab === 'employees') renderEmployees();
          loginCard(e, r.pin);
        } catch (err) { fail(err); F.busy(btn, false); }
      };
    });
  }
  function addFab(fn) {
    document.querySelectorAll('.fab').forEach((f) => f.remove());
    const b = document.createElement('button');
    b.className = 'fab'; b.setAttribute('aria-label', 'إضافة'); b.innerHTML = F.ICONS.plus; b.onclick = fn;
    document.body.appendChild(b);
  }

  function employeeForm(emp) {
    const e = emp || { active: true, shift_start: '08:00', shift_end: '16:00' };
    const depts = Array.from(new Set(state.list.employees.map(deptOf).filter(Boolean)));
    F.sheet(`<h3>${emp ? 'تعديل بيانات الموظف' : 'إضافة موظف جديد'}</h3>
      <form id="empForm" novalidate>
        <label class="field"><span>الاسم الكامل *</span><input class="input" name="name" value="${F.esc(e.name || '')}" required></label>
        <div class="form-row">
          <label class="field"><span>رقم الهوية / الإقامة * (للدخول)</span><input class="input ltr" name="national_id" inputmode="numeric" maxlength="10" value="${F.esc(e.national_id || '')}" placeholder="10 أرقام"></label>
          <label class="field"><span>${emp ? 'رمز سري جديد' : 'الرمز السري *'}</span><input class="input ltr" name="pin" inputmode="numeric" maxlength="8" placeholder="${emp ? 'اتركه فارغاً' : '4-8 أرقام'}" value="${emp ? '' : String(Math.floor(1000 + Math.random() * 9000))}"></label>
        </div>
        ${emp && !emp.national_id ? '<p class="tiny need-id" style="margin:-6px 0 12px">هذا الموظف يدخل برقم الجوال حالياً. أضف رقم الهوية ليصبح هو رقم الدخول.</p>' : ''}
        <label class="field"><span>رقم الجوال للتواصل (واتساب)</span><input class="input ltr" name="phone" type="tel" inputmode="tel" value="${F.esc(e.phone || '')}" placeholder="05xxxxxxxx"></label>
        <div class="form-row">
          <label class="field"><span>المسمى الوظيفي</span><input class="input" name="job_title" value="${F.esc(e.job_title || '')}"></label>
          <label class="field"><span>القسم</span><input class="input" name="department" list="deptList" value="${F.esc(e.department || '')}">
            <datalist id="deptList">${depts.map((d) => `<option value="${F.esc(d)}">`).join('')}</datalist></label>
        </div>
        <label class="field"><span>الرقم الوظيفي (اختياري)</span><input class="input ltr" name="code" inputmode="numeric" value="${F.esc(e.code || '')}" placeholder="يُولَّد تلقائياً"></label>
        <div class="form-row">
          <label class="field"><span>بداية الدوام</span>${F.time12('name="shift_start"', e.shift_start)}</label>
          <label class="field"><span>نهاية الدوام</span>${F.time12('name="shift_end"', e.shift_end)}</label>
        </div>
        <div class="toggle-row"><div><div class="bold">حساب نشط</div><div class="tiny muted">إيقاف الحساب يمنع الموظف من تسجيل الدخول</div></div>
          <label class="switch"><input type="checkbox" name="active" ${e.active ? 'checked' : ''}><i></i></label></div>
        <button class="btn block" type="submit" id="empSave">${emp ? 'حفظ التعديلات' : 'إضافة الموظف'}</button>
        ${emp ? `<button class="btn soft-danger block" type="button" id="empDel" style="margin-top:10px">${F.ICONS.trash} حذف الموظف</button>` : ''}
      </form>`, (el, close) => {
      const form = $('#empForm', el);
      F.bindTime12(el);
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const raw = Object.fromEntries(new FormData(form).entries());
        const p = {
          name: raw.name.trim(), national_id: toDigits(raw.national_id), phone: raw.phone.trim(),
          job_title: raw.job_title.trim(), department: raw.department.trim(), code: raw.code.trim(),
          shift_start: raw.shift_start, shift_end: raw.shift_end, active: form.active.checked,
        };
        const pin = toDigits(raw.pin);
        if (!p.name) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        const needId = !emp || emp.national_id || p.national_id;
        if (needId && !/^\d{10}$/.test(p.national_id)) return F.toast(F.errorText({ code: 'bad_national_id' }), 'bad');
        if ((!emp || raw.pin.trim()) && !/^\d{4,8}$/.test(pin)) return F.toast(F.errorText({ code: 'bad_pin' }), 'bad');
        if (pin) p.pin = pin;
        if (emp) p.id = emp.id;
        const btn = $('#empSave', el);
        F.busy(btn, true);
        try {
          const saved = await call('alfikr_admin_save_employee', { p });
          close();
          if (!emp) loginCard(saved, pin);
          else F.toast('تم حفظ التعديلات', 'ok');
          await ensureList(true);
          state.overview = null;
          if (state.tab === 'employees') renderEmployees();
        } catch (e) { fail(e); } finally { F.busy(btn, false); }
      };
      const del = $('#empDel', el);
      if (del) del.onclick = async () => {
        close();
        const ok = await F.confirmSheet('حذف الموظف', `سيتم حذف ${emp.name} وجميع سجلات حضوره نهائياً. يمكنك بدلاً من ذلك إيقاف الحساب.`, 'حذف نهائي');
        if (!ok) return;
        try { await call('alfikr_admin_delete_employee', { p_id: emp.id }); F.toast('تم حذف الموظف', 'ok'); await ensureList(true); state.overview = null; renderEmployees(); } catch (e) { fail(e); }
      };
    });
  }

  /* ───────── PRINTS (every check-in/out ever) ───────── */
  // Quick date ranges. The week starts on Sunday.
  function datePresets() {
    const today = F.todayISO(state.tz);
    const weekStart = F.addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay());
    const monthStart = today.slice(0, 8) + '01';
    const prevEnd = F.addDays(monthStart, -1);
    return [
      { id: 'today', label: 'اليوم', from: today, to: today },
      { id: 'yesterday', label: 'أمس', from: F.addDays(today, -1), to: F.addDays(today, -1) },
      { id: 'week', label: 'هذا الأسبوع', from: weekStart, to: today },
      { id: 'month', label: 'هذا الشهر', from: monthStart, to: today },
      { id: 'prev', label: 'الشهر الماضي', from: prevEnd.slice(0, 8) + '01', to: prevEnd },
      { id: 'all', label: 'منذ البداية', from: null, to: null },
    ];
  }
  // Prints where the employee checked in but never checked out that day (past days only).
  function missingOutIds(items) {
    const today = F.todayISO(state.tz);
    const last = new Map();
    items.forEach((p) => {
      const k = p.employee_id + '|' + p.work_date;
      if (!last.has(k) || p.at > last.get(k).at) last.set(k, p);
    });
    const ids = new Set();
    last.forEach((p) => { if (p.type === 'in' && p.work_date < today) ids.add(p.id); });
    return ids;
  }
  const isWeakGps = (p) => p.accuracy != null && Number(p.accuracy) > WEAK_GPS_M;
  // Staff-housing flag (server marks any selfie within 100 m of a housing in Settings).
  const housingText = (h) => (h ? `🏠 بصمة من ${h.name}` : '');
  const housingFlag = (h) => (h ? `<span class="flag house">${F.esc(housingText(h))}</span>` : '');
  const rowHousing = (r) => r.in_housing || r.out_housing || null;
  // Selfies taken inside a car, found by assets/car-check.js in the background.
  const CAR_TEXT = '🚗 بصمة من داخل السيارة';
  const carFlag = (on) => (on ? `<span class="flag house">${CAR_TEXT}</span>` : '');
  function checkCars() {
    if (!window.FikrCar) return;
    window.FikrCar.run(call, async (found) => {
      if (!found || document.querySelector('.sheet')) return;
      const y = window.scrollY;
      if (state.tab === 'today') {
        const o = await call('alfikr_admin_overview', { p_date: state.date });
        if (state.tab === 'today' && o.date === state.date) { state.overview = o; renderToday(true); window.scrollTo({ top: y }); }
      } else if (state.tab === 'records' && state.prints && state.prints.items.length <= 60 && document.activeElement !== $('#rq')) {
        await loadRecords(false, true); window.scrollTo({ top: y });
      }
    }).catch((e) => console.warn('car check', e)); // extra information only: never blocks the page
  }
  const isOffDay = (d) => new Set((state.list && state.list.settings.weekend_days) || []).has(new Date(d + 'T12:00:00Z').getUTCDay());

  const printQuery = (extra) => Object.assign({ p_from: state.recFrom || null, p_to: state.recTo || null, p_employee: state.recEmp || null, p_q: state.recQ.trim() || null, p_limit: 60 }, extra || {});
  // One row per employee per day: all of that day's prints, oldest first, newest days on top.
  function groupDays(items) {
    const map = new Map();
    items.forEach((p) => {
      const k = p.employee_id + '|' + p.work_date;
      if (!map.has(k)) map.set(k, { key: k, employee_id: p.employee_id, work_date: p.work_date, name: p.name, national_id: p.national_id, phone: p.phone, status: p.day_status || null, prints: [] });
      map.get(k).prints.push(p);
    });
    const today = F.todayISO(state.tz);
    return Array.from(map.values()).map((g) => {
      g.prints.sort((a, b) => (a.at < b.at ? -1 : 1));
      g.last = g.prints[g.prints.length - 1];
      g.firstIn = g.prints.find((p) => p.type === 'in') || null;
      g.lastOut = g.last.type === 'out' ? g.last : null;
      let open = null, mins = 0;
      g.prints.forEach((p) => {
        if (p.type === 'in') { if (!open) open = p; }
        else if (open) { mins += (Date.parse(p.at) - Date.parse(open.at)) / 60000; open = null; }
      });
      if (open && g.work_date === today) mins += (Date.now() - Date.parse(open.at)) / 60000;
      g.minutes = Math.max(0, mins);
      g.missingOut = g.last.type === 'in' && g.work_date < today;
      g.weak = g.prints.some(isWeakGps);
      const hp = g.prints.find((p) => p.housing);
      g.housing = hp ? hp.housing : null;
      g.car = g.prints.some((p) => p.car);
      const e = state.list && state.list.employees.find((x) => x.id === g.employee_id);
      // a day recorded on time at check-in stays on time, even if the shift was changed later
      g.late = g.firstIn && e && e.shift_start && g.status !== 'present' && !isOffDay(g.work_date) ? lateOf(g.firstIn.at, e.shift_start, Number(state.list.settings.grace_minutes) || 0) : 0;
      g.shift = e ? e.shift_start : null;
      g.photo = (g.firstIn || g.prints[0]).photo_url;
      return g;
    }).sort((a, b) => (a.work_date === b.work_date ? (a.last.at < b.last.at ? 1 : -1) : a.work_date < b.work_date ? 1 : -1));
  }
  const printChip = (p) => `<span class="pchip ${p.type}"><i></i><span class="num">${F.fmtTime(p.at, state.tz)}</span></span>`;
  let printsSeq = 0;
  async function loadRecords(force, quiet) {
    const seq = ++printsSeq; // only the latest request may draw (searches can overlap)
    if (force) state.absent = null;
    try {
      await ensureList();
      // show the last list straight away (or a placeholder), then refresh it
      if (!quiet) { if (state.prints && !force) renderPrints(); else view(hero('كل البصمات', 'سطر واحد لكل موظف في كل يوم') + skeleton()); }
      const res = await call('alfikr_admin_punches', printQuery());
      if (seq !== printsSeq) return;
      state.prints = { items: res.items, next: res.next_before };
      if (state.tab === 'records') renderPrints();
      checkCars();
    } catch (e) { fail(e); }
  }
  async function moreprints(btn) {
    F.busy(btn, true);
    try {
      const seq = printsSeq;
      const res = await call('alfikr_admin_punches', printQuery({ p_before: state.prints.next }));
      if (seq !== printsSeq) return;
      state.prints.items = state.prints.items.concat(res.items);
      state.prints.next = res.next_before;
      const y = window.scrollY; renderPrints(); window.scrollTo({ top: y });
    } catch (e) { fail(e); F.busy(btn, false); }
  }
  // Absent days for the prints page: working days in the chosen range with no print at all.
  // Range = the chosen dates (default: the last 7 days), never after today, at most 62 days.
  // Today counts only once the employee's shift + grace has passed.
  function absentRange() {
    const today = F.todayISO(state.tz);
    let to = state.recTo && state.recTo < today ? state.recTo : today;
    let from = state.recFrom || F.addDays(to, -6);
    let capped = false;
    if (F.addDays(from, 61) < to) { from = F.addDays(to, -61); capped = true; }
    return { from, to, capped };
  }
  const shortDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const absentKey = () => [state.recFrom, state.recTo, state.recEmp, state.recQ.trim()].join('|');
  let absentJob = null; // { key, job } — opening the list while the number is loading shares one request
  function loadAbsent() {
    const key = absentKey();
    if (state.absent && state.absent.key === key) return Promise.resolve();
    if (absentJob && absentJob.key === key) return absentJob.job;
    const job = readAbsent(key).finally(() => { if (absentJob && absentJob.job === job) absentJob = null; });
    absentJob = { key, job };
    return job;
  }
  async function readAbsent(key) {
    const { from, to, capped } = absentRange();
    if (from > to) { state.absent = { key, from, to, capped, rows: [] }; return; }
    let all = [], before = null;
    for (let i = 0; i < 30; i++) {
      const res = await call('alfikr_admin_punches', { p_from: from, p_to: to, p_employee: state.recEmp || null, p_q: state.recQ.trim() || null, p_limit: 500, p_photos: false, p_before: before });
      all = all.concat(res.items); before = res.next_before;
      if (!before) break;
    }
    const seen = new Set(all.map((p) => p.employee_id + '|' + p.work_date));
    const today = F.todayISO(state.tz), grace = Number(state.list.settings.grace_minutes) || 0;
    const nowMin = localMin(new Date().toISOString());
    const q = state.recQ.trim();
    const people = state.list.employees.filter((e) => e.active !== false && e.active !== 0
      && (!state.recEmp || e.id === state.recEmp) && (!q || F.match(q, [e.name, e.department, e.national_id, e.phone, e.code])));
    const rows = [];
    for (let d = to; d >= from; d = F.addDays(d, -1)) {
      if (isOffDay(d)) continue;
      people.forEach((e) => {
        const joined = e.created_at ? new Intl.DateTimeFormat('en-CA', { timeZone: state.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(e.created_at)) : from;
        if (d < joined || seen.has(e.id + '|' + d)) return;
        if (d === today && (!e.shift_start || nowMin <= hmMin(e.shift_start) + grace)) return;
        rows.push({ d, e });
      });
    }
    if (absentKey() === key) state.absent = { key, from, to, capped, rows };
  }
  function renderPrints() {
    const all = state.prints.items;
    const days = groupDays(all);
    const missingCount = days.filter((g) => g.missingOut).length;
    const weakCount = days.filter((g) => g.weak).length;
    const lateCount = days.filter((g) => g.late).length;
    const houseCount = days.filter((g) => g.housing).length;
    const carCount = days.filter((g) => g.car).length;
    const audit = state.recAudit;
    const absentMode = audit === 'absent';
    const ab = state.absent && state.absent.key === absentKey() ? state.absent : null;
    let shown = days.filter((g) => (audit === 'weak' ? g.weak : audit === 'missing' ? g.missingOut : audit === 'late' ? g.late : audit === 'housing' ? g.housing : audit === 'car' ? g.car : true));
    if (audit === 'late') shown = shown.slice().sort((a, b) => (a.work_date === b.work_date ? b.late - a.late : a.work_date < b.work_date ? 1 : -1));
    const people = new Set(shown.map((g) => g.employee_id)).size;
    const totalMins = shown.reduce((sum, g) => sum + g.minutes, 0);
    const totalLate = shown.reduce((sum, g) => sum + (g.late || 0), 0);
    const empOpts = '<option value="">كل الموظفين</option>' + state.list.employees.map((e) => `<option value="${e.id}" ${e.id === state.recEmp ? 'selected' : ''}>${F.esc(e.name)}</option>`).join('');
    const presets = datePresets();
    const more = state.prints.next ? '+' : '';
    let lastDate = null;
    const dayHead = (d) => { if (d === lastDate) return ''; lastDate = d; return `<div class="item day-head">${F.fmtDate(d, { year: 'numeric' })}</div>`; };
    // Full list: a line for every weekly day off between the days shown, so no date is missing.
    const offLines = (from, to) => { // newest first, both ends included
      let out = '';
      if (audit === 'all' && from) for (let d = to; d >= from; d = F.addDays(d, -1)) if (isOffDay(d)) out += `<div class="item day-head day-off"><span>${F.fmtDate(d, { year: 'numeric' })}</span><span class="pill mute">إجازة أسبوعية</span></div>`;
      return out;
    };
    const todayD = F.todayISO(state.tz), listTo = state.recTo && state.recTo < todayD ? state.recTo : todayD;
    const oldest = shown.length ? shown[shown.length - 1].work_date : null;
    const tailOff = state.prints.next ? '' : oldest ? offLines(state.recFrom, F.addDays(oldest, -1)) : offLines(state.recFrom, listTo);
    const rows = absentMode ? '' : shown.map((g, i) => {
      const gap = g.work_date === lastDate ? '' : offLines(F.addDays(g.work_date, 1), lastDate ? F.addDays(lastDate, -1) : listTo);
      const head = gap + dayHead(g.work_date);
      const sites = Array.from(new Set(g.prints.map((p) => (p.site || '').trim()).filter(Boolean)));
      const flags = housingFlag(g.housing) + carFlag(g.car)
        + (g.late ? `<span class="flag late">متأخر <b class="num">${hm(g.late)}</b> · <span>الدوام</span> ${F.fmtHM(g.shift, true)}</span>` : '')
        + (g.missingOut ? '<span class="flag">نسي الانصراف</span>' : '') + (g.weak ? '<span class="flag">GPS ضعيف</span>' : '');
      return head + `<div class="item tap day-row ${g.housing || g.car ? 'housing' : ''}" data-day="${F.esc(g.key)}" style="animation-delay:${Math.min(i % 40, 14) * 25}ms">
        ${g.photo ? `<div class="avatar photo sq"><img src="${F.esc(g.photo)}" alt="" loading="lazy"></div>` : `<div class="avatar sq">${F.esc(F.initials(g.name))}</div>`}
        <div class="meta"><div class="t">${F.esc(g.name)}</div>
          <div class="pchips">${g.prints.map(printChip).join('')}</div>
          ${sites.length ? `<div class="s">📝 ${F.esc(sites.join(' · '))}</div>` : ''}
          ${flags ? `<div class="flags">${flags}</div>` : ''}</div>
        <div class="day-total"><b>${g.minutes ? F.fmtDuration(g.minutes * 60000) : '—'}</b><span class="tiny muted">${g.prints.length} <span>بصمة</span></span></div></div>`;
    }).join('');
    const absentRows = ab ? ab.rows.map(({ d, e }, i) => dayHead(d) + `<div class="item tap absent-row" data-emp="${e.id}" style="animation-delay:${Math.min(i % 40, 14) * 25}ms">
        <div class="avatar sq">${F.esc(F.initials(e.name))}</div>
        <div class="meta"><div class="t">${F.esc(e.name)}</div>
          <div class="s"><span class="num">${F.esc(e.national_id || e.phone || '')}</span>${e.department ? ' · ' + F.esc(e.department) : ''}</div></div>
        <div class="day-total"><span class="pill bad">غائب</span><span class="tiny muted">${F.fmtHM(e.shift_start, true)}</span></div></div>`).join('') : '';
    const absentPeople = ab ? new Set(ab.rows.map((x) => x.e.id)).size : 0;
    const stats = absentMode
      ? `<div><div class="k">أيام الغياب</div><div class="v">${ab ? ab.rows.length.toLocaleString(F.LOCALE) : '…'}</div></div>
         <div><div class="k">الموظفون</div><div class="v">${ab ? absentPeople.toLocaleString(F.LOCALE) : '…'}</div></div>
         <div><div class="k">الفترة</div><div class="v small">${ab ? `${shortDate(ab.from)} – ${shortDate(ab.to)}` : '…'}</div></div>`
      : audit === 'late'
        ? `<div><div class="k">أيام التأخير</div><div class="v">${shown.length.toLocaleString(F.LOCALE)}${more}</div></div>
           <div><div class="k">الموظفون</div><div class="v">${people.toLocaleString(F.LOCALE)}</div></div>
           <div><div class="k">إجمالي التأخير</div><div class="v num">${hm(totalLate)}</div></div>`
        : `<div><div class="k">أيام العمل المعروضة</div><div class="v">${shown.length.toLocaleString(F.LOCALE)}${more && audit === 'all' ? '+' : ''}</div></div>
           <div><div class="k">الموظفون</div><div class="v">${people.toLocaleString(F.LOCALE)}</div></div>
           <div><div class="k">ساعات العمل</div><div class="v">${Math.round(totalMins / 60).toLocaleString(F.LOCALE)}</div></div>`;
    const emptyText = absentMode ? 'لا يوجد غياب في هذه الفترة 🎉' : audit === 'late' ? 'لا يوجد متأخرون في هذه الفترة' : audit === 'housing' ? 'لا توجد بصمات من سكن الموظفين' : audit === 'car' ? 'لا توجد بصمات من داخل السيارة' : (state.recQ.trim() ? 'لا يوجد موظف بهذا البحث له بصمات في هذه الفترة' : 'لا توجد بصمات');
    const list = absentMode
      ? (!ab ? skeleton() : ab.rows.length ? `<div class="list">${absentRows}</div>` : `<div class="card empty"><div class="ico">✅</div>${emptyText}</div>`)
      : (shown.length || tailOff ? `<div class="list">${rows}${tailOff}</div>` : `<div class="card empty"><div class="ico">🗂️</div>${emptyText}</div>`);
    const note = absentMode && ab
      ? `<p class="tiny muted" style="margin:10px 4px 0">أيام العمل بدون أي بصمة${state.recFrom ? '' : ' خلال آخر ٧ أيام (اختر التاريخ لفترة أخرى)'}${ab.capped ? ' — أقصى مدة ٦٢ يوماً' : ''}. لا تُحسب أيام العطلة، ولا اليوم قبل بداية الدوام.</p>`
      : audit === 'late' ? `<p class="tiny muted" style="margin:10px 4px 0">التأخير = وقت أول حضور − بداية الدوام (بعد مهلة ${Number(state.list.settings.grace_minutes) || 0} دقيقة).</p>` : '';
    const chip = (id, label, n) => `<button class="chip ${audit === id ? 'active' : ''}" data-audit="${id}">${label}<b>${n}</b></button>`;
    view(hero('كل البصمات', 'سطر واحد لكل موظف في كل يوم') + `
      <div class="page">
        <div class="card lift">
          <div class="chips" id="presets" style="margin-bottom:10px">${presets.map((pr) => `<button class="chip ${(state.recFrom || null) === pr.from && (state.recTo || null) === pr.to ? 'active' : ''}" data-preset="${pr.id}">${pr.label}</button>`).join('')}</div>
          <div class="form-row">
            <label class="field"><span>من</span><input class="input" type="date" id="rf" value="${state.recFrom || ''}"></label>
            <label class="field"><span>إلى</span><input class="input" type="date" id="rt" value="${state.recTo || ''}"></label>
          </div>
          <label class="field"><span>الموظف</span><select class="input" id="re">${empOpts}</select></label>
          <button class="btn block" id="rApply">عرض</button>
          <div class="report-btns">
            <button class="btn ghost" id="rXlsx">${F.ICONS.download} تصدير Excel</button>
            <button class="btn ghost" id="rPayroll">${F.ICONS.chart} ملخص الرواتب</button>
            <button class="btn ghost" id="rPrint">${F.ICONS.printer} طباعة</button>
          </div>
          <button class="btn soft-danger block" id="rViol" style="margin-top:10px">⚠️ حصر المخالفات الشهري</button>
        </div>
        <div class="search" style="margin-top:12px"><input class="input" id="rq" type="search" list="rqNames" placeholder="ابحث عن موظف بالاسم أو الهوية أو الجوال" value="${F.esc(state.recQ)}" autocomplete="off">${F.ICONS.search}
          <datalist id="rqNames">${state.list.employees.map((e) => `<option value="${F.esc(e.name)}">`).join('')}</datalist></div>
        <div class="chips" style="margin:10px 0 0">
          ${chip('all', 'الكل', days.length + more)}
          ${chip('late', 'المتأخرين', lateCount + more)}
          ${chip('absent', 'الغياب', ab ? ab.rows.length : '…')}
          ${houseCount ? chip('housing', '🏠 من السكن', houseCount + more) : ''}
          ${carCount ? chip('car', '🚗 من السيارة', carCount + more) : ''}
          ${chip('missing', 'نسي الانصراف', missingCount)}
          ${chip('weak', 'GPS ضعيف', weakCount)}
        </div>
        <div class="card"><div class="stats3">${stats}</div></div>
        ${note}
        <div style="margin-top:14px">${list}</div>
        ${!absentMode && state.prints.next ? `<button class="btn ghost block" id="morePrints" style="margin-top:14px">تحميل المزيد</button>` : (!absentMode && shown.length ? '<p class="tiny muted center" style="margin-top:14px">— نهاية السجل —</p>' : '')}
      </div>`);
    bindRefresh(() => { state.absent = null; loadRecords(true); });
    document.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => {
      const pr = presets.find((x) => x.id === b.dataset.preset);
      state.recFrom = pr.from; state.recTo = pr.to; state.recEmp = $('#re').value;
      loadRecords(true);
    });
    document.querySelectorAll('[data-audit]').forEach((b) => b.onclick = () => { state.recAudit = b.dataset.audit; renderPrints(); });
    // The absent list needs every print in the range, so it is worked out on its own.
    // Its number shows on the chip straight away, without opening the list.
    if (!ab) {
      loadAbsent().then(() => {
        if (state.tab !== 'records' || !state.absent || state.absent.key !== absentKey()) return;
        if (state.recAudit === 'absent') return renderPrints();
        const n = $('[data-audit="absent"] b'); if (n) n.textContent = state.absent.rows.length;
      }, (e) => { if (state.recAudit === 'absent') return fail(e); const n = $('[data-audit="absent"] b'); if (n) n.textContent = '—'; });
    }
    // Employee search: asks the server (all dates in the range), a moment after typing stops.
    let typing = null;
    const rq = $('#rq');
    rq.oninput = () => {
      clearTimeout(typing);
      typing = setTimeout(async () => {
        state.recQ = rq.value;
        const pos = rq.selectionStart;
        await loadRecords(true, true);
        const n = $('#rq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
      }, 450);
    };
    const readFilters = () => {
      state.recFrom = $('#rf').value || null; state.recTo = $('#rt').value || null; state.recEmp = $('#re').value; state.recQ = $('#rq').value;
      if (state.recFrom && state.recTo && state.recFrom > state.recTo) { const t = state.recFrom; state.recFrom = state.recTo; state.recTo = t; }
    };
    $('#rApply').onclick = () => { readFilters(); loadRecords(true); };
    $('#rXlsx').onclick = (ev) => { readFilters(); A.reports.exportAttendance(ev.currentTarget); };
    $('#rPayroll').onclick = (ev) => { readFilters(); A.reports.exportPayroll(ev.currentTarget); };
    $('#rPrint').onclick = (ev) => { readFilters(); A.reports.printPrints(ev.currentTarget); };
    $('#rViol').onclick = () => violationsSheet();
    const moreBtn = $('#morePrints'); if (moreBtn) moreBtn.onclick = () => moreprints(moreBtn);
    document.querySelectorAll('.day-row').forEach((it) => it.onclick = () => printDayDetail(shown.find((g) => g.key === it.dataset.day)));
    document.querySelectorAll('.absent-row').forEach((it) => it.onclick = () => { const e = state.list.employees.find((x) => x.id === it.dataset.emp); if (e) historySheet(e); });
  }
  // Every print of one employee on one day, with photos and map links.
  function printDayDetail(g) {
    F.sheet(`<div class="row between" style="margin-bottom:12px"><div><h3 style="margin:0">${F.esc(g.name)}</h3>
      <div class="muted small">${F.fmtDate(g.work_date, { year: 'numeric' })} · <span class="num">${F.esc(g.national_id || g.phone || '')}</span></div></div>
      <div class="day-total"><b>${g.minutes ? F.fmtDuration(g.minutes * 60000) : '—'}</b><span class="tiny muted">مدة العمل</span></div></div>
      ${g.housing ? `<div class="house-banner">${F.esc(housingText(g.housing))}</div>` : ''}
      ${g.car ? `<div class="house-banner">${CAR_TEXT}</div>` : ''}
      ${g.late ? `<div class="kv"><span class="k">التأخير</span><span class="v"><b class="num bad-text">${hm(g.late)}</b> <span class="tiny muted">(${F.T('الدوام')} ${F.fmtHM(g.shift, true)})</span></span></div>` : ''}
      <div class="proofs">${g.prints.map((p) => printCard(p)).join('')}</div>
      <button class="btn ghost block" data-close style="margin-top:14px">إغلاق</button>`);
  }
  /* ───────── SAFETY PAPERS (PDFs uploaded by employees) ───────── */
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  let docSeq = 0;
  async function loadDocs(force) {
    try {
      await ensureList();
      if (state.docs && !force) renderDocs(); else view(hero('الأعذار الطبية', 'الأعذار الطبية التي رفعها الموظفون') + skeleton());
      const res = await call('alfikr_admin_docs', { p_employee: state.docEmp || null, p_q: state.docQ.trim() || null, p_limit: 40 });
      state.docs = { items: res.items, next: res.next_before };
      if (state.tab === 'docs') renderDocs();
    } catch (e) { fail(e); }
  }
  async function moreDocs(btn) {
    F.busy(btn, true);
    try {
      const res = await call('alfikr_admin_docs', { p_employee: state.docEmp || null, p_q: state.docQ.trim() || null, p_limit: 40, p_before: state.docs.next });
      state.docs.items = state.docs.items.concat(res.items);
      state.docs.next = res.next_before;
      const y = window.scrollY; renderDocs(); window.scrollTo({ top: y });
    } catch (e) { fail(e); F.busy(btn, false); }
  }
  function renderDocs() {
    const items = state.docs.items;
    const empOpts = '<option value="">كل الموظفين</option>' + state.list.employees.map((e) => `<option value="${e.id}" ${e.id === state.docEmp ? 'selected' : ''}>${F.esc(e.name)}</option>`).join('');
    const rows = items.map((d, i) => `<div class="item tap" data-doc="${d.id}" style="animation-delay:${Math.min(i % 40, 14) * 25}ms">
      <div class="avatar doc-ico">PDF</div>
      <div class="meta"><div class="t">${F.esc(d.title)}</div>
        <div class="s">${F.esc(d.name || '')} · ${F.fmtDate(d.created_at, { year: 'numeric', weekday: undefined })} · <span class="num">${d.pages}</span> ${d.pages === 1 ? 'صفحة' : 'صفحات'}</div></div>
      <a class="icon-btn sm" href="${F.esc(d.url || '#')}" target="_blank" rel="noopener" data-open aria-label="فتح الملف">${F.ICONS.doc}</a></div>`).join('');
    view(hero('الأعذار الطبية', 'الأعذار الطبية التي رفعها الموظفون') + `
      <div class="page">
        <div class="card lift">
          <div class="search"><input class="input" id="docQ" type="search" list="docNames" placeholder="ابحث باسم الموظف أو الهوية أو الجوال" value="${F.esc(state.docQ)}" autocomplete="off">${F.ICONS.search}
            <datalist id="docNames">${state.list.employees.map((e) => `<option value="${F.esc(e.name)}">`).join('')}</datalist></div>
          <label class="field" style="margin:10px 0 0"><span>الموظف</span><select class="input" id="docEmp">${empOpts}</select></label>
        </div>
        <div style="margin-top:14px">${items.length ? `<div class="list">${rows}</div>` : `<div class="card empty"><div class="ico">📄</div>${state.docQ.trim() ? 'لا توجد نتائج' : 'لا توجد أعذار طبية مرفوعة'}</div>`}</div>
        ${state.docs.next ? '<button class="btn ghost block" id="moreDocs" style="margin-top:14px">تحميل المزيد</button>' : ''}
      </div>`);
    bindRefresh(() => loadDocs(true));
    $('#docEmp').onchange = (ev) => { state.docEmp = ev.target.value; loadDocs(true); };
    // search as you type (waits until typing pauses; only the newest answer is shown)
    const dq = $('#docQ');
    let dqT = null;
    dq.oninput = () => {
      clearTimeout(dqT);
      dqT = setTimeout(async () => {
        state.docQ = dq.value;
        const seq = ++docSeq;
        try {
          const res = await call('alfikr_admin_docs', { p_employee: state.docEmp || null, p_q: state.docQ.trim() || null, p_limit: 40 });
          if (seq !== docSeq || state.tab !== 'docs') return;
          state.docs = { items: res.items, next: res.next_before };
          const pos = dq.selectionStart; renderDocs();
          const n = $('#docQ'); n.focus(); n.setSelectionRange(pos, pos);
        } catch (e) { fail(e); }
      }, 400);
    };
    const more = $('#moreDocs'); if (more) more.onclick = () => moreDocs(more);
    document.querySelectorAll('[data-open]').forEach((a) => a.onclick = (ev) => ev.stopPropagation());
    document.querySelectorAll('.item[data-doc]').forEach((it) => it.onclick = () => docDetail(items.find((d) => d.id === it.dataset.doc)));
  }
  function docDetail(d) {
    F.sheet(`<div class="row" style="margin-bottom:14px"><div class="avatar doc-ico">PDF</div>
      <div style="flex:1"><h3 style="margin:0">${F.esc(d.title)}</h3><div class="muted small">${F.esc(d.name || '')} · <span class="num">${F.esc(d.phone || '')}</span></div></div></div>
      <div class="card" style="box-shadow:none">
        <div class="kv"><span class="k">تاريخ الرفع</span><span class="v">${F.fmtDate(d.created_at, { year: 'numeric' })} · <span class="num">${F.fmtTime(d.created_at, state.tz)}</span></span></div>
        <div class="kv"><span class="k">عدد الصفحات</span><span class="v num">${d.pages}</span></div>
        <div class="kv"><span class="k">حجم الملف</span><span class="v num">${fmtSize(d.size_bytes)}</span></div>
        ${d.note ? `<div class="kv"><span class="k">ملاحظة</span><span class="v">${F.esc(d.note)}</span></div>` : ''}
      </div>
      <a class="btn block" style="margin-top:14px;text-decoration:none" href="${F.esc(d.url || '#')}" target="_blank" rel="noopener">${F.ICONS.doc} فتح الملف PDF</a>
      <button class="btn soft-danger block" id="docDel" style="margin-top:10px">${F.ICONS.trash} حذف الملف</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, (el, close) => {
      $('#docDel', el).onclick = async () => {
        close();
        if (!(await F.confirmSheet('حذف الملف', 'سيتم حذف هذا المستند نهائياً.', 'حذف'))) return;
        try { await call('alfikr_admin_delete_doc', { p_id: d.id }); F.toast('تم حذف الملف', 'ok'); loadDocs(true); } catch (e) { fail(e); }
      };
    });
  }

  /* ───────── LIVE TRACKER ─────────
     Everyone's state today, live worked hours, and — ONLY while they are on shift — where they are.
     Locations come from the Android/iPhone apps, which share them with the employee's consent and only
     between check-in and check-out. Off-shift employees never have a location here. */
  let leafletPromise = null;
  function ensureLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = 'assets/vendor/leaflet/leaflet.css';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = 'assets/vendor/leaflet/leaflet.js';
      js.onload = () => resolve(); js.onerror = () => { leafletPromise = null; reject(new Error('map_load_failed')); };
      document.head.appendChild(js);
    });
    return leafletPromise;
  }
  const LOST_MIN = 15; // on shift but no location for longer than this → "signal lost"
  const serverNow = () => Date.now() + (state.trkSkew || 0);
  const ageMin = (at) => Math.max(0, Math.round((serverNow() - Date.parse(at)) / 60000));
  const liveColor = (m) => (m == null ? '#94a3a0' : m <= 4 ? '#16a34a' : m <= LOST_MIN ? '#d97706' : '#dc2626');
  const initials2 = (name) => (name || '؟').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');
  const isLost = (r) => r.state === 'working' && (!r.point || ageMin(r.point.at) > LOST_MIN);
  const isSharing = (r) => r.state === 'working' && r.point && ageMin(r.point.at) <= LOST_MIN;
  const isOff = (r) => r.state === 'absent' || r.state === 'not_yet' || r.state === 'weekend';
  const TRK_FILTERS = [
    ['working', 'يعمل الآن', (r) => r.state === 'working'],
    ['sharing', 'يشارك موقعه', isSharing],
    ['lost', 'لا يصل موقعه', isLost],
    ['done', 'أنهى الدوام', (r) => r.state === 'done'],
    ['off', 'لم يحضر', isOff],
    ['all', 'الكل', () => true],
  ];
  function workedMsLive(r) {
    let ms = (r.worked_minutes || 0) * 60000;
    if (r.state === 'working' && r.last_in) ms += Math.max(0, serverNow() - Date.parse(r.last_in));
    return ms;
  }
  function agoText(m) {
    if (m == null) return F.T('لا يوجد موقع');
    if (m <= 1) return F.T('الآن');
    if (m < 60) return m + ' ' + F.T('دقيقة');
    return Math.floor(m / 60) + ' ' + F.T('ساعة') + (m % 60 ? ' ' + (m % 60) + ' ' + F.T('دقيقة') : '');
  }
  function mapPin(color, label) {
    return window.L.divIcon({
      className: 'map-pin', iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30],
      html: `<span style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};box-shadow:0 2px 6px rgba(0,0,0,.35);border:2px solid #fff">
        <b style="transform:rotate(45deg);color:#fff;font:700 12px/1 system-ui">${F.esc(label)}</b></span>`,
    });
  }
  function trkMatches(r) {
    const f = TRK_FILTERS.find((x) => x[0] === state.trkFilter) || TRK_FILTERS[0];
    if (!f[2](r)) return false;
    if (state.trkDept && !deptMatch(r, state.trkDept)) return false;
    return F.match(state.trkQ, [r.name, r.department, r.job_title, r.code, r.phone, r.national_id]);
  }
  function stateLine(r, tz) {
    if (r.state === 'working') return `${F.T('يعمل منذ')} <span class="num">${F.fmtTime(r.last_in, tz)}</span>${r.status === 'late' ? ` · <span class="txt-warn">${F.T('متأخر')}</span>` : ''}`;
    if (r.state === 'done') return `${F.T('انصرف')} <span class="num">${F.fmtTime(r.check_out, tz)}</span>`;
    if (r.state === 'not_yet') return `${F.T('يبدأ دوامه')} <span class="num">${F.esc(F.fmtHM(r.shift_start))}</span>`;
    if (r.state === 'weekend') return F.T('يوم إجازة');
    return `${F.T('لم يسجل حضوراً')} · ${F.T('الدوام')} <span class="num">${F.esc(F.fmtHM(r.shift_start))}</span>`;
  }
  const STATE_CLS = { working: 'ok', done: 'info', not_yet: 'mute', weekend: 'mute', absent: 'bad' };

  async function loadMap(force) {
    if (state.tab !== 'map') return;
    const first = !state.trk || force !== true;
    if (first) view(hero('المتابعة المباشرة', F.esc(state.company || 'الفكر الصاعد')) + skeleton());
    try { await ensureLeaflet(); } catch (e) {
      return view(hero('المتابعة المباشرة', F.esc(state.company || 'الفكر الصاعد')) +
        `<div class="page"><div class="card empty"><div class="ico">🗺️</div>${F.T('تعذّر تحميل الخريطة، تحقق من اتصال الإنترنت')}</div></div>`);
    }
    try {
      const d = await call('alfikr_admin_tracker');
      state.trk = d; state.tz = d.timezone; state.trkSkew = Date.parse(d.server_now) - Date.now();
      if (state.tab !== 'map') return;
      renderTracker();
      clearInterval(state.timer);
      let tick = 0;
      state.timer = setInterval(async () => {
        if (state.tab !== 'map') return;
        tickTracker();
        if (++tick % 20 || document.hidden || document.querySelector('.sheet')) return;
        try {
          const d2 = await call('alfikr_admin_tracker');
          state.trk = d2; state.trkSkew = Date.parse(d2.server_now) - Date.now();
          if (state.tab === 'map') { drawTrkList(); drawTrkMarkers(false); drawTrkChips(); }
        } catch (e) {}
      }, 1000);
    } catch (e) { fail(e); }
  }

  function renderTracker() {
    const d = state.trk;
    if (!state.trkFilter) state.trkFilter = 'working';
    const depts = Array.from(new Set(d.rows.map(deptOf).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ar'));
    view(hero('المتابعة المباشرة', `${F.esc(state.company || 'الفكر الصاعد')} · ${F.fmtDate(d.today, { year: undefined })}`) + `
      <div class="page trk">
        <div class="card lift trk-toolcard">
        <div class="trk-chips" id="trkChips"></div>
        <div class="trk-tools">
          <div class="search"><input class="input" id="tq" type="search" placeholder="${F.esc(F.T('ابحث بالاسم أو الجوال أو رقم الهوية'))}" value="${F.esc(state.trkQ || '')}" autocomplete="off">${F.ICONS.search}</div>
          <select class="input" id="tdept" aria-label="${F.esc(F.T('القسم'))}"><option value="">${F.T('كل الأقسام')}</option>${depts.map((x) => `<option value="${F.esc(x)}" ${state.trkDept === x ? 'selected' : ''}>${F.esc(x)}</option>`).join('')}</select>
        </div>
        </div>
        <div class="trk-grid">
          <div class="card trk-mapcard">
            <div id="map"></div>
            <div class="trk-legend">
              <span><i style="background:#16a34a"></i>${F.T('مباشر')}</span>
              <span><i style="background:#d97706"></i>${F.T('منذ دقائق')}</span>
              <span><i style="background:#dc2626"></i>${F.T('انقطع')}</span>
            </div>
            <div class="trk-maphint" id="trkMapHint" hidden></div>
          </div>
          <div>
            <div class="list" id="trkList"></div>
            <p class="muted tiny" style="margin:10px 4px 0">${F.T('تظهر المواقع فقط أثناء الدوام ومن تطبيق الهاتف بعد موافقة الموظف.')}</p>
          </div>
        </div>
      </div>`);
    bindRefresh(() => loadMap(true));
    const tq = $('#tq');
    let tqT = null;
    tq.oninput = () => { clearTimeout(tqT); tqT = setTimeout(() => { state.trkQ = tq.value; drawTrkList(); drawTrkMarkers(true); }, 200); };
    $('#tdept').onchange = (ev) => { state.trkDept = ev.target.value; drawTrkList(); drawTrkMarkers(true); drawTrkChips(); };
    if (state.map) { try { state.map.remove(); } catch (e) {} state.map = null; }
    const L = window.L;
    state.map = L.map('map', { zoomControl: true }).setView([23.9, 45.1], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(state.map);
    state.mapLive = L.layerGroup().addTo(state.map);
    drawTrkChips(); drawTrkList(); drawTrkMarkers(true);
  }

  function drawTrkChips() {
    const rows = state.trk.rows.filter((r) => !state.trkDept || deptMatch(r, state.trkDept));
    $('#trkChips').innerHTML = TRK_FILTERS.map(([k, l, fn]) =>
      `<button class="chip trk-chip ${k} ${state.trkFilter === k ? 'active' : ''}" data-tf="${k}">${F.T(l)}<b class="num">${rows.filter(fn).length}</b></button>`).join('');
    document.querySelectorAll('[data-tf]').forEach((b) => b.onclick = () => {
      state.trkFilter = b.dataset.tf; F.vibrate(6); drawTrkChips(); drawTrkList(); drawTrkMarkers(true);
    });
  }

  function trkRow(r) {
    const tz = state.trk.timezone;
    let right = '';
    if (r.state === 'working') {
      const m = r.point ? ageMin(r.point.at) : null;
      const c = liveColor(m);
      const bat = r.point && r.point.battery != null ? ` · 🔋<span class="num">${r.point.battery}%</span>` : '';
      right = `<div class="trk-right"><b class="num" data-tick="${r.employee_id}">${F.fmtClock(workedMsLive(r))}</b>
        <span class="trk-sig" style="color:${c}"><span class="dot-live" style="background:${c}"></span>${r.point ? agoText(m) : F.T('لا يشارك')}${bat}</span></div>`;
    } else if (r.state === 'done') {
      right = `<div class="trk-right"><b class="num">${r.worked_minutes ? F.fmtDuration(r.worked_minutes * 60000) : '—'}</b><span class="muted tiny">${F.T('ساعات العمل')}</span></div>`;
    }
    const cls = STATE_CLS[r.state] || 'mute';
    return `<div class="item tap trk-item ${isLost(r) ? 'lost' : ''}" data-emp="${r.employee_id}">
      <div class="avatar trk-av ${cls}">${F.esc(initials2(r.name))}</div>
      <div class="meta"><div class="t">${F.esc(r.name || '')}</div>
        <div class="s">${stateLine(r, tz)}${deptOf(r) ? ' · ' + F.esc(deptOf(r)) : ''}</div></div>
      ${right}</div>`;
  }

  function drawTrkList() {
    const list = $('#trkList'); if (!list) return;
    const rows = state.trk.rows.filter(trkMatches);
    // working first (signal lost on top), then by name
    const order = { working: 0, done: 1, not_yet: 2, absent: 3, weekend: 4 };
    rows.sort((a, b) => (order[a.state] - order[b.state]) || (isLost(b) - isLost(a)) || String(a.name).localeCompare(String(b.name), 'ar'));
    list.innerHTML = rows.length ? rows.map(trkRow).join('') :
      `<div class="card empty"><div class="ico">🛰️</div>${F.T(state.trkFilter === 'working' ? 'لا يوجد أحد على رأس العمل الآن' : 'لا توجد نتائج')}</div>`;
    list.querySelectorAll('[data-emp]').forEach((el) => el.onclick = () => trkDetail(state.trk.rows.find((x) => x.employee_id === el.dataset.emp)));
  }

  function drawTrkMarkers(fit) {
    const L = window.L;
    if (!state.map || !state.mapLive) return;
    state.mapLive.clearLayers();
    const shown = state.trk.rows.filter((r) => r.point && trkMatches(r));
    const pts = [];
    shown.forEach((r) => {
      const m = ageMin(r.point.at);
      const mk = L.marker([r.point.lat, r.point.lng], { icon: mapPin(liveColor(m), initials2(r.name)) }).addTo(state.mapLive);
      mk.bindTooltip(`${F.esc(r.name || '')} · ${agoText(m)}`, { direction: 'top', offset: [0, -30] });
      mk.on('click', () => trkDetail(r));
      pts.push([r.point.lat, r.point.lng]);
    });
    const hint = $('#trkMapHint');
    if (hint) {
      const onShift = state.trk.rows.filter((r) => r.state === 'working' && trkMatches(r)).length;
      hint.hidden = !!pts.length;
      hint.textContent = F.T(onShift ? 'لا توجد مواقع بعد — تظهر عندما يستخدم الموظف تطبيق الهاتف أثناء الدوام' : 'تظهر المواقع للموظفين أثناء الدوام فقط');
    }
    if (fit && pts.length) state.map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
  }

  function tickTracker() {
    if (!state.trk) return;
    document.querySelectorAll('[data-tick]').forEach((el) => {
      const r = state.trk.rows.find((x) => x.employee_id === el.dataset.tick);
      if (r) el.textContent = F.fmtClock(workedMsLive(r));
    });
  }

  // One employee: today's times + their route for any day (only shift-time points exist).
  function trkDetail(r) {
    if (!r) return;
    const tz = state.trk.timezone;
    let date = state.trk.today;
    const wa = waLink(r.phone, '');
    F.sheet(`
      <div class="row" style="margin-bottom:12px"><div class="avatar trk-av ${STATE_CLS[r.state] || 'mute'}">${F.esc(initials2(r.name))}</div>
        <div style="flex:1"><h3 style="margin:0">${F.esc(r.name || '')}</h3>
          <div class="muted small">${[r.job_title, deptOf(r)].filter(Boolean).map(F.esc).join(' · ')}</div></div></div>
      <div class="card" style="box-shadow:none">
        <div class="kv"><span class="k">${F.T('الحالة')}</span><span class="v">${stateLine(r, tz)}</span></div>
        <div class="kv"><span class="k">${F.T('الحضور')}</span><span class="v num">${r.check_in ? F.fmtTime(r.check_in, tz) : '—'}</span></div>
        <div class="kv"><span class="k">${F.T('الانصراف')}</span><span class="v num">${r.state === 'done' ? F.fmtTime(r.check_out, tz) : '—'}</span></div>
        <div class="kv"><span class="k">${F.T('ساعات العمل اليوم')}</span><span class="v num" data-tick="${r.state === 'working' ? r.employee_id : ''}">${F.fmtClock(workedMsLive(r))}</span></div>
        ${r.in_site ? `<div class="kv"><span class="k">${F.T('موقع البصمة')}</span><span class="v">${F.esc(r.in_site)}</span></div>` : ''}
        ${r.state === 'working' ? `<div class="kv"><span class="k">${F.T('آخر موقع')}</span><span class="v">${r.point ? agoText(ageMin(r.point.at)) + (r.point.battery != null ? ' · 🔋' + r.point.battery + '%' : '') : F.T('لا يشارك')}</span></div>` : ''}
      </div>
      <div class="trk-daynav"><button class="icon-btn sm" id="tdPrev" aria-label="${F.T('اليوم السابق')}">›</button>
        <b id="tdDate"></b><button class="icon-btn sm" id="tdNext" aria-label="${F.T('اليوم التالي')}">‹</button></div>
      <div id="tdMap" class="trk-daymap"></div>
      <div class="trk-daystats muted small" id="tdStats"></div>
      <div class="grid-2" style="margin-top:12px">
        <a class="btn ghost" style="text-decoration:none" href="tel:${F.esc(toDigits(r.phone))}">${F.T('اتصال')}</a>
        ${wa ? `<a class="btn ghost" style="text-decoration:none" href="${wa}" target="_blank" rel="noopener">${F.ICONS.whatsapp || ''} ${F.T('واتساب')}</a>` : '<span></span>'}
      </div>
      <button class="btn ghost block" data-close style="margin-top:10px">${F.T('إغلاق')}</button>`, (el) => {
      const L = window.L;
      const m = L.map($('#tdMap', el), { zoomControl: true }).setView(r.point ? [r.point.lat, r.point.lng] : [23.9, 45.1], r.point ? 15 : 5);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
      const layer = L.layerGroup().addTo(m);
      setTimeout(() => m.invalidateSize(), 320);
      async function show() {
        $('#tdDate', el).textContent = date === state.trk.today ? F.T('اليوم') : F.fmtDate(date, { year: 'numeric' });
        $('#tdNext', el).disabled = date >= state.trk.today;
        $('#tdStats', el).textContent = F.T('جارٍ التحميل…');
        layer.clearLayers();
        try {
          const t = await call('alfikr_admin_trail', { p_employee_id: r.employee_id, p_date: date });
          const pts = t.points || [];
          if (!pts.length) { $('#tdStats', el).textContent = F.T('لا يوجد مسار مسجّل لهذا اليوم'); return; }
          const line = pts.map((p) => [p.lat, p.lng]);
          L.polyline(line, { color: '#0f766e', weight: 4, opacity: .85 }).addTo(layer);
          pts.forEach((p, i) => {
            const first = i === 0, last = i === pts.length - 1;
            L.circleMarker([p.lat, p.lng], { radius: first || last ? 7 : 3, color: '#fff', weight: first || last ? 2 : 1,
              fillColor: last ? '#dc2626' : first ? '#16a34a' : '#0f766e', fillOpacity: 1 })
              .addTo(layer).bindTooltip(F.fmtTime(p.at, tz));
          });
          let meters = 0;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            if ((a.accuracy || 0) <= 100 && (b.accuracy || 0) <= 100) meters += F.distanceM(a.lat, a.lng, b.lat, b.lng);
          }
          m.fitBounds(line, { padding: [30, 30], maxZoom: 17 });
          $('#tdStats', el).innerHTML = `${F.T('من')} <span class="num">${F.fmtTime(pts[0].at, tz)}</span> ${F.T('إلى')} <span class="num">${F.fmtTime(pts[pts.length - 1].at, tz)}</span> · ` +
            `<span class="num">${(meters / 1000).toFixed(1)}</span> ${F.T('كم')} · <span class="num">${pts.length}</span> ${F.T('نقطة')}`;
        } catch (e) { $('#tdStats', el).textContent = F.errorText(e); }
      }
      $('#tdPrev', el).onclick = () => { date = F.addDays(date, -1); show(); };
      $('#tdNext', el).onclick = () => { if (date < state.trk.today) { date = F.addDays(date, 1); show(); } };
      show();
    });
  }

  // Devices signed in to the dashboard, with sign-out (one, or every other device).
  async function devicesSheet() {
    let res;
    try { res = await call('alfikr_admin_sessions'); } catch (e) { return fail(e); }
    const rows = res.items.map((d) => `<div class="item">
        <div class="avatar ${d.current ? 'trk-av ok' : ''}">${F.ICONS.key}</div>
        <div class="meta"><div class="t">${F.esc(d.device || F.T('جهاز غير معروف'))} ${d.current ? `<span class="pill ok">${F.T('هذا الجهاز')}</span>` : ''}</div>
          <div class="s">${F.T('دخل')} ${F.fmtDate(d.created_at, { year: 'numeric' })} · <span class="num">${F.fmtTime(d.created_at, state.tz)}</span>${d.ip ? ` · <span class="num">${F.esc(d.ip)}</span>` : ''}</div></div>
        ${d.current ? '' : `<button class="btn sm soft-danger" data-end="${d.id}">${F.T('إخراج')}</button>`}</div>`).join('');
    F.sheet(`<h3 style="margin-top:0">${F.T('الأجهزة المسجّلة')}</h3>
      <p class="muted small" style="margin-top:-4px">${F.T('كل جهاز دخل إلى لوحة التحكم خلال آخر 7 أيام. إذا رأيت جهازاً لا تعرفه، أخرجه ثم غيّر كلمة المرور.')}</p>
      <div class="list">${rows}</div>
      ${res.items.some((d) => !d.current) ? `<button class="btn soft-danger block" id="endAll" style="margin-top:14px">${F.T('إخراج كل الأجهزة الأخرى')}</button>` : ''}
      <button class="btn ghost block" data-close style="margin-top:10px">${F.T('إغلاق')}</button>`, (el, close) => {
      el.querySelectorAll('[data-end]').forEach((b) => b.onclick = async () => {
        F.busy(b, true);
        try { await call('alfikr_admin_end_session', { p_id: b.dataset.end }); b.closest('.item').remove(); F.toast(F.T('تم إخراج الجهاز'), 'ok'); }
        catch (e) { fail(e); F.busy(b, false); }
      });
      const all = $('#endAll', el);
      if (all) all.onclick = async () => {
        F.busy(all, true);
        try { const r = await call('alfikr_admin_end_session', { p_all: true }); close(); F.toast(F.T('تم إخراج الأجهزة الأخرى') + ` (${r.ended})`, 'ok'); }
        catch (e) { fail(e); F.busy(all, false); }
      };
    });
  }

  // Location failures reported by employees' phones: who, when, which phone/browser, and why.
  const GEO_CODE = { 1: 'رفض الإذن (الموقع غير مسموح)', 2: 'الموقع غير متاح (خدمة الموقع مغلقة أو لا توجد إشارة)', 3: 'انتهت المهلة (إشارة ضعيفة)', unsupported: 'الجهاز لا يدعم الموقع' };
  const PLATFORM = { 'ios-safari': 'iPhone · Safari', 'ios-chrome': 'iPhone · Chrome', 'ios-other': 'iPhone · متصفح آخر', 'ios-inapp': 'iPhone · داخل تطبيق آخر',
    'ios-app': 'تطبيق iPhone', 'android-chrome': 'Android · Chrome', 'android-samsung': 'Android · Samsung', 'android-app': 'تطبيق Android', other: 'جهاز آخر' };
  async function geoLogsSheet() {
    let res;
    try { res = await call('alfikr_admin_client_logs'); } catch (e) { return fail(e); }
    const rows = res.items.map((r) => `<div class="item">
        <div class="avatar trk-av ${r.code === '1' ? 'bad' : 'mute'}">${F.esc(initials2(r.name))}</div>
        <div class="meta"><div class="t">${F.esc(r.name || '—')}</div>
          <div class="s"><b>${F.T(GEO_CODE[r.code] || ('خطأ ' + r.code))}</b><br>${F.T(PLATFORM[r.platform] || r.device_label || '')}${r.permission ? ` · ${F.T('الإذن')}: ${F.esc(r.permission)}` : ''}
          · ${F.fmtDate(r.at, { year: undefined })} <span class="num">${F.fmtTime(r.at, state.tz)}</span></div></div></div>`).join('');
    F.sheet(`<h3 style="margin-top:0">${F.T('مشاكل الموقع لدى الموظفين')}</h3>
      <p class="muted small" style="margin-top:-4px">${F.T('«رفض الإذن» يُحل من إعدادات الهاتف. «غير متاح» أو «انتهت المهلة»: خدمة الموقع مغلقة أو الإشارة ضعيفة داخل المبنى.')}</p>
      ${res.items.length ? `<div class="list">${rows}</div>` : `<div class="card empty"><div class="ico">✅</div>${F.T('لا توجد مشاكل مسجّلة')}</div>`}
      <button class="btn ghost block" data-close style="margin-top:12px">${F.T('إغلاق')}</button>`);
  }


  /* ───────── one employee's attendance history (any year / month / custom range) ───────── */
  function localMin(iso) {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: state.tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const g = (t) => Number((p.find((x) => x.type === t) || {}).value || 0);
    return (g('hour') % 24) * 60 + g('minute');
  }
  function lateOf(iso, shiftStart, grace) {
    let diff = localMin(iso) - hmMin(shiftStart);
    if (diff < -720) diff += 1440;
    return diff > grace ? diff : 0;
  }
  const hm = (mins) => { const m = Math.max(0, Math.round(mins)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const monthName = (y, m) => new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(F.LOCALE, { month: 'long', timeZone: 'UTC' });
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

  async function historySheet(emp) {
    await ensureList();
    const e = state.list.employees.find((x) => x.id === emp.id) || emp;
    const today = F.todayISO(state.tz);
    const thisYear = Number(today.slice(0, 4));
    const v = { year: thisYear, month: 0, from: '', to: '', custom: false };
    F.sheet(`<div class="row" style="margin-bottom:12px"><div class="avatar">${F.esc(F.initials(e.name))}</div>
        <div style="flex:1"><h3 style="margin:0">${F.esc(e.name)}</h3><div class="muted small"><span class="num">${F.esc(e.national_id || e.phone || '')}</span> · ${F.T('الدوام')} <span class="num">${F.esc(F.fmtHM(e.shift_start))} – ${F.esc(F.fmtHM(e.shift_end))}</span></div></div></div>
      <div class="chips" id="hsYears">
        <button class="chip" data-y="${thisYear}">${F.T('السنة الحالية')} <b class="num">${thisYear}</b></button>
        <button class="chip" data-y="${thisYear - 1}">${F.T('السنة الماضية')} <b class="num">${thisYear - 1}</b></button>
        <button class="chip" data-y="custom">${F.T('من تاريخ إلى تاريخ')}</button>
      </div>
      <div id="hsMonthWrap" style="margin-top:10px"><select class="input" id="hsMonth" aria-label="${F.T('الشهر')}"></select></div>
      <div id="hsCustom" class="grid-2" style="margin-top:10px" hidden>
        <label class="field" style="margin:0"><span>${F.T('من')}</span><input class="input" type="date" id="hsFrom"></label>
        <label class="field" style="margin:0"><span>${F.T('إلى')}</span><input class="input" type="date" id="hsTo" max="${today}"></label>
      </div>
      <div id="hsBody" style="margin-top:14px"><div class="skel" style="height:90px"></div></div>
      <div class="grid-2" style="margin-top:12px">
        <button class="btn ghost" id="hsXlsx">${F.ICONS.download || '⬇'} ${F.T('تصدير إكسل')}</button>
        <button class="btn ghost" data-close>${F.T('إغلاق')}</button>
      </div>`, (el) => {
      let last = null; // { days, sum, from, to }
      const monthSel = $('#hsMonth', el);
      function fillMonths() {
        const maxM = v.year === thisYear ? Number(today.slice(5, 7)) : 12;
        monthSel.innerHTML = `<option value="0">${F.T('كل الأشهر')}</option>` +
          Array.from({ length: maxM }, (_, i) => `<option value="${i + 1}" ${v.month === i + 1 ? 'selected' : ''}>${monthName(v.year, i + 1)} ${v.year}</option>`).join('');
        monthSel.value = String(v.month);
      }
      function range() {
        if (v.custom) return v.from && v.to ? [v.from, v.to < today ? v.to : today] : null;
        const from = v.month ? `${v.year}-${String(v.month).padStart(2, '0')}-01` : `${v.year}-01-01`;
        let to = v.month ? lastDay(v.year, v.month) : `${v.year}-12-31`;
        if (to > today) to = today;
        return from > today ? null : [from, to];
      }
      async function load() {
        el.querySelectorAll('#hsYears .chip').forEach((c) => c.classList.toggle('active', v.custom ? c.dataset.y === 'custom' : Number(c.dataset.y) === v.year));
        $('#hsMonthWrap', el).hidden = v.custom; $('#hsCustom', el).hidden = !v.custom;
        const body = $('#hsBody', el);
        const r = range();
        if (!r) { body.innerHTML = `<div class="card empty" style="box-shadow:none">${F.T('اختر الفترة')}</div>`; return; }
        body.innerHTML = '<div class="skel" style="height:90px"></div>';
        try {
          const recs = await call('alfikr_admin_attendance', { p_from: r[0], p_to: r[1], p_employee: e.id });
          const byDate = new Map(recs.map((x) => [x.work_date, x]));
          const st = state.list.settings, grace = Number(st.grace_minutes) || 0, weekend = new Set(st.weekend_days || []);
          const joined = e.created_at ? new Intl.DateTimeFormat('en-CA', { timeZone: state.tz }).format(new Date(e.created_at)) : r[0];
          const days = [];
          for (let d = r[0]; d <= r[1]; d = F.addDays(d, 1)) {
            const rec = byDate.get(d);
            const off = weekend.has(new Date(d + 'T12:00:00Z').getUTCDay());
            if (rec && rec.check_in) {
              const late = off || rec.status === 'present' ? 0 : lateOf(rec.check_in, e.shift_start, grace);
              days.push({ d, kind: off ? 'offwork' : late ? 'late' : 'present', rec, late, worked: Number(rec.worked_minutes || 0) });
            } else if (!off && d >= joined && d < today) days.push({ d, kind: 'absent' });
            else if (off && d >= joined) days.push({ d, kind: 'off' });
          }
          const sum = { present: 0, absent: 0, off: 0, lateDays: 0, late: 0, worked: 0 };
          days.forEach((x) => { if (x.kind === 'absent') sum.absent++; else if (x.kind === 'off') sum.off++; else { sum.present++; sum.worked += x.worked; if (x.late) { sum.lateDays++; sum.late += x.late; } } });
          last = { days, sum, from: r[0], to: r[1] };
          const tiles = `<div class="hs-tiles">
            <div><b class="num">${sum.present}</b><span>${F.T('أيام الحضور')}</span></div>
            <div class="bad"><b class="num">${sum.absent}</b><span>${F.T('أيام الغياب')}</span></div>
            <div class="warn"><b class="num">${hm(sum.late)}</b><span>${F.T('ساعات التأخير')} · <span class="num">${sum.lateDays}</span> ${F.T('يوم')}</span></div>
            <div><b class="num">${hm(sum.worked)}</b><span>${F.T('ساعات العمل')}</span></div></div>`;
          if (!v.custom && !v.month) {
            // year → one row per month; tap a month for its days
            const maxM = v.year === thisYear ? Number(today.slice(5, 7)) : 12;
            const rows = Array.from({ length: maxM }, (_, i) => {
              const m = i + 1, key = `${v.year}-${String(m).padStart(2, '0')}`;
              const md = days.filter((x) => x.d.startsWith(key));
              const p = md.filter((x) => x.rec).length, o = md.filter((x) => x.kind === 'off').length, a = md.filter((x) => x.kind === 'absent').length;
              const lt = md.reduce((t, x) => t + (x.late || 0), 0), wk = md.reduce((t, x) => t + (x.worked || 0), 0);
              return `<tr data-m="${m}"><td>${monthName(v.year, m)}</td><td class="num">${p}</td><td class="num ${a ? 'txt-bad' : ''}">${a}</td><td class="num">${o}</td><td class="num ${lt ? 'txt-warn' : ''}">${hm(lt)}</td><td class="num">${hm(wk)}</td></tr>`;
            }).reverse().join('');
            body.innerHTML = tiles + `<div class="hs-table-wrap"><table class="hs-table"><thead><tr><th>${F.T('الشهر')}</th><th>${F.T('حضور')}</th><th>${F.T('غياب')}</th><th>${F.T('إجازة')}</th><th>${F.T('تأخير')}</th><th>${F.T('ساعات')}</th></tr></thead><tbody>${rows}</tbody></table></div>
              <p class="tiny muted center" style="margin:8px 0 0">${F.T('اضغط على شهر لعرض أيامه')}</p>`;
            body.querySelectorAll('tr[data-m]').forEach((tr) => tr.onclick = () => { v.month = Number(tr.dataset.m); fillMonths(); load(); });
          } else {
            const label = { present: F.T('في الوقت'), late: F.T('متأخر'), absent: F.T('غائب'), offwork: F.T('عمل في عطلة'), off: F.T('إجازة أسبوعية') };
            const list = days.slice().reverse().map((x) => `<div class="item hs-day ${x.kind}">
              <div class="hs-date"><b class="num">${Number(x.d.slice(8))}</b><span>${new Date(x.d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'short', timeZone: 'UTC' })}</span></div>
              <div class="meta"><div class="t">${x.rec ? `<span class="num">${F.fmtTime(x.rec.check_in, state.tz)}</span> ← <span class="num">${x.rec.check_out && !x.rec.last_in ? F.fmtTime(x.rec.check_out, state.tz) : '—'}</span>` : F.T(x.kind === 'off' ? 'إجازة أسبوعية' : 'لم يسجّل حضوراً')}</div>
                <div class="s">${x.rec ? `${F.T('مدة العمل')} <span class="num">${hm(x.worked)}</span>${x.late ? ` · ${F.T('تأخير')} <span class="num">${hm(x.late)}</span>` : ''}${x.rec.in_site ? ' · ' + F.esc(x.rec.in_site) : ''}` : ''}</div></div>
              <span class="pill ${x.kind === 'absent' ? 'bad' : x.kind === 'late' ? 'warn' : x.kind === 'off' ? 'mute' : 'ok'}">${x.kind === 'off' ? F.T('إجازة') : label[x.kind]}</span></div>`).join('');
            body.innerHTML = tiles + (days.length ? `<div class="list" style="margin-top:12px">${list}</div>` : `<div class="card empty" style="box-shadow:none">${F.T('لا توجد أيام عمل في هذه الفترة')}</div>`);
          }
        } catch (err) { body.innerHTML = `<div class="card empty" style="box-shadow:none">${F.esc(F.errorText(err))}</div>`; }
      }
      el.querySelectorAll('#hsYears .chip').forEach((c) => c.onclick = () => {
        if (c.dataset.y === 'custom') { v.custom = true; if (!v.from) { v.from = today.slice(0, 8) + '01'; v.to = today; $('#hsFrom', el).value = v.from; $('#hsTo', el).value = v.to; } }
        else { v.custom = false; v.year = Number(c.dataset.y); v.month = 0; fillMonths(); }
        load();
      });
      monthSel.onchange = () => { v.month = Number(monthSel.value); load(); };
      $('#hsFrom', el).onchange = (ev) => { v.from = ev.target.value; load(); };
      $('#hsTo', el).onchange = (ev) => { v.to = ev.target.value; load(); };
      $('#hsXlsx', el).onclick = () => {
        if (!last) return;
        const X = window.FikrXlsx, rtl = F.lang !== 'en';
        const label = { present: 'في الوقت', late: 'متأخر', absent: 'غائب', offwork: 'عمل في عطلة', off: 'إجازة أسبوعية' };
        const rows = last.days.map((x) => [x.d, new Date(x.d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'long', timeZone: 'UTC' }),
          F.T(label[x.kind]), x.rec ? F.fmtTime(x.rec.check_in, state.tz) : '', x.rec && x.rec.check_out && !x.rec.last_in ? F.fmtTime(x.rec.check_out, state.tz) : '',
          x.rec ? hm(x.worked) : '', x.late ? hm(x.late) : '', x.rec ? (x.rec.in_site || '') : '']);
        rows.push([], X.totalRow([F.T('الإجمالي'), '', `${F.T('حضور')} ${last.sum.present} · ${F.T('غياب')} ${last.sum.absent} · ${F.T('إجازة')} ${last.sum.off}`, '', '', hm(last.sum.worked), hm(last.sum.late), '']));
        X.download(`attendance_${(e.national_id || e.code || 'employee')}_${last.from}_${last.to}.xlsx`, [{ name: F.T('سجل الدوام'), rtl, rows,
          headers: ['التاريخ', 'اليوم', 'الحالة', 'الحضور', 'الانصراف', 'مدة العمل (س:د)', 'التأخير (س:د)', 'الموقع'].map(F.T), widths: [13, 13, 28, 12, 12, 18, 16, 26] }]);
      };
      fillMonths();
      load();
    });
  }

  /* ───────── VIOLATIONS: every month, day by day and in total ───────── */
  function violationsSheet() {
    const today = F.todayISO(state.tz), months = [];
    for (let d = today.slice(0, 8) + '01', i = 0; i < 12; i++, d = F.addDays(d, -1).slice(0, 8) + '01') months.push(d.slice(0, 7));
    const v = { month: months[0], tol: Number(state.list.settings.grace_minutes) || 0, kind: 'all', open: null, data: null };
    const tols = Array.from(new Set([0, 5, 10, 15, 30, v.tol])).sort((a, b) => a - b);
    const monthLabel = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString(F.LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    F.sheet(`<h3 style="margin:0 0 4px">حصر المخالفات الشهري</h3>
      <p class="tiny muted" style="margin:0 0 12px">التأخير، وبداية الدوام قبل موعده، ونهايته بعد موعده، والبصمة من السكن أو من داخل السيارة</p>
      <div class="form-row">
        <label class="field"><span>الشهر</span><select class="input" id="vMonth">${months.map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('')}</select></label>
        <label class="field"><span>السماحية</span><select class="input" id="vTol">${tols.map((t) => `<option value="${t}" ${t === v.tol ? 'selected' : ''}>${t ? `${t} ${F.T('دقيقة')}` : F.T('بدون سماحية')}</option>`).join('')}</select></label>
      </div>
      <div class="report-btns two"><button class="btn ghost" id="vXlsx">${F.ICONS.download} تصدير Excel</button><button class="btn ghost" id="vPrint">${F.ICONS.printer} طباعة المحصور</button></div>
      <div id="vParts" class="viol-print" hidden><p class="tiny muted">يطبع النوع المختار فقط: <b id="vPicked"></b></p>
        <div class="chips"><button class="chip" data-part="total">الإجمالي الشهري</button><button class="chip" data-part="daily">الحصر اليومي</button><button class="chip" data-part="both">الاثنين معاً</button></div></div>
      <div id="vBody" style="margin-top:12px"></div>
      <button class="btn ghost block" data-close style="margin-top:14px">إغلاق</button>`, (el) => {
      const body = $('#vBody', el), R = A.reports;
      let seq = 0;
      async function load() {
        const n = ++seq;
        v.data = null; body.innerHTML = '<div class="skel" style="height:120px"></div>';
        try {
          const punches = await R.monthPunches(v.month);
          if (n !== seq) return;
          v.punches = punches; compute();
        } catch (e) { if (n === seq) body.innerHTML = `<div class="card empty" style="box-shadow:none">${F.esc(F.errorText(e))}</div>`; }
      }
      const compute = () => { v.data = R.violations(v.punches, v.month, v.tol); draw(); };
      function draw() {
        const d = v.data, K = R.VIOLATIONS;
        const people = d.people.filter((p) => v.kind === 'all' || p.n[v.kind]).sort((a, b) => (v.kind === 'all' ? b.total - a.total : b.n[v.kind] - a.n[v.kind]) || String(a.e.name).localeCompare(String(b.e.name), 'ar'));
        const chips = [['all', 'الكل', d.people.reduce((t, p) => t + p.total, 0)]].concat(K.map((k) => [k.id, k.label, d.people.reduce((t, p) => t + p.n[k.id], 0)]));
        body.innerHTML = `<div class="chips">${chips.map(([id, l, c]) => `<button class="chip ${v.kind === id ? 'active' : ''}" data-k="${id}">${l}<b>${c}</b></button>`).join('')}</div>
          <p class="tiny muted" style="margin:10px 4px">الموظفون المخالفون: <b class="num">${people.length}</b></p>
          ${people.length ? `<div class="list">${people.map((p) => `<div class="item tap" style="animation:none" data-emp="${p.e.id}"><div class="avatar sq">${F.esc(F.initials(p.e.name))}</div>
              <div class="meta"><div class="t">${F.esc(p.e.name)}</div>
                <div class="flags">${K.filter((k) => p.n[k.id]).map((k) => `<span class="flag ${k.red ? 'house' : ''}"><span>${k.label}</span> <b class="num">${p.n[k.id]}</b>${p.mins[k.id] ? ` · <span class="num">${hm(p.mins[k.id])}</span>` : ''}</span>`).join('')}</div></div>
              <div class="day-total"><b class="num">${v.kind === 'all' ? p.total : p.n[v.kind]}</b><span class="tiny muted">مخالفة</span></div></div>
            ${v.open === p.e.id ? `<div class="viol-days">${p.days.filter((x) => v.kind === 'all' || x[v.kind]).map((x) => `<div><b>${F.fmtDate(x.d)}</b><span>${R.violationText(x, v.kind)}</span></div>`).join('')}
                <button type="button" class="btn ghost sm" data-print-emp="${p.e.id}">${F.ICONS.printer} طباعة حصر هذا الموظف</button></div>` : ''}`).join('')}</div>`
            : '<div class="card empty" style="box-shadow:none"><div class="ico">✅</div>لا توجد مخالفات في هذا الشهر</div>'}`;
        $('#vPicked', el).textContent = F.T((chips.find((c) => c[0] === v.kind) || chips[0])[1]);
        body.querySelectorAll('[data-print-emp]').forEach((b) => b.onclick = () => R.printViolations(v.data, { kind: v.kind, emp: b.dataset.printEmp }));
        body.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => { v.kind = b.dataset.k; draw(); });
        body.querySelectorAll('[data-emp]').forEach((b) => b.onclick = () => { v.open = v.open === b.dataset.emp ? null : b.dataset.emp; draw(); });
      }
      $('#vMonth', el).onchange = (ev) => { v.month = ev.target.value; v.open = null; load(); };
      $('#vTol', el).onchange = (ev) => { v.tol = Number(ev.target.value); if (v.punches) compute(); };
      $('#vXlsx', el).onclick = () => { if (v.data) R.exportViolations(v.data); };
      $('#vPrint', el).onclick = () => { const box = $('#vParts', el); box.hidden = !box.hidden; };
      el.querySelectorAll('[data-part]').forEach((b) => b.onclick = () => { if (v.data) R.printViolations(v.data, { kind: v.kind, part: b.dataset.part }); });
      load();
    });
  }

  /* ───────── SMS reminders (Taqnyat) ───────── */
  const smsReady = () => !!(state.list && state.list.settings.sms_configured && state.list.settings.sms_sender);
  const hmMin = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  // The exact text the server sends (shown as a preview before sending).
  function reminderPreview(r) {
    const day = new Date((state.date || F.todayISO(state.tz)) + 'T12:00:00Z').toLocaleDateString('ar-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `السلام عليكم ${r.name}،\nنذكّرك بتسجيل بصمة الحضور اليوم (${day})، فدوامك يبدأ الساعة ${F.fmtHM(r.shift_start, true)}.\nنرجو التسجيل أو إفادتنا إن كان لديك عذر.\n— ${state.company || 'الفكر الصاعد'}`;
  }
  function smsReminderSheet(people) {
    const one = people.length === 1;
    const again = one && state.reminded && state.reminded.has(people[0].id);
    F.sheet(`<h3 style="margin-top:0">${one ? 'إرسال تذكير SMS' : `إرسال تذكير SMS إلى ${people.length} موظف`}</h3>
      <p class="muted small" style="margin-top:-4px">${one ? F.esc(people[0].name) + ' · <span class="num">' + F.esc(people[0].phone || '') + '</span>' : 'الغائبون الذين بدأ دوامهم ولم يُذكَّروا اليوم'}</p>
      ${again ? '<div class="notice warn" style="margin-bottom:10px">تم إرسال تذكير لهذا الموظف اليوم. الإرسال مرة أخرى يُحسب من رصيدك.</div>' : ''}
      <div class="sms-preview">${F.esc(reminderPreview(people[0])).replace(/\n/g, '<br>')}</div>
      ${one ? '' : `<div class="list" style="margin-top:10px;max-height:180px;overflow:auto">${people.map((r) => `<div class="item"><div class="meta"><div class="t">${F.esc(r.name)}</div><div class="s num">${F.esc(r.phone)} · ${F.esc(F.fmtHM(r.shift_start))}</div></div></div>`).join('')}</div>`}
      <button class="btn block" id="smsGo" style="margin-top:14px">${F.ICONS.mail} إرسال</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      $('#smsGo', el).onclick = async (ev) => {
        const b = ev.currentTarget; F.busy(b, true);
        try {
          const r = await call('alfikr_admin_send_reminders', { p_employee_ids: people.map((x) => x.id), p_force: again });
          state.reminded = state.reminded || new Set();
          r.sent.forEach((x) => state.reminded.add(x.id));
          close();
          const parts = [`تم الإرسال: ${r.sent.length}`];
          const why = { checked_in: 'سجّل حضوره', no_phone: 'بلا جوال', already_reminded: 'ذُكّر اليوم', inactive: 'موقوف' };
          if (r.skipped.length) parts.push(`تم التخطي: ${r.skipped.length} (${Array.from(new Set(r.skipped.map((x) => why[x.reason] || x.reason))).join('، ')})`);
          if (r.failed.length) parts.push(`فشل: ${r.failed.length} — ${F.esc(r.failed[0].error || '')}`);
          F.toast(parts.join(' · '), r.failed.length ? 'bad' : 'ok');
          renderToday(true);
        } catch (e) { fail(e); F.busy(b, false); }
      };
    });
  }
  // Settings → SMS: Taqnyat API token (write-only), sender name, balance, test message.
  async function smsSettingsSheet() {
    const st = state.list.settings;
    F.sheet(`<h3 style="margin-top:0">الرسائل النصية — تقنيات</h3>
      <p class="muted small" style="margin-top:-4px">لإرسال تذكير الحضور برسالة SMS من حسابك في تقنيات.</p>
      <div id="smsStatus" class="notice ${st.sms_configured ? 'info' : 'warn'}" style="margin-bottom:12px">${st.sms_configured ? 'جارٍ التحقق من الحساب…' : 'لم يُضف مفتاح تقنيات بعد'}</div>
      <label class="field"><span>مفتاح API (Bearer Token)</span>
        <input class="input ltr" id="smsTok" type="password" autocomplete="off" spellcheck="false" placeholder="${st.sms_configured ? '•••••• محفوظ — الصق مفتاحاً جديداً لتغييره' : 'من لوحة تقنيات: المطورون ← التطبيقات'}"></label>
      <label class="field"><span>اسم المرسل</span>
        <input class="input ltr" id="smsSender" list="smsSenders" value="${F.esc(st.sms_sender || '')}" placeholder="اسم المرسل المعتمد في تقنيات"><datalist id="smsSenders"></datalist></label>
      <button class="btn block" id="smsSave">حفظ</button>
      <div class="row" style="margin-top:12px;gap:8px"><input class="input ltr" id="smsTestNo" inputmode="tel" placeholder="05xxxxxxxx"><button class="btn ghost" id="smsTest" style="flex:none">رسالة تجريبية</button></div>
      <p class="tiny muted" style="margin:12px 0 0">المفتاح يُحفظ مشفّراً في الخادم ولا يظهر مرة أخرى. لا ترسله في المحادثات.</p>
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, (el) => {
      async function refreshStatus() {
        const box = $('#smsStatus', el);
        if (!state.list.settings.sms_configured) return;
        try {
          const r = await call('alfikr_admin_sms_status');
          $('#smsSenders', el).innerHTML = r.senders.map((x) => `<option value="${F.esc(x.name)}">${F.esc(x.status)} · ${F.esc(x.destination || '')}</option>`).join('');
          if (!$('#smsSender', el).value && r.senders.length) $('#smsSender', el).value = (r.senders.find((x) => x.status === 'active') || r.senders[0]).name;
          box.className = 'notice ok';
          box.innerHTML = `✓ الحساب متصل${r.balance ? ` · الرصيد <b class="num">${F.esc(r.balance.amount)} ${F.esc(r.balance.currency || '')}</b>` : ''}${r.senders.length ? ` · أسماء المرسل: ${r.senders.map((x) => F.esc(x.name) + (x.status === 'active' ? '' : ' (' + F.esc(x.status) + ')')).join('، ')}` : ' · لا توجد أسماء مرسل مفعّلة بعد'}`;
        } catch (e) { box.className = 'notice warn'; box.textContent = F.errorText(e); }
      }
      refreshStatus();
      $('#smsSave', el).onclick = async (ev) => {
        const b = ev.currentTarget; F.busy(b, true);
        try {
          const args = { p_sender: $('#smsSender', el).value.trim() };
          const tok = $('#smsTok', el).value.trim();
          if (tok) args.p_sms_token = tok;
          const r = await call('alfikr_admin_save_sms', args);
          state.list.settings.sms_configured = r.sms_configured; state.list.settings.sms_sender = r.sms_sender;
          $('#smsTok', el).value = '';
          F.toast('تم الحفظ', 'ok');
          refreshStatus();
        } catch (e) { fail(e); } finally { F.busy(b, false); }
      };
      $('#smsTest', el).onclick = async (ev) => {
        const b = ev.currentTarget; F.busy(b, true);
        try { await call('alfikr_admin_sms_test', { p_phone: $('#smsTestNo', el).value }); F.toast('تم إرسال الرسالة التجريبية', 'ok'); }
        catch (e) { fail(e); } finally { F.busy(b, false); }
      };
    });
  }

  /* ───────── SETTINGS ───────── */
  async function loadSettings(force) {
    try { await ensureList(force === true); if (state.tab === 'settings') renderSettings(); } catch (e) { fail(e); }
  }
  // Day names, Sunday (0) … Saturday (6), in the current language.
  const dayName = (i, style) => new Date(Date.UTC(2024, 0, 7 + i)).toLocaleDateString(F.LOCALE, { weekday: style || 'long', timeZone: 'UTC' });
  const housingRow = (h) => `<div class="form-row house-row">
      <label class="field"><span>اسم السكن</span><input class="input" data-h="name" maxlength="60" placeholder="سكن مكة" value="${F.esc((h && h.name) || '')}"></label>
      <label class="field"><span>الإحداثيات</span><input class="input ltr num" data-h="pos" inputmode="decimal" placeholder="21.457132, 39.806806" value="${h ? `${h.lat}, ${h.lng}` : ''}"></label>
      <button type="button" class="icon-btn" data-h-del aria-label="حذف" title="حذف">${F.ICONS.trash}</button></div>`;
  // Reads the housing rows; throws a message for a row that is half filled or has bad coordinates.
  function readHousing() {
    return Array.from(document.querySelectorAll('#housing .house-row')).map((row) => {
      const name = $('[data-h=name]', row).value.trim();
      const pos = $('[data-h=pos]', row).value.trim();
      if (!name && !pos) return null;
      const m = pos.match(/(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)/);
      if (!name || !m) throw new Error(F.T('اكتب اسم السكن وإحداثياته بالشكل: 21.457132, 39.806806'));
      return { name, lat: Number(m[1]), lng: Number(m[2]) };
    }).filter(Boolean);
  }
  function renderSettings() {
    const s = state.list.settings;
    const tzs = TIMEZONES.includes(s.timezone) ? TIMEZONES : [s.timezone].concat(TIMEZONES);
    const empUrl = location.href.replace(/admin\.html.*$/, '');
    const weekend = new Set(s.weekend_days || []);
    view(hero('الإعدادات', 'إعدادات المنشأة والحساب') + `
      <div class="page">
        <form class="card lift" id="setForm" novalidate>
          <h3>بيانات المنشأة</h3>
          <label class="field"><span>اسم المنشأة</span><input class="input" name="company_name" value="${F.esc(s.company_name)}"></label>
          <div class="form-row">
            <label class="field"><span>هاتف المنشأة</span><input class="input ltr" type="tel" inputmode="tel" name="company_phone" value="${F.esc(s.company_phone || '')}"></label>
            <label class="field"><span>رقم جوال المدير العام</span><input class="input ltr" type="tel" inputmode="tel" name="gm_phone" value="${F.esc(s.gm_phone || '')}" placeholder="05xxxxxxxx"></label>
          </div>
          <label class="field"><span>إيميل الشركة</span><input class="input ltr" type="email" name="company_email" autocapitalize="none" spellcheck="false" value="${F.esc(s.company_email || '')}" placeholder="info@example.com"></label>
          <p class="tiny muted" style="margin:-6px 0 14px">تصل رموز استرداد كلمة المرور إلى إيميل الشركة، وتغييره يتطلب كلمة المرور. يظهر الاسم والهاتف والإيميل وجوال المدير العام في الكشوف المطبوعة.</p>
          <h3 style="margin-top:18px">الدوام</h3>
          <div class="form-row">
            <label class="field"><span>المنطقة الزمنية</span><select class="input" name="timezone">${tzs.map((t) => `<option ${t === s.timezone ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label class="field"><span>مهلة التأخير (دقائق)</span><input class="input ltr" type="number" min="0" max="240" name="grace_minutes" value="${s.grace_minutes}"></label>
          </div>
          <div class="field"><span>أيام العطلة الأسبوعية</span>
            <div class="chips days" id="weekend">${[0, 1, 2, 3, 4, 5, 6].map((d) => `<button type="button" class="chip ${weekend.has(d) ? 'active' : ''}" data-day="${d}">${dayName(d)}</button>`).join('')}</div></div>
          <p class="tiny muted" style="margin:-6px 0 14px">لا تُحسب أيام العطلة غياباً في ملخص الرواتب.</p>
          <h3 style="margin-top:18px">🏠 سكن الموظفين</h3>
          <p class="tiny muted" style="margin:-4px 0 10px">أي بصمة (صورة حضور أو انصراف) على بعد <span class="num">${s.housing_radius_m || 100}</span> متر أو أقل من السكن تظهر لك باللون الأحمر. الصق الإحداثيات من خرائط Google، مثال: <span class="num">21.457132, 39.806806</span></p>
          <div id="housing">${(s.housing || []).map(housingRow).join('')}</div>
          <button type="button" class="btn ghost block" id="addHousing" style="margin:4px 0 14px">+ إضافة سكن</button>
          <h3 style="margin-top:18px">حساب المسؤول</h3>
          <label class="field"><span>اسم مستخدم لوحة التحكم</span><input class="input ltr" name="admin_username" autocapitalize="none" spellcheck="false" value="${F.esc(s.admin_username || '')}"></label>
          <button class="btn block" id="setSave" type="submit">حفظ الإعدادات</button>
        </form>

        <div class="card">
          <h3>الأمان</h3>
          <div class="sec-row"><div><div class="bold">كلمة المرور</div><div class="tiny muted">تغييرها يتطلب كلمة المرور الحالية</div></div>
            <button class="btn sm ghost" id="chgPwd">${F.ICONS.key} تغيير</button></div>
          <div class="sec-row"><div><div class="bold">الاسترداد عبر الإيميل ${s.company_email ? '<span class="pill ok">مفعّل</span>' : '<span class="pill warn">غير مفعّل</span>'}</div>
            <div class="tiny muted">${s.company_email ? `<span>يصل رمز الاسترداد إلى</span> <span class="num">${F.esc(s.company_email)}</span>` : '<span>أضف إيميل الشركة ليصلك رمز الاسترداد عند نسيان كلمة المرور</span>'}</div></div>
            ${s.company_email ? `<button class="btn sm ghost" id="testMail">${F.ICONS.mail} رسالة تجريبية</button>` : ''}</div>
          <div class="sec-row"><div><div class="bold">الرمز الاحتياطي ${s.has_recovery_code ? '<span class="pill ok">مفعّل</span>' : '<span class="pill mute">اختياري</span>'}</div>
            <div class="tiny muted">رمز تحفظه عندك، يعيد لك الدخول إذا لم يصلك الإيميل</div></div>
            <button class="btn sm ghost" id="newCode">${s.has_recovery_code ? 'رمز جديد' : 'إنشاء الرمز'}</button></div>
          <div class="sec-row"><div><div class="bold">الرسائل النصية (تقنيات) ${s.sms_configured ? '<span class="pill ok">مفعّلة</span>' : '<span class="pill mute">غير مفعّلة</span>'}</div>
            <div class="tiny muted">تذكير الموظفين بتسجيل الحضور برسالة SMS</div></div>
            <button class="btn sm ghost" id="smsSetup">إعداد</button></div>
          <div class="sec-row"><div><div class="bold">الأجهزة المسجّلة</div>
            <div class="tiny muted">${s.company_email ? 'يصلك إيميل عند كل تسجيل دخول. ' : ''}راجع الأجهزة الداخلة إلى لوحة التحكم وأخرج أي جهاز</div></div>
            <button class="btn sm ghost" id="devices">عرض</button></div>
        </div>

        <div class="card">
          <div class="sec-row" style="border:0;padding:0"><div><h3 style="margin:0">مشاكل الموقع لدى الموظفين</h3>
            <div class="tiny muted">عندما يفشل تحديد الموقع على جوال موظف، يظهر هنا السبب ونوع الجهاز</div></div>
            <button class="btn sm ghost" id="geoLogs">عرض</button></div>
        </div>

        <div class="card">
          <div class="row between"><div><h3 style="margin:0">اللغة</h3><div class="muted small">اختر لغة التطبيق</div></div>${F.langSwitch('lg')}</div>
        </div>
        <div class="card">
          <h3>رابط الموظفين</h3>
          <p class="muted small" style="margin-top:-4px">شارك هذا الرابط مع موظفيك لتسجيل الحضور من جوالاتهم</p>
          <div class="row"><input class="input ltr small" readonly value="${F.esc(empUrl)}" id="empUrl"><button class="btn sm" id="copyUrl">نسخ</button></div>
        </div>
        <button class="btn soft-danger block" id="logoutBtn" style="margin-top:16px">${F.ICONS.logout} تسجيل الخروج</button>
      </div>`);
    bindRefresh(() => loadSettings(true));
    document.querySelectorAll('#weekend .chip').forEach((c) => c.onclick = () => c.classList.toggle('active'));
    $('#copyUrl').onclick = async () => {
      try { await navigator.clipboard.writeText(empUrl); } catch (e) { $('#empUrl').select(); document.execCommand('copy'); }
      F.toast('تم نسخ الرابط', 'ok');
    };
    $('#logoutBtn').onclick = () => logout();
    $('#chgPwd').onclick = changePasswordSheet;
    $('#newCode').onclick = recoveryCodeSheet;
    $('#devices').onclick = devicesSheet;
    $('#smsSetup').onclick = smsSettingsSheet;
    $('#geoLogs').onclick = geoLogsSheet;
    const tm = $('#testMail');
    if (tm) tm.onclick = async () => {
      F.busy(tm, true);
      try {
        const r = await call('alfikr_admin_test_email');
        if (r.delivery === 'stored_locally') F.toast('إرسال الإيميلات غير مفعّل في ForgeBase بعد، فالرسالة محفوظة محلياً ولم تُرسل', 'bad');
        else F.toast('تم إرسال رسالة تجريبية، تحقق من صندوق الوارد', 'ok');
      } catch (e) { fail(e); } finally { F.busy(tm, false); }
    };
    const bindHousing = () => document.querySelectorAll('[data-h-del]').forEach((b) => b.onclick = () => b.closest('.house-row').remove());
    bindHousing();
    $('#addHousing').onclick = () => { $('#housing').insertAdjacentHTML('beforeend', housingRow(null)); bindHousing(); $('#housing .house-row:last-child [data-h=name]').focus(); };
    $('#setForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const p = Object.fromEntries(new FormData(ev.target).entries());
      p.admin_username = p.admin_username.trim();
      p.company_email = p.company_email.trim();
      p.weekend_days = Array.from(document.querySelectorAll('#weekend .chip.active')).map((c) => Number(c.dataset.day));
      try { p.housing = readHousing(); } catch (e) { return F.toast(e.message, 'bad'); }
      const emailChanged = p.company_email !== (s.company_email || '');
      const save = async (btn, currentPassword) => {
        if (currentPassword) p.current_password = currentPassword;
        await call('alfikr_admin_save_settings', { p });
        F.store.set(USER_KEY, p.admin_username);
        state.overview = null;
        await ensureList(true);
        if (state.tab === 'settings') renderSettings();
        F.toast('تم حفظ الإعدادات', 'ok'); // after the reload, so nothing typed meanwhile is lost
      };
      if (emailChanged) return confirmPasswordSheet('تأكيد تغيير إيميل الشركة', 'إيميل الشركة يستقبل رموز استرداد كلمة المرور، لذلك نحتاج كلمة المرور الحالية لتغييره.', (pw) => save(null, pw));
      const btn = $('#setSave');
      F.busy(btn, true);
      try { await save(btn); } catch (e) { fail(e); } finally { F.busy(btn, false); }
    };
  }
  // Asks for the current password, then runs `action(password)`.
  function confirmPasswordSheet(title, text, action) {
    F.sheet(`<h3>${title}</h3><p class="muted small" style="margin-top:-8px">${text}</p>
      <label class="field"><span>كلمة المرور الحالية</span>${pwdField('cfPw', 'autocomplete="current-password"')}</label>
      <button class="btn block" id="cfGo">تأكيد وحفظ</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      setTimeout(() => $('#cfPw', el).focus(), 150);
      $('#cfGo', el).onclick = async (ev) => {
        const pw = $('#cfPw', el).value;
        if (!pw) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try { await action(pw); close(); } catch (e) { fail(e); F.busy(btn, false); }
      };
    });
  }
  function changePasswordSheet() {
    F.sheet(`<h3>تغيير كلمة المرور</h3>
      <label class="field"><span>كلمة المرور الحالية</span>${pwdField('cpCur', 'autocomplete="current-password"')}</label>
      <label class="field"><span>كلمة المرور الجديدة (6 أحرف على الأقل)</span>${pwdField('cpNew', 'autocomplete="new-password"')}</label>
      <label class="field"><span>تأكيد كلمة المرور الجديدة</span>${pwdField('cpNew2', 'autocomplete="new-password"')}</label>
      <p class="tiny muted" style="margin-top:-6px">سيتم تسجيل الخروج من الأجهزة الأخرى.</p>
      <button class="btn block" id="cpSave">حفظ كلمة المرور الجديدة</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      $('#cpSave', el).onclick = async (ev) => {
        const cur = $('#cpCur', el).value, pass = $('#cpNew', el).value;
        if (!cur) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        if (pass.length < 6) return F.toast(F.errorText({ code: 'weak_password' }), 'bad');
        if (pass !== $('#cpNew2', el).value) return F.toast('كلمتا المرور غير متطابقتين', 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          await call('alfikr_admin_change_password', { p_current: cur, p_new: pass });
          close();
          F.toast('تم تغيير كلمة المرور', 'ok');
        } catch (e) { fail(e); F.busy(btn, false); }
      };
    });
  }
  function recoveryCodeSheet() {
    const has = state.list.settings.has_recovery_code;
    F.sheet(`<h3>${has ? 'إنشاء رمز احتياطي جديد' : 'إنشاء الرمز الاحتياطي'}</h3>
      <p class="muted small" style="margin-top:-8px"><span>الرمز الاحتياطي يعيد لك الدخول من «نسيت كلمة المرور؟» إذا لم يصلك إيميل الشركة.</span>${has ? ' <span>إنشاء رمز جديد يلغي الرمز السابق.</span>' : ''}</p>
      <label class="field"><span>كلمة المرور الحالية</span>${pwdField('rkCur', 'autocomplete="current-password"')}</label>
      <button class="btn block" id="rkGo">إنشاء الرمز</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`, (el, close) => {
      $('#rkGo', el).onclick = async (ev) => {
        const cur = $('#rkCur', el).value;
        if (!cur) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          const r = await call('alfikr_admin_new_recovery_code', { p_password: cur });
          close();
          state.list.settings.has_recovery_code = true;
          if (state.tab === 'settings') renderSettings();
          setTimeout(() => showRecoveryCode(r.recovery_code, 'استخدمه مع اسم المستخدم من «نسيت كلمة المرور؟» في شاشة الدخول.'), 280);
        } catch (e) { fail(e); F.busy(btn, false); }
      };
    });
  }

  // Shared with admin-reports.js.
  const A = window.FikrAdmin = {
    state, call, fail, ensureList, bucket, workedMs, toDigits, missingOutIds, isWeakGps, isOffDay, dayName, WEAK_GPS_M,
    refreshEmployees: async () => { await ensureList(true); state.overview = null; if (state.tab === 'employees') renderEmployees(); },
    reports: {},
  };

  // Re-draw the current screen in the newly chosen language (from data already loaded).
  window.addEventListener('fikr:lang', () => {
    if (!state.token || $('#app').classList.contains('hidden')) return;
    const r = { today: state.overview && (() => renderToday(true)), employees: state.list && renderEmployees,
      records: state.prints && renderPrints, docs: state.docs && renderDocs, settings: state.list && renderSettings }[state.tab];
    if (r) r(); else go(state.tab);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.token && state.tab === 'today' && state.overview && !document.querySelector('.sheet')) loadToday(true);
  });

  if (state.token) showApp(); else showLogin();
})();
