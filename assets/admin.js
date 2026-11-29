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
    list: null, prints: null, recFrom: null, recTo: null, recEmp: '', recAudit: 'all',
    empQ: '', empDept: '', empStatus: 'all', bulk: false, selected: new Set(), showPins: false, shownPin: null,
    docs: null, docEmp: '', timer: null,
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

  // Forgot password: the username and the one-time recovery code (created in Settings) set a new password.
  function recoverySheet() {
    F.sheet(`<h3>استرجاع كلمة المرور</h3>
      <p class="muted small" style="margin-top:-8px">أدخل رمز الاسترداد الذي حفظته من الإعدادات، ثم اختر كلمة مرور جديدة.</p>
      <label class="field"><span>اسم المستخدم</span><input class="input ltr" id="rcUser" autocapitalize="none" spellcheck="false" value="${F.esc($('#username').value.trim())}"></label>
      <label class="field"><span>رمز الاسترداد</span><input class="input ltr code-input" id="rcCode" placeholder="XXXX-XXXX-XXXX" maxlength="20" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>
      <label class="field"><span>كلمة المرور الجديدة (6 أحرف على الأقل)</span>${pwdField('rcNew', 'autocomplete="new-password"')}</label>
      <label class="field"><span>تأكيد كلمة المرور الجديدة</span>${pwdField('rcNew2', 'autocomplete="new-password"')}</label>
      <button class="btn block" id="rcSave">تغيير كلمة المرور والدخول</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>
      <p class="tiny muted" style="margin:14px 0 0">رمز الاسترداد يُنشأ من الإعدادات ← الأمان بعد تسجيل الدخول. إذا لم يكن لديك رمز، تواصل مع الدعم الفني لإعادة ضبط كلمة المرور.</p>`,
    (el, close) => {
      $('#rcSave', el).onclick = async (ev) => {
        const user = $('#rcUser', el).value.trim(), code = $('#rcCode', el).value.trim();
        const pass = $('#rcNew', el).value, pass2 = $('#rcNew2', el).value;
        if (!user || !code) return F.toast(F.errorText({ code: 'missing_fields' }), 'bad');
        if (pass.length < 6) return F.toast(F.errorText({ code: 'weak_password' }), 'bad');
        if (pass !== pass2) return F.toast('كلمتا المرور غير متطابقتين', 'bad');
        const btn = ev.currentTarget;
        F.busy(btn, true);
        try {
          const r = await F.rpc('alfikr_admin_recover', { p_username: user, p_code: code, p_new_password: pass });
          close();
          $('#username').value = user;
          await signIn(user, pass);
          showRecoveryCode(r.recovery_code, 'تم تغيير كلمة المرور. الرمز الذي استخدمته انتهى، وهذا رمز استرداد جديد:');
        } catch (e) {
          F.busy(btn, false);
          el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
          F.toast(F.errorText(e), 'bad');
        }
      };
    });
  }
  function showRecoveryCode(code, intro) {
    F.sheet(`<div class="confirm-box"><div class="ico" style="background:var(--ok-bg);color:var(--ok)">${F.ICONS.key}</div><h3>رمز الاسترداد</h3>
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
    ({ today: loadToday, employees: loadEmployees, records: loadRecords, docs: loadDocs, settings: loadSettings })[tab]();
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
      if (!state.date) state.date = o.today;
      if (state.tab !== 'today') return; // the admin moved to another tab while this loaded
      renderToday();
      clearInterval(state.timer);
      state.timer = setInterval(async () => {
        if (state.tab !== 'today' || document.hidden || document.querySelector('.sheet')) return;
        try { const o = await call('alfikr_admin_overview', { p_date: state.date }); state.overview = o; if (state.tab === 'today') renderToday(true); } catch (e) {}
      }, 30000);
    } catch (e) { fail(e); }
  }

  function bucket(r) {
    if (!r.check_in) return 'absent';
    if (!r.last_in) return 'out';
    return r.status;
  }
  // WhatsApp reminder for an employee who has not checked in.
  function reminderLink(r) {
    const date = F.fmtDate(state.date, { year: 'numeric' });
    const text = F.lang === 'en'
      ? `Hello ${r.name},\nA reminder to check in today (${date}). Your shift starts at ${r.shift_start}.\nPlease check in, or let us know if you have an excuse.\n— ${state.company}`
      : `السلام عليكم ${r.name}،\nنذكّرك بتسجيل بصمة الحضور اليوم (${date})، فدوامك يبدأ الساعة ${r.shift_start}.\nنرجو التسجيل أو إفادتنا إن كان لديك عذر.\n— ${state.company}`;
    return waLink(r.phone, text);
  }

  function renderToday(quiet) {
    const o = state.overview, rows = o.rows, tz = o.timezone;
    const total = rows.length;
    const present = rows.filter((r) => r.check_in).length;
    const late = rows.filter((r) => r.status === 'late').length;
    const out = rows.filter((r) => r.check_in && !r.last_in).length;
    const absent = total - present;
    const pct = total ? Math.round((present / total) * 100) : 0;
    const C = 2 * Math.PI * 48;
    const isToday = state.date === o.today;
    const counts = { all: total, in: rows.filter((r) => r.last_in).length, late, absent, out };
    const sites = Array.from(new Set(rows.map((r) => (r.in_site || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ar'));
    if (state.siteFilter && !sites.includes(state.siteFilter)) state.siteFilter = '';

    const q = state.q.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      const b = bucket(r);
      if (state.filter === 'in' && !r.last_in) return false;
      if (state.filter === 'late' && r.status !== 'late') return false;
      if (state.filter === 'absent' && b !== 'absent') return false;
      if (state.filter === 'out' && b !== 'out') return false;
      if (!deptMatch(r, state.deptFilter)) return false;
      if (state.siteFilter && (r.in_site || '').trim() !== state.siteFilter) return false;
      return !q || [r.name, r.code, r.national_id, r.phone, r.department, r.in_site].join(' ').toLowerCase().includes(q);
    });

    const maxWeek = Math.max(total, ...o.week.map((w) => w.on_time + w.late), 1);
    const bars = o.week.map((w, i) => {
      const on = (w.on_time / maxWeek) * 100, lt = (w.late / maxWeek) * 100;
      const day = new Date(w.d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'short', timeZone: 'UTC' });
      return `<div class="col ${w.d === state.date ? 'sel' : ''}" data-d="${w.d}" style="cursor:pointer" title="${w.on_time + w.late}">
        <div class="stack"><div class="seg on" style="height:${on}%;animation-delay:${i * 60}ms"></div><div class="seg late" style="height:${lt}%;animation-delay:${i * 60 + 80}ms"></div></div>
        <span class="lbl">${day}</span></div>`;
    }).join('');

    const chips = [['all', 'الكل'], ['in', 'في العمل'], ['late', 'متأخر'], ['absent', 'غائب'], ['out', 'انصرف']]
      .map(([k, l]) => `<button class="chip ${state.filter === k ? 'active' : ''}" data-f="${k}">${l}<b>${counts[k]}</b></button>`).join('');

    const items = filtered.map((r, i) => {
      const b = bucket(r);
      const pill = b === 'out' ? `${F.statusPill(r.status)}` : F.statusPill(b === 'absent' ? 'absent' : r.status);
      const wa = b === 'absent' && isToday ? reminderLink(r) : '';
      return `<div class="item tap" data-id="${r.id}" style="animation-delay:${Math.min(i, 14) * 30}ms">
        ${avatar(r)}
        <div class="meta"><div class="t">${F.esc(r.name)}</div>
          <div class="s">${r.in_site ? '📍 ' + F.esc(r.in_site) : F.esc(r.department || r.national_id || r.phone || '')}</div></div>
        <div class="times">${r.check_in ? `حضور <b class="num">${F.fmtTime(r.check_in, tz)}</b><br>انصراف <b class="num">${r.last_in ? '—' : F.fmtTime(r.check_out, tz)}</b>` : `<span class="num">${r.shift_start}</span>`}</div>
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
            <div class="tile" style="--c:var(--ok)"><div class="k">حاضر</div><div class="v" data-count="${present}">0</div></div>
            <div class="tile" style="--c:var(--warn);animation-delay:60ms"><div class="k">متأخر</div><div class="v" data-count="${late}">0</div></div>
            <div class="tile" style="--c:var(--bad);animation-delay:120ms"><div class="k">غائب</div><div class="v" data-count="${absent}">0</div></div>
            <div class="tile" style="--c:var(--info);animation-delay:180ms"><div class="k">انصرف</div><div class="v" data-count="${out}">0</div></div>
          </div>
        </div>
        <p class="tiny muted center" style="margin:12px 0 0">${dateLabel} · ${total.toLocaleString(F.LOCALE)} موظف نشط${isToday ? ' · يتحدث تلقائياً' : ''}</p>
      </div>

      <div class="card">
        <div class="row between"><h3 style="margin:0">آخر 7 أيام</h3><span class="tiny muted">اضغط على يوم لعرضه</span></div>
        <div class="bars" id="bars">${bars}</div>
        <div class="legend"><span><i style="background:var(--brand)"></i>في الوقت</span><span><i style="background:var(--gold)"></i>متأخر</span></div>
      </div>

      <div class="section-title"><span>الموظفون <span class="tiny muted num">${filtered.length}</span></span>
        <button class="chip" id="printToday">${F.ICONS.printer} طباعة الكشف</button></div>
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
    $('#fDept').onchange = (e) => { state.deptFilter = e.target.value; renderToday(true); };
    $('#fSite').onchange = (e) => { state.siteFilter = e.target.value; renderToday(true); };
    $('#printToday').onclick = () => A.reports.printDaily(filtered);
    liveSearch('q', (v) => { state.q = v; }, () => renderToday(true));
    document.querySelectorAll('[data-stop]').forEach((a) => a.onclick = (ev) => ev.stopPropagation());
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
    return `<div class="proof">
      ${p.photo_url ? `<a class="proof-img" href="${F.esc(p.photo_url)}" target="_blank" rel="noopener"><img src="${F.esc(p.photo_url)}" alt="${p.type === 'in' ? 'صورة الحضور' : 'صورة الانصراف'}" loading="lazy"></a>` : '<div class="proof-img"><span>لا توجد صورة</span></div>'}
      <div class="proof-meta">${typePill(p.type)} <span class="num bold">${F.fmtTime(p.at, tz)}</span>
        ${withDate ? `<div class="tiny muted">${F.fmtDate(p.work_date, { year: 'numeric' })}</div>` : ''}
        ${p.site ? `<div class="tiny">📍 ${F.esc(p.site)}</div>` : ''}
        <div>${mapLink(p.lat, p.lng)}${p.accuracy != null ? ` <span class="tiny muted">±${p.accuracy} م</span>` : ''}</div>
      </div></div>`;
  }

  // Day detail: every print of this employee on the chosen day.
  function dayDetail(r) {
    const wa = !r.check_in ? reminderLink(r) : '';
    F.sheet(`<div class="row" style="margin-bottom:14px">${avatar(r)}
      <div style="flex:1"><h3 style="margin:0">${F.esc(r.name)}</h3><div class="muted small">${F.esc(r.job_title || '')} <span class="code-tag num">${F.esc(r.national_id || r.phone || r.code)}</span></div></div>${F.statusPill(r.check_in ? r.status : 'absent')}</div>
      <div id="dayPrints">${r.check_in ? '<div class="proofs"><div class="skel" style="aspect-ratio:1"></div><div class="skel" style="aspect-ratio:1"></div></div>' : '<div class="card empty" style="box-shadow:none"><div class="ico">🕒</div>لم يسجّل حضوره في هذا اليوم</div>'}</div>
      <div class="card" style="box-shadow:none;margin-top:14px">
        <div class="kv"><span class="k">الدوام</span><span class="v num">${r.shift_start} – ${r.shift_end}</span></div>
        <div class="kv"><span class="k">مدة العمل</span><span class="v">${r.check_in ? F.fmtDuration(workedMs(r)) : '—'}</span></div>
        ${r.phone ? `<div class="kv"><span class="k">الجوال</span><span class="v num">${F.esc(r.phone)}</span></div>` : ''}
      </div>
      ${wa ? `<a class="btn wa block" style="margin-top:14px" target="_blank" rel="noopener" href="${F.esc(wa)}">${F.ICONS.whatsapp} إرسال تذكير واتساب</a>` : ''}
      ${r.attendance_id ? `<button class="btn soft-danger block" id="dayDel" style="margin-top:14px">${F.ICONS.trash} حذف بصمات هذا اليوم</button>` : ''}
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, async (el, close) => {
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
      return !q || [e.name, e.code, e.national_id, e.phone, e.department, e.job_title].join(' ').toLowerCase().includes(q);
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
        <div class="s">🕒 <span class="num">${e.shift_start}–${e.shift_end}</span>${[e.job_title, e.department].filter(Boolean).length ? ' · ' + F.esc([e.job_title, e.department].filter(Boolean).join(' · ')) : ''}</div></div>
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
        <label class="field"><span>بداية الدوام</span><input class="input time-big" type="time" id="hStart" value="${a}"></label>
        <label class="field"><span>نهاية الدوام</span><input class="input time-big" type="time" id="hEnd" value="${b}"></label>
      </div>
      <div class="tiny muted" style="margin:-4px 0 8px">اختيار سريع</div>
      <div class="chips" id="hPresets">${SHIFT_PRESETS.map(([x, y]) => `<button type="button" class="chip ${x === a && y === b ? 'active' : ''}" data-a="${x}" data-b="${y}"><span class="num">${x}–${y}</span></button>`).join('')}</div>
      <p class="tiny muted" style="margin:8px 0 0">يُحسب التأخير من بداية الدوام بعد مهلة التأخير المحددة في الإعدادات.</p>
    </div>`;
  function bindHours(el) {
    const start = $('#hStart', el), end = $('#hEnd', el), len = $('#hLen', el);
    const sync = () => {
      len.textContent = shiftLength(start.value, end.value);
      el.querySelectorAll('#hPresets .chip').forEach((c) => c.classList.toggle('active', c.dataset.a === start.value && c.dataset.b === end.value));
    };
    start.oninput = end.oninput = sync;
    el.querySelectorAll('#hPresets .chip').forEach((c) => c.onclick = () => { start.value = c.dataset.a; end.value = c.dataset.b; sync(); F.vibrate(8); });
    return { start, end };
  }

  // Tapping an employee: change their working hours, or jump to other actions.
  function hoursSheet(e) {
    F.sheet(`<div class="row" style="margin-bottom:16px"><div class="avatar" style="background:color-mix(in srgb,var(--brand) 12%,transparent);color:var(--brand);border:0">${F.esc(F.initials(e.name))}</div>
      <div style="flex:1"><h3 style="margin:0">${F.esc(e.name)}</h3><div class="muted small num">${F.esc(e.national_id || e.phone || '')}</div></div></div>
      ${hoursCard(e.shift_start, e.shift_end)}
      <button class="btn block" id="hSave" style="margin-top:16px">حفظ أوقات الدوام</button>
      <div class="grid-2" style="margin-top:10px">
        <button class="btn ghost" id="hEdit">${F.ICONS.user} تعديل البيانات</button>
        <button class="btn ghost" id="hPin">${F.ICONS.key} إعادة تعيين الرمز</button>
      </div>
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, (el, close) => {
      const { start, end } = bindHours(el);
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
          <label class="field"><span>بداية الدوام</span><input class="input" type="time" name="shift_start" value="${e.shift_start}"></label>
          <label class="field"><span>نهاية الدوام</span><input class="input" type="time" name="shift_end" value="${e.shift_end}"></label>
        </div>
        <div class="toggle-row"><div><div class="bold">حساب نشط</div><div class="tiny muted">إيقاف الحساب يمنع الموظف من تسجيل الدخول</div></div>
          <label class="switch"><input type="checkbox" name="active" ${e.active ? 'checked' : ''}><i></i></label></div>
        <button class="btn block" type="submit" id="empSave">${emp ? 'حفظ التعديلات' : 'إضافة الموظف'}</button>
        ${emp ? `<button class="btn soft-danger block" type="button" id="empDel" style="margin-top:10px">${F.ICONS.trash} حذف الموظف</button>` : ''}
      </form>`, (el, close) => {
      const form = $('#empForm', el);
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

  const printQuery = (extra) => Object.assign({ p_from: state.recFrom || null, p_to: state.recTo || null, p_employee: state.recEmp || null, p_limit: 40 }, extra || {});
  async function loadRecords(force) {
    try {
      await ensureList();
      if (!state.prints || force) view(hero('كل البصمات', 'كل بصمة مع الصورة والموقع') + skeleton());
      const res = await call('alfikr_admin_punches', printQuery());
      state.prints = { items: res.items, next: res.next_before };
      if (state.tab === 'records') renderPrints();
    } catch (e) { fail(e); }
  }
  async function moreprints(btn) {
    F.busy(btn, true);
    try {
      const res = await call('alfikr_admin_punches', printQuery({ p_before: state.prints.next }));
      state.prints.items = state.prints.items.concat(res.items);
      state.prints.next = res.next_before;
      const y = window.scrollY; renderPrints(); window.scrollTo({ top: y });
    } catch (e) { fail(e); F.busy(btn, false); }
  }
  function renderPrints() {
    const tz = state.tz, all = state.prints.items;
    const missing = missingOutIds(all);
    const weakCount = all.filter(isWeakGps).length;
    const items = all.filter((p) => (state.recAudit === 'weak' ? isWeakGps(p) : state.recAudit === 'missing' ? missing.has(p.id) : true));
    const ins = items.filter((p) => p.type === 'in').length;
    const people = new Set(items.map((p) => p.employee_id)).size;
    const empOpts = '<option value="">كل الموظفين</option>' + state.list.employees.map((e) => `<option value="${e.id}" ${e.id === state.recEmp ? 'selected' : ''}>${F.esc(e.name)}</option>`).join('');
    const presets = datePresets();
    let lastDate = null;
    const rows = items.map((p, i) => {
      let head = '';
      if (p.work_date !== lastDate) { lastDate = p.work_date; head = `<div class="item day-head">${F.fmtDate(p.work_date, { year: 'numeric' })}</div>`; }
      const flags = (missing.has(p.id) ? '<span class="flag">نسي الانصراف</span>' : '') + (isWeakGps(p) ? '<span class="flag">GPS ضعيف</span>' : '');
      return head + `<div class="item tap" data-pid="${p.id}" style="animation-delay:${Math.min(i % 40, 14) * 25}ms">
        ${p.photo_url ? `<div class="avatar photo sq"><img src="${F.esc(p.photo_url)}" alt="" loading="lazy"></div>` : `<div class="avatar sq">${F.esc(F.initials(p.name))}</div>`}
        <div class="meta"><div class="t">${F.esc(p.name)}</div>
          <div class="s"><span class="num">${F.fmtTime(p.at, tz)}</span>${p.site ? ' · ' + F.esc(p.site) : ''}${p.accuracy != null ? ' · ±' + p.accuracy + ' م' : ''}</div>
          ${flags ? `<div class="flags">${flags}</div>` : ''}</div>
        ${typePill(p.type)}</div>`;
    }).join('');
    view(hero('كل البصمات', 'كل بصمة مع الصورة والموقع') + `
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
        </div>
        <div class="chips" style="margin:12px 0 0">
          <button class="chip ${state.recAudit === 'all' ? 'active' : ''}" data-audit="all">الكل<b>${all.length}${state.prints.next ? '+' : ''}</b></button>
          <button class="chip ${state.recAudit === 'missing' ? 'active' : ''}" data-audit="missing">نسي الانصراف<b>${missing.size}</b></button>
          <button class="chip ${state.recAudit === 'weak' ? 'active' : ''}" data-audit="weak">GPS ضعيف<b>${weakCount}</b></button>
        </div>
        <div class="card"><div class="stats3">
          <div><div class="k">البصمات المعروضة</div><div class="v">${items.length.toLocaleString(F.LOCALE)}${state.prints.next && state.recAudit === 'all' ? '+' : ''}</div></div>
          <div><div class="k">حضور / انصراف</div><div class="v"><span style="color:var(--ok)">${ins}</span> / <span style="color:#ea580c">${items.length - ins}</span></div></div>
          <div><div class="k">الموظفون</div><div class="v">${people.toLocaleString(F.LOCALE)}</div></div>
        </div></div>
        <div style="margin-top:14px">${items.length ? `<div class="list">${rows}</div>` : '<div class="card empty"><div class="ico">🗂️</div>لا توجد بصمات</div>'}</div>
        ${state.prints.next ? `<button class="btn ghost block" id="morePrints" style="margin-top:14px">تحميل المزيد</button>` : (items.length ? '<p class="tiny muted center" style="margin-top:14px">— نهاية السجل —</p>' : '')}
      </div>`);
    bindRefresh(() => loadRecords(true));
    document.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => {
      const pr = presets.find((x) => x.id === b.dataset.preset);
      state.recFrom = pr.from; state.recTo = pr.to; state.recEmp = $('#re').value;
      loadRecords(true);
    });
    document.querySelectorAll('[data-audit]').forEach((b) => b.onclick = () => { state.recAudit = b.dataset.audit; renderPrints(); });
    const readFilters = () => {
      state.recFrom = $('#rf').value || null; state.recTo = $('#rt').value || null; state.recEmp = $('#re').value;
      if (state.recFrom && state.recTo && state.recFrom > state.recTo) { const t = state.recFrom; state.recFrom = state.recTo; state.recTo = t; }
    };
    $('#rApply').onclick = () => { readFilters(); loadRecords(true); };
    $('#rXlsx').onclick = (ev) => { readFilters(); A.reports.exportAttendance(ev.currentTarget); };
    $('#rPayroll').onclick = (ev) => { readFilters(); A.reports.exportPayroll(ev.currentTarget); };
    $('#rPrint').onclick = (ev) => { readFilters(); A.reports.printPrints(ev.currentTarget); };
    const more = $('#morePrints'); if (more) more.onclick = () => moreprints(more);
    document.querySelectorAll('.item[data-pid]').forEach((it) => it.onclick = () => printDetail(items.find((p) => p.id === it.dataset.pid)));
  }
  function printDetail(p) {
    F.sheet(`<div class="row between" style="margin-bottom:12px"><div><h3 style="margin:0">${F.esc(p.name)}</h3>
      <div class="muted small num">${F.esc(p.national_id || p.phone || '')}</div></div>${typePill(p.type)}</div>
      ${p.photo_url ? `<a href="${F.esc(p.photo_url)}" target="_blank" rel="noopener"><img class="big-photo" src="${F.esc(p.photo_url)}" alt="${p.type === 'in' ? 'صورة الحضور' : 'صورة الانصراف'}"></a>` : '<div class="card empty">لا توجد صورة</div>'}
      <div class="card" style="box-shadow:none;margin-top:14px">
        <div class="kv"><span class="k">التاريخ</span><span class="v">${F.fmtDate(p.work_date, { year: 'numeric' })}</span></div>
        <div class="kv"><span class="k">الوقت</span><span class="v num">${F.fmtTime(p.at, state.tz)}</span></div>
        ${p.site ? `<div class="kv"><span class="k">الموقع</span><span class="v">${F.esc(p.site)}</span></div>` : ''}
        ${p.lat != null ? `<div class="kv"><span class="k">الإحداثيات</span><span class="v tiny"><span class="num">${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}</span>${p.accuracy != null ? ` <span class="muted">±${p.accuracy} م</span>` : ''}</span></div>` : ''}
      </div>
      ${p.lat != null ? `<a class="btn block" style="margin-top:14px;text-decoration:none" target="_blank" rel="noopener" href="https://maps.google.com/?q=${p.lat},${p.lng}">${F.ICONS.pin} فتح على الخريطة</a>` : ''}
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`);
  }

  /* ───────── SAFETY PAPERS (PDFs uploaded by employees) ───────── */
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  async function loadDocs(force) {
    try {
      await ensureList();
      if (!state.docs || force) view(hero('أوراق السلامة', 'المستندات التي رفعها الموظفون') + skeleton());
      const res = await call('alfikr_admin_docs', { p_employee: state.docEmp || null, p_limit: 40 });
      state.docs = { items: res.items, next: res.next_before };
      if (state.tab === 'docs') renderDocs();
    } catch (e) { fail(e); }
  }
  async function moreDocs(btn) {
    F.busy(btn, true);
    try {
      const res = await call('alfikr_admin_docs', { p_employee: state.docEmp || null, p_limit: 40, p_before: state.docs.next });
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
    view(hero('أوراق السلامة', 'المستندات التي رفعها الموظفون') + `
      <div class="page">
        <div class="card lift">
          <label class="field" style="margin:0"><span>الموظف</span><select class="input" id="docEmp">${empOpts}</select></label>
        </div>
        <div style="margin-top:14px">${items.length ? `<div class="list">${rows}</div>` : '<div class="card empty"><div class="ico">📄</div>لا توجد أوراق مرفوعة</div>'}</div>
        ${state.docs.next ? '<button class="btn ghost block" id="moreDocs" style="margin-top:14px">تحميل المزيد</button>' : ''}
      </div>`);
    bindRefresh(() => loadDocs(true));
    $('#docEmp').onchange = (ev) => { state.docEmp = ev.target.value; loadDocs(true); };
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

  /* ───────── SETTINGS ───────── */
  async function loadSettings(force) {
    try { await ensureList(force === true); if (state.tab === 'settings') renderSettings(); } catch (e) { fail(e); }
  }
  // Day names, Sunday (0) … Saturday (6), in the current language.
  const dayName = (i, style) => new Date(Date.UTC(2024, 0, 7 + i)).toLocaleDateString(F.LOCALE, { weekday: style || 'long', timeZone: 'UTC' });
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
            <label class="field"><span>بريد المنشأة</span><input class="input ltr" type="email" name="company_email" value="${F.esc(s.company_email || '')}"></label>
          </div>
          <p class="tiny muted" style="margin:-6px 0 14px">يظهر الاسم والهاتف والبريد في رأس الكشوف المطبوعة.</p>
          <h3 style="margin-top:18px">الدوام</h3>
          <div class="form-row">
            <label class="field"><span>المنطقة الزمنية</span><select class="input" name="timezone">${tzs.map((t) => `<option ${t === s.timezone ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label class="field"><span>مهلة التأخير (دقائق)</span><input class="input ltr" type="number" min="0" max="240" name="grace_minutes" value="${s.grace_minutes}"></label>
          </div>
          <div class="field"><span>أيام العطلة الأسبوعية</span>
            <div class="chips days" id="weekend">${[0, 1, 2, 3, 4, 5, 6].map((d) => `<button type="button" class="chip ${weekend.has(d) ? 'active' : ''}" data-day="${d}">${dayName(d)}</button>`).join('')}</div></div>
          <p class="tiny muted" style="margin:-6px 0 14px">لا تُحسب أيام العطلة غياباً في ملخص الرواتب.</p>
          <h3 style="margin-top:18px">حساب المسؤول</h3>
          <label class="field"><span>اسم مستخدم لوحة التحكم</span><input class="input ltr" name="admin_username" autocapitalize="none" spellcheck="false" value="${F.esc(s.admin_username || '')}"></label>
          <button class="btn block" id="setSave" type="submit">حفظ الإعدادات</button>
        </form>

        <div class="card">
          <h3>الأمان</h3>
          <div class="sec-row"><div><div class="bold">كلمة المرور</div><div class="tiny muted">تغييرها يتطلب كلمة المرور الحالية</div></div>
            <button class="btn sm ghost" id="chgPwd">${F.ICONS.key} تغيير</button></div>
          <div class="sec-row"><div><div class="bold">رمز الاسترداد ${s.has_recovery_code ? '<span class="pill ok">مفعّل</span>' : '<span class="pill warn">غير مفعّل</span>'}</div>
            <div class="tiny muted">يعيد لك الدخول إذا نسيت كلمة المرور</div></div>
            <button class="btn sm ghost" id="newCode">${s.has_recovery_code ? 'رمز جديد' : 'إنشاء الرمز'}</button></div>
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
    $('#setForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const p = Object.fromEntries(new FormData(ev.target).entries());
      p.admin_username = p.admin_username.trim();
      p.weekend_days = Array.from(document.querySelectorAll('#weekend .chip.active')).map((c) => Number(c.dataset.day));
      const btn = $('#setSave');
      F.busy(btn, true);
      try {
        await call('alfikr_admin_save_settings', { p });
        F.store.set(USER_KEY, p.admin_username);
        F.toast('تم حفظ الإعدادات', 'ok');
        state.overview = null;
        await ensureList(true);
        if (state.tab === 'settings') renderSettings();
      } catch (e) { fail(e); } finally { F.busy(btn, false); }
    };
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
    F.sheet(`<h3>${has ? 'إنشاء رمز استرداد جديد' : 'إنشاء رمز الاسترداد'}</h3>
      <p class="muted small" style="margin-top:-8px"><span>رمز الاسترداد يتيح لك اختيار كلمة مرور جديدة من شاشة الدخول إذا نسيتها.</span>${has ? ' <span>إنشاء رمز جديد يلغي الرمز السابق.</span>' : ''}</p>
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
    state, call, fail, ensureList, bucket, workedMs, toDigits, missingOutIds, isWeakGps, dayName, WEAK_GPS_M,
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
