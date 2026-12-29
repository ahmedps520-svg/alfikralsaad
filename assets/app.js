/* الفكر الصاعد — employee app */
(function () {
  const F = window.Fikr;
  const $ = (s, el) => (el || document).querySelector(s);
  const TOKEN_KEY = 'fikr.emp.token';

  const state = { token: F.store.get(TOKEN_KEY), me: null, tab: 'home', offset: 0, pos: null, geo: 'pending', timers: [] };

  document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = F.ICONS[el.dataset.icon]; });

  const toDigits = (v) => String(v || '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '');

  /* ───────── boot ───────── */
  // Once the apps are in the stores, browser visitors get the download screen instead of the website.
  function wantsAppScreen() {
    const L = F.APP_LINKS || {};
    if (F.native.present || !L.ios || !L.android) return false;
    try { if (new URLSearchParams(location.search).get('web') === '1') return false; } catch (e) {}
    return true;
  }
  function showGetApp() {
    const L = F.APP_LINKS;
    const ua = navigator.userAgent || '';
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(ua);
    const apple = `<a class="store-btn ${ios ? 'primary' : ''}" href="${F.esc(L.ios)}" rel="noopener">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.4 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.3.9-1.3 1.3-2.6 1.3-2.6s-2.5-1-2.5-3.8zM14.2 5.8c.6-.8 1.1-1.8 1-2.8-.9 0-2 .6-2.7 1.4-.6.7-1.1 1.7-1 2.7 1 .1 2-.5 2.7-1.3z"/></svg>
        <span><small>${F.esc(F.T('للآيفون'))}</small><b>App Store</b></span></a>`;
    const direct = /\.apk(\?|$)/i.test(L.android); // no Google Play: the APK is downloaded directly
    const google = `<a class="store-btn ${android ? 'primary' : ''}" href="${F.esc(L.android)}" rel="noopener">
        ${direct
          ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.6 9.5 19.4 6.4a.4.4 0 0 0-.7-.4l-1.8 3.2A10.9 10.9 0 0 0 12 8.2c-1.8 0-3.4.4-4.9 1L5.3 6a.4.4 0 0 0-.7.4l1.8 3.1C3.5 11 1.6 13.8 1.3 17h21.4c-.3-3.2-2.2-6-5.1-7.5zM7 14.4a1 1 0 1 1 0-2.1 1 1 0 0 1 0 2.1zm10 0a1 1 0 1 1 0-2.1 1 1 0 0 1 0 2.1z"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 2.8v18.4c0 .3.2.6.4.7L14.6 12 4.4 2.1c-.2.1-.4.4-.4.7zm11.6 8.2 2.9-2.9-12.2-7c-.2-.1-.4-.1-.6-.1l9.9 10zm0 2L5.7 23c.2 0 .4 0 .6-.1l12.2-7-2.9-2.9zm5.8-2.3-2.4-1.4-3.1 3.1 3.1 3.1 2.4-1.4c.7-.4.7-1.1 0-1.4z"/></svg>'}
        <span><small>${F.esc(F.T(direct ? 'تحميل مباشر' : 'للأندرويد'))}</small><b>${direct ? 'Android' : 'Google Play'}</b></span></a>`;
    $('#login').classList.add('hidden');
    $('#app').classList.add('hidden');
    $('#tabbar').classList.add('hidden');
    const el = $('#getApp');
    el.innerHTML = `
      ${F.langSwitch('auth-lang')}
      <div class="auth-head">
        <img class="logo" src="assets/logo.svg" alt="">
        <h1>${F.esc(F.T('حمّل تطبيق الحضور'))}</h1>
        <p>${F.esc(F.T('أصبح تسجيل الحضور والانصراف من تطبيق الهاتف فقط.'))}</p>
      </div>
      <div class="auth-card getapp-card">
        <div class="store-btns">${android ? google + apple : apple + google}</div>
        ${direct && android ? `<p class="muted small" style="margin:16px 0 0">${F.esc(F.T('بعد التحميل افتح الملف، وإذا طُلب منك اسمح بالتثبيت من هذا المصدر.'))}</p>` : ''}
        <p class="muted small" style="margin:12px 0 0">${F.esc(F.T(ios || android ? 'بعد التثبيت سجّل الدخول برقم الهوية والرمز السري نفسه.' : 'افتح هذه الصفحة من هاتفك لتحميل التطبيق.'))}</p>
      </div>`;
    el.classList.remove('hidden');
  }

  async function boot() {
    if (wantsAppScreen()) return showGetApp();
    if (!state.token) return showLogin();
    try {
      await loadMe();
      showApp();
    } catch (e) {
      if (e.code === 'unauthorized') return logout(true);
      showLogin();
      F.toast(F.errorText(e), 'bad');
    }
  }

  async function loadMe() {
    const me = await F.rpc('alfikr_emp_me', { p_token: state.token });
    state.me = me;
    state.offset = new Date(me.server_now).getTime() - Date.now();
    // Tell the Android app (if we are inside it) the session and whether a shift is open, so the
    // location service runs only while the employee is checked in. No-op in a normal browser.
    if (F.native.present) {
      F.native.setToken(state.token);
      F.native.shiftOpen(!!(me.today && me.today.last_in));
    }
    return me;
  }

  function showLogin() {
    $('#app').classList.add('hidden');
    $('#tabbar').classList.add('hidden');
    $('#login').classList.remove('hidden');
    const saved = F.store.get('fikr.emp.login') || F.store.get('fikr.emp.phone');
    if (saved) { $('#loginId').value = saved; }
    setTimeout(() => (saved ? $('#pin') : $('#loginId')).focus(), 400);
  }

  function showApp() {
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#tabbar').classList.remove('hidden');
    autoGeo();
    render();
  }

  $('#loginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('#loginBtn');
    // National ID / Iqama number (10 digits). Arabic numerals are accepted.
    const loginId = toDigits($('#loginId').value);
    const pin = toDigits($('#pin').value);
    if (!loginId || !pin) return;
    if (loginId.length < 9) {
      const card = $('.auth-card');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      F.toast(F.errorText({ code: 'bad_national_id' }), 'bad');
      return $('#loginId').focus();
    }
    F.busy(btn, true);
    try {
      const r = await F.rpc('alfikr_emp_login', { p_id: loginId, p_pin: pin });
      state.token = r.token;
      F.store.set(TOKEN_KEY, r.token);
      F.store.set('fikr.emp.login', loginId);
      F.store.del('fikr.emp.phone');
      await loadMe();
      $('#pin').value = '';
      showApp();
      F.vibrate(20);
    } catch (e) {
      const card = $('.auth-card');
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      F.toast(e.code === 'invalid_login' ? 'رقم الهوية / الإقامة أو الرمز السري غير صحيح' : F.errorText(e), 'bad');
      F.vibrate([30, 40, 30]);
    } finally {
      F.busy(btn, false);
    }
  });

  async function logout(silent) {
    if (state.token) F.rpc('alfikr_emp_logout', { p_token: state.token }).catch(() => {});
    F.native.clearToken(); // stop the Android location service on sign-out
    F.store.del(TOKEN_KEY);
    state.token = null;
    state.me = null;
    clearTimers();
    showLogin();
    if (silent) F.toast(F.errorText({ code: 'unauthorized' }));
  }

  /* ───────── location ───────── */
  let watchId = null;
  // The phone's permission dialog may only open from a tap on our own button. Asking by ourselves on
  // every page load / return to the app made employees dismiss it, and Android then blocks location
  // for good. So: 'prompt' → wait for a tap ('ask'); already granted or blocked → carry on as usual.
  let permWatched = false;
  async function geoPermission() {
    if (F.native.present) return null; // our own apps handle the permission themselves
    try {
      const r = await navigator.permissions.query({ name: 'geolocation' });
      if (!permWatched) {
        permWatched = true;
        r.onchange = () => { if (r.state === 'granted' && state.me && state.geo !== 'ok') restartGeo(); };
      }
      state.perm = r.state;
      return r.state;
    } catch (e) { return null; }
  }
  let asking = false;
  async function autoGeo(again) {
    if (asking) return; // the phone's dialog is open (it also fires "page visible" when it closes)
    const perm = await geoPermission();
    if (asking || state.geo === 'ok') return;
    if (perm === 'prompt') { state.geo = 'ask'; updateLoc(); return; }
    if (again) restartGeo(); else startGeo();
  }
  // Explains the right answer first, then opens the phone's dialog from the employee's tap.
  // Resolves true once we have a position.
  function askLocation() {
    if (asking) return Promise.resolve(false);
    asking = true;
    return new Promise((resolve) => {
      let finished = false;
      F.sheet(`
        <div class="lochelp">
          <div class="lochelp-ico">${F.ICONS.pin}</div>
          <h3>${F.esc(F.T('اسمح بالوصول إلى الموقع'))}</h3>
          <p class="muted small">${F.esc(F.T('اضغط «متابعة» وسيسألك الهاتف عن الموقع. اختر:'))}</p>
          <ol class="lochelp-steps">
            <li><span class="n ok">✓</span><span>${F.esc(F.T('«السماح أثناء زيارة الموقع» أو «أثناء استخدام التطبيق»'))}</span></li>
            <li><span class="n ok">✓</span><span>${F.esc(F.T('إذا طلب الهاتف تشغيل خدمة الموقع، اضغط «تشغيل» أو «موافق»'))}</span></li>
            <li><span class="n no">✕</span><span>${F.esc(F.T('لا تختر «هذه المرة فقط» لأنه سيسألك كل يوم'))}</span></li>
          </ol>
          <button class="btn block" id="askGo">${F.esc(F.T('متابعة'))}</button>
        </div>`, (el, close) => {
        $('#askGo', el).onclick = async (ev) => {
          F.busy(ev.currentTarget, true);
          const p = await restartGeo();
          await geoPermission();
          if (finished) return; // the sheet was closed while the phone was still asking
          finished = true;
          close();
          setTimeout(() => { asking = false; }, 800); // let the "page visible" event of the dialog pass
          const ok = !!p && state.geo === 'ok';
          if (!ok) locationHelp();
          resolve(ok);
        };
      }, () => { if (!finished) { finished = true; asking = false; resolve(false); } });
    });
  }
  function startGeo() {
    if (!('geolocation' in navigator)) { state.geo = 'unsupported'; return; }
    if (watchId != null) return;
    watchId = navigator.geolocation.watchPosition(
      (p) => { state.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; state.geo = 'ok'; updateLoc(); },
      (err) => { state.geo = err.code === 1 ? 'denied' : 'error'; if (err.code === 1) state.pos = null; reportGeo(err); updateLoc(); },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 25000 }
    );
  }
  // Uses the live (watched) position when it is recent; otherwise asks the device for a new fix.
  function freshPosition() {
    return new Promise((resolve) => {
      if (state.pos && state.geo === 'ok' && Date.now() - state.pos.at < 30e3) return resolve(state.pos);
      if (!('geolocation' in navigator)) return resolve(state.pos);
      const got = (p) => { state.pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; state.geo = 'ok'; resolve(state.pos); };
      const failed = (err) => { state.geo = err.code === 1 ? 'denied' : 'error'; if (err.code === 1) state.pos = null; reportGeo(err); resolve(state.pos); };
      navigator.geolocation.getCurrentPosition(got, (err) => {
        if (err.code === 1) return failed(err);
        // GPS timed out / unavailable (common indoors on iPhone): accept a quicker Wi-Fi/cell position.
        navigator.geolocation.getCurrentPosition(got, failed, { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 });
      }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 });
    });
  }
  // Ask the phone again (after the employee changed a setting, or came back from the Settings app).
  // iOS keeps a refused watch refused, so the old watch is dropped and a new one started.
  function restartGeo() {
    if (watchId != null && 'geolocation' in navigator) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if (state.geo !== 'ok') state.geo = 'pending';
    updateLoc();
    // One request first, then keep watching: two at once could open the phone's dialog twice.
    return freshPosition().then((p) => { if (state.geo !== 'denied') startGeo(); updateLoc(); return p; });
  }

  // Which phone / browser this is, so the help shows the exact steps for it.
  function device() {
    const ua = navigator.userAgent || '';
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (F.native.present) return ios ? 'ios-app' : 'android-app';
    if (ios) {
      if (/FBAN|FBAV|Instagram|Snapchat|Line\/|TikTok|musical_ly/i.test(ua)) return 'ios-inapp';
      if (/CriOS/i.test(ua)) return 'ios-chrome';
      if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo|YaBrowser/i.test(ua)) return 'ios-other';
      return 'ios-safari';
    }
    if (/Android/i.test(ua)) return /SamsungBrowser/i.test(ua) ? 'android-samsung' : 'android-chrome';
    return 'other';
  }
  const LOC_STEPS = {
    'ios-safari': [
      'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.',
      'في نفس الصفحة اختر «مواقع Safari» ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».',
      'ارجع إلى Safari، واضغط زر «aA» أو «⋯» بجانب العنوان ← إعدادات موقع الويب ← الموقع ← «السماح».',
      'اضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» إذا سُئلت.',
    ],
    'ios-chrome': [
      'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.',
      'في الإعدادات انزل إلى «Chrome» ← الموقع ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».',
      'ارجع إلى Chrome واضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» عند السؤال.',
      'إذا لم يظهر السؤال: اضغط الأيقونة بجانب العنوان ← الأذونات ← الموقع ← تشغيل.',
    ],
    'ios-other': [
      'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.',
      'في الإعدادات اختر اسم المتصفح الذي تستخدمه ← الموقع ← «أثناء استخدام التطبيق».',
      'ارجع إلى المتصفح واضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح».',
      'إذا استمرت المشكلة، افتح الرابط في Safari.',
    ],
    'ios-inapp': [
      'أنت تفتح الصفحة داخل تطبيق آخر، وهو لا يسمح بالموقع.',
      'اضغط «⋯» أو أيقونة المشاركة ← «فتح في Safari»، أو انسخ الرابط والصقه في Safari.',
      'في Safari اضغط «السماح» عند سؤال الموقع.',
    ],
    'android-chrome': [
      'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».',
      'افتح الإعدادات ← التطبيقات ← Chrome (وليس الكاميرا) ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق».',
      'افتح متصفح Chrome ← ⋮ ← الإعدادات ← إعدادات المواقع ← الموقع، وتأكد أن هذه الصفحة ليست في قائمة «محظور».',
      'ارجع هنا واضغط «إعادة تحميل الصفحة» بالأسفل.',
    ],
    'android-samsung': [
      'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».',
      'الإعدادات ← التطبيقات ← Samsung Internet ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق».',
      'في المتصفح: القائمة ☰ ← الإعدادات ← المواقع والتنزيلات ← أذونات المواقع ← الموقع، واسمح لهذه الصفحة.',
      'اضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» عند السؤال.',
    ],
    'android-app': [
      'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».',
      'افتح الإعدادات ← التطبيقات ← «الفكر الصاعد» ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق»، وفعّل «استخدام الموقع الدقيق».',
      'ارجع إلى التطبيق واضغط «إعادة المحاولة».',
    ],
    'ios-app': [
      'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.',
      'في نفس الصفحة اختر «الفكر الصاعد» ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».',
      'ارجع إلى التطبيق واضغط «إعادة المحاولة».',
    ],
    other: [
      'فعّل خدمة الموقع في جهازك.',
      'اسمح للمتصفح بالوصول إلى الموقع من إعدادات الجهاز، ثم من إعدادات الموقع في المتصفح.',
      'اضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» عند السؤال.',
    ],
  };
  // The question was closed or refused, but the phone will still ask again.
  const LOC_ASK_STEPS = [
    'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».',
    'اضغط «إعادة المحاولة» بالأسفل.',
    'عندما يسألك الهاتف اختر «السماح أثناء زيارة الموقع» أو «أثناء استخدام التطبيق»، وليس «هذه المرة فقط».',
  ];
  const LOC_OFF_STEPS = {
    ios: [
      'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.',
      'إذا كانت مفعّلة: أطفئها وشغّلها مرة أخرى، أو أعد تشغيل الهاتف.',
      'اقترب من نافذة أو اخرج قليلاً إذا كنت داخل مبنى، وتأكد من اتصال الإنترنت.',
      'اضغط «إعادة المحاولة».',
    ],
    android: [
      'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».',
      'الإعدادات ← الموقع ← خدمات الموقع ← «دقة الموقع من Google»: فعّلها (تساعد داخل المباني).',
      'اقترب من نافذة أو اخرج قليلاً إذا كنت داخل مبنى، وتأكد من اتصال الإنترنت.',
      'اضغط «إعادة المحاولة».',
    ],
    other: [
      'فعّل خدمة الموقع في جهازك وتأكد من اتصال الإنترنت.',
      'اقترب من نافذة أو اخرج قليلاً إذا كنت داخل مبنى.',
      'اضغط «إعادة المحاولة».',
    ],
  };
  const APK_URL = 'https://github.com/ahmedps520-svg/alfikralsaad/releases/download/android-latest/alfikr-attendance.apk';

  // Tell HR why location failed on this phone (once per error per page load), so problems can be
  // diagnosed from the dashboard instead of guessed.
  const geoReported = new Set();
  function reportGeo(err) {
    const code = String(err && err.code != null ? err.code : 'unsupported');
    if (!state.token || geoReported.has(code)) return;
    geoReported.add(code);
    const send = (perm) => F.rpc('alfikr_emp_client_log', {
      p_token: state.token, p_kind: 'location', p_code: code, p_message: String((err && err.message) || '').slice(0, 200),
      p_platform: device(), p_in_app: F.native.present, p_permission: perm || null,
    }).catch(() => {});
    try {
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then((r) => send(r.state), () => send(null));
        return;
      }
    } catch (e) {}
    send(null);
  }

  // Step-by-step help for turning location on, for this exact phone and browser.
  let helpOpen = false, closeHelp = null;
  function locationHelp() {
    if (helpOpen) return;
    helpOpen = true;
    const d = device();
    const off = state.geo === 'error'; // permission is fine, but no position (location off, indoors, no signal)
    const list = off ? (LOC_OFF_STEPS[d.split('-')[0]] || LOC_OFF_STEPS.other)
      : d.startsWith('android') && state.perm === 'prompt' ? LOC_ASK_STEPS : (LOC_STEPS[d] || LOC_STEPS.other);
    const steps = list.map((s, i) =>
      `<li><span class="n num">${i + 1}</span><span>${F.esc(F.T(s))}</span></li>`).join('');
    const isAndroid = d === 'android-chrome' || d === 'android-samsung';
    closeHelp = F.sheet(`
      <div class="lochelp">
        <div class="lochelp-ico">${F.ICONS.pin}</div>
        <h3>${F.esc(F.T(off ? 'تعذّر تحديد موقعك' : 'اسمح بالوصول إلى الموقع'))}</h3>
        <p class="muted small">${F.esc(F.T(off ? 'الإذن مفعّل، لكن الهاتف لا يستطيع تحديد موقعك الآن. اتبع الخطوات:' : 'البصمة تحتاج موقعك الحالي، والهاتف يمنع الوصول إليه الآن. اتبع الخطوات:'))}</p>
        <ol class="lochelp-steps">${steps}</ol>
        <button class="btn block" id="lhRetry">${F.esc(F.T('إعادة المحاولة'))}</button>
        <button class="btn ghost block" id="lhReload" style="margin-top:10px">${F.esc(F.T('إعادة تحميل الصفحة'))}</button>
        ${isAndroid ? `<a class="btn ghost block" style="margin-top:10px;text-decoration:none" href="${APK_URL}">${F.esc(F.T('أو حمّل تطبيق أندرويد'))}</a>` : ''}
      </div>`, (el, close) => {
      $('#lhReload', el).onclick = () => location.reload();
      $('#lhRetry', el).onclick = async (ev) => {
        const b = ev.currentTarget;
        F.busy(b, true);
        asking = true;
        const p = await restartGeo();
        await geoPermission();
        setTimeout(() => { asking = false; }, 800);
        F.busy(b, false);
        if (p && state.geo === 'ok') { if (helpOpen) { close(); F.toast(F.T('تم تفعيل الموقع'), 'ok'); } }
        else F.toast(F.T(state.geo === 'denied' ? 'ما زال الموقع غير مسموح، اتبع الخطوات ثم أعد تحميل الصفحة' : 'تعذّر تحديد موقعك، تأكد أن خدمة الموقع مفعّلة'), 'bad');
      };
    }, () => { helpOpen = false; closeHelp = null; });
  }

  // Check-in/out needs location ON (the position is logged with the selfie). Employees can be anywhere.
  function locInfo() {
    if (state.geo === 'unsupported') return { ok: false, cls: 'bad', text: 'جهازك لا يدعم تحديد الموقع' };
    if (state.geo === 'denied') return { ok: false, cls: 'bad', text: 'الموقع غير مسموح · اضغط هنا للحل' };
    if (state.geo === 'ask') return { ok: false, cls: 'warn', text: 'اضغط هنا للسماح بالموقع' };
    if (!state.pos) {
      return state.geo === 'error'
        ? { ok: false, cls: 'bad', text: 'تعذّر تحديد موقعك · اضغط هنا للحل' }
        : { ok: false, cls: 'warn', text: 'جارٍ تحديد موقعك…' };
    }
    const acc = Math.round(state.pos.acc || 0);
    return { ok: true, cls: 'ok', text: `الموقع مفعّل · الدقة ±${acc.toLocaleString(F.LOCALE)} م` };
  }
  function updateLoc() {
    // fixed in the phone's settings while the help was open → close it by itself
    if (helpOpen && closeHelp && state.geo === 'ok') { closeHelp(); F.toast(F.T('تم تفعيل الموقع'), 'ok'); }
    const el = $('#loc');
    if (!el) return;
    const i = locInfo();
    el.className = 'loc ' + i.cls + (i.ok ? '' : ' tap');
    el.innerHTML = `<span class="dot"></span>${F.esc(i.text)}`;
    el.setAttribute('role', i.ok ? 'status' : 'button');
    el.onclick = i.ok ? null : () => (state.geo === 'ask' ? askLocation() : state.geo === 'pending' ? restartGeo() : locationHelp());
    const btn = $('#punchBtn');
    if (!btn || btn.classList.contains('loading') || btn.classList.contains('success')) return;
    btn.classList.toggle('locked', !i.ok);
    $('.hint', btn).textContent = i.ok ? 'سيلفي + موقعك الحالي' : 'شغّل الموقع أولاً';
  }

  /* ───────── render ───────── */
  function clearTimers() { state.timers.forEach(clearInterval); state.timers = []; }
  function now() { return new Date(Date.now() + state.offset); }

  function render() {
    clearTimers();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.tab));
    const v = $('#view');
    if (state.tab === 'home') v.innerHTML = homeView();
    else if (state.tab === 'history') v.innerHTML = historyView();
    else if (state.tab === 'docs') v.innerHTML = docsView();
    else v.innerHTML = profileView();
    window.scrollTo({ top: 0 });
    if (state.tab === 'home') mountHome();
    if (state.tab === 'docs') mountDocs();
    if (state.tab === 'profile') $('#logoutBtn').onclick = () => logout();
    const r = $('#refreshBtn');
    if (r) r.onclick = refresh;
  }

  async function refresh() {
    const r = $('#refreshBtn');
    if (r) r.firstElementChild.style.animation = 'spin .8s linear infinite';
    try { await loadMe(); render(); } catch (e) { if (e.code === 'unauthorized') return logout(true); F.toast(F.errorText(e), 'bad'); }
  }

  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    if (state.tab === t.dataset.tab) return;
    state.tab = t.dataset.tab;
    F.vibrate(8);
    render();
  }));

  function greeting() {
    const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: state.me.timezone }).format(now()));
    return h < 12 ? 'صباح الخير' : 'مساء الخير';
  }

  // Next print: 'in' (check in / back at work) or 'out' (leave work). Several pairs per day are allowed.
  function punchState() {
    const t = state.me.today;
    return t && t.last_in ? 'out' : 'in';
  }
  // Minutes worked today, counting the current open period.
  function workedMs(t, n) {
    if (!t) return 0;
    return Number(t.worked_minutes || 0) * 60000 + (t.last_in ? Math.max(0, n - new Date(t.last_in)) : 0);
  }

  function homeView() {
    const me = state.me, e = me.employee, t = me.today || {};
    const ps = punchState();
    const lbl = ps === 'out' ? 'تسجيل الانصراف' : (t.check_in ? 'تسجيل حضور جديد' : 'تسجيل الحضور');
    const hint = 'سيلفي + موقعك الحالي';
    const prints = me.today_punches || [];
    const statusToday = t.check_in ? F.statusPill(t.status) : '<span class="pill mute">لم يسجل بعد</span>';
    return `
    <header class="hero">
      <div class="hero-top">
        <div class="row">
          <div class="avatar">${F.esc(F.initials(e.name))}</div>
          <div>
            <p class="sub">${greeting()} 👋</p>
            <h1>${F.esc(e.name)}</h1>
          </div>
        </div>
        <div class="row" style="gap:8px">${F.langSwitch('glass')}<button class="icon-btn" id="refreshBtn" aria-label="تحديث">${F.ICONS.refresh}</button></div>
      </div>
    </header>
    <div class="page">
      <div class="card lift">
        <div class="clock">
          <div class="time num" id="clockTime">--:--</div>
          <div class="date" id="clockDate"></div>
          <div class="hijri">${F.esc(F.fmtHijri(me.timezone))}</div>
        </div>
        <div class="punch-zone">
          <button class="punch ${ps}" id="punchBtn">
            <svg class="orbit" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="70 232" opacity=".9"/></svg>
            <span class="fp-wrap">${F.ICONS.finger.replace('<svg', '<svg class="fp"')}</span>
            <span class="lbl">${lbl}</span>
            <span class="hint">${hint}</span>
          </button>
          <div class="loc" id="loc"></div>
        </div>
      </div>

      <div class="card">
        <div class="stats3">
          <div><div class="k">الحضور</div><div class="v num">${F.fmtTime(t.check_in, me.timezone)}</div></div>
          <div><div class="k">الانصراف</div><div class="v num">${t.last_in ? '—' : F.fmtTime(t.check_out, me.timezone)}</div></div>
          <div><div class="k">ساعات العمل</div><div class="v num" id="worked">${t.check_in ? '' : '00:00:00'}</div></div>
        </div>
      </div>

      <div class="card">
        <div class="shift-row">
          <div class="ico">${F.ICONS.clock}</div>
          <div style="flex:1">
            <div class="bold">دوام اليوم</div>
            <div class="muted small"><span class="num">${F.fmtHM(e.shift_start)}</span> – <span class="num">${F.fmtHM(e.shift_end)}</span>${t.in_site ? ' · ' + F.esc(t.in_site) : ''}</div>
          </div>
          ${statusToday}
        </div>
      </div>

      ${prints.length ? `<div class="section-title"><span>بصمات اليوم</span><span class="tiny muted">${prints.length}</span></div>
      <div class="card"><div class="timeline">${prints.map((p, i) => `<div class="tl ${p.type}" style="animation-delay:${i * 60}ms">
        <span class="tl-dot"></span><div class="tl-body"><b>${p.type === 'in' ? 'حضور' : 'انصراف'}</b>
        <span class="num">${F.fmtTime(p.at, me.timezone)}</span>${p.site ? `<div class="tiny muted">📍 ${F.esc(p.site)}</div>` : ''}</div></div>`).join('')}</div></div>` : ''}

      <div class="section-title"><span>آخر 7 أيام</span></div>
      <div class="card">${weekStrip()}</div>
    </div>`;
  }

  function weekStrip() {
    const tz = state.me.timezone;
    const today = F.todayISO(tz);
    const map = {};
    (state.me.history || []).forEach((h) => { map[h.work_date] = h; });
    let out = '<div class="week">';
    for (let i = 6; i >= 0; i--) {
      const d = F.addDays(today, -i);
      const h = map[d];
      const cls = h ? (h.status === 'late' ? 'warn' : 'ok') : '';
      const day = new Date(d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'short', timeZone: 'UTC' });
      out += `<div style="animation-delay:${(6 - i) * 50}ms"><div class="d">${day}</div><div class="b ${cls} ${i === 0 ? 'today' : ''}" style="animation-delay:${(6 - i) * 60}ms">${Number(d.slice(8))}</div></div>`;
    }
    return out + '</div><div class="row small muted" style="margin-top:12px;gap:14px;justify-content:center"><span class="pill ok">في الوقت</span><span class="pill warn">متأخر</span></div>';
  }

  function mountHome() {
    const tz = state.me.timezone;
    const tick = () => {
      const n = now();
      const parts = new Intl.DateTimeFormat(F.LOCALE, { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: tz }).formatToParts(n);
      const g = (t) => (parts.find((p) => p.type === t) || {}).value || '';
      const ct = $('#clockTime');
      if (ct) ct.innerHTML = `${g('hour')}:${g('minute')}<small>${g('dayPeriod')}</small>`;
      const cd = $('#clockDate');
      if (cd && !cd.textContent) cd.textContent = n.toLocaleDateString(F.LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: tz });
      const t = state.me.today;
      const w = $('#worked');
      if (w && t && t.check_in) w.textContent = F.fmtClock(workedMs(t, n));
    };
    tick();
    state.timers.push(setInterval(tick, 1000));
    updateLoc();
    $('#punchBtn').addEventListener('click', onPunch);
  }

  // After a check-in the same button becomes "check out", so a second tap ended the shift a minute
  // after it began. A print soon after the previous one is asked about first. Resolves true to go on.
  const REPEAT_OUT_MS = 30 * 60e3, REPEAT_IN_MS = 5 * 60e3;
  function confirmRepeat(ps) {
    const t = state.me.today;
    const last = t && (ps === 'out' ? t.last_in : t.check_out);
    const ago = last ? now() - new Date(last) : Infinity;
    if (!(ago < (ps === 'out' ? REPEAT_OUT_MS : REPEAT_IN_MS))) return Promise.resolve(true);
    const out = ps === 'out';
    return new Promise((resolve) => {
      let ok = false;
      F.sheet(`<div class="confirm-box"><div class="ico">!</div>
        <h3>${F.esc(F.T(out ? 'حضورك مسجّل، لا تحتاج أن تبصم مرة ثانية' : 'انصرافك مسجّل، لا تحتاج أن تبصم مرة ثانية'))}</h3>
        <p class="muted small">${F.esc(F.T(out ? 'وقت حضورك' : 'وقت انصرافك'))}: <b>${F.esc(F.fmtTime(last, state.me.timezone))}</b></p>
        <p class="muted small">${F.esc(F.T(out ? 'هل تريد إنهاء الدوام وتسجيل الانصراف الآن؟' : 'هل تريد بدء دوام جديد وتسجيل الحضور الآن؟'))}</p></div>
        <button class="btn block" data-close style="margin-top:14px">${F.esc(F.T('لا، رجوع'))}</button>
        <button class="btn ghost block" id="rpOk" style="margin-top:10px">${F.esc(F.T(out ? 'نعم، سجّل انصرافي' : 'نعم، سجّل حضوراً جديداً'))}</button>`,
      (el, close) => { $('#rpOk', el).onclick = () => { ok = true; close(); }; }, () => resolve(ok));
    });
  }

  async function onPunch() {
    const btn = $('#punchBtn');
    const ps = punchState();
    if (btn.classList.contains('loading')) return;
    F.vibrate(10);
    // 0) right after the previous print, make sure this one is meant (a second tap by mistake)
    if (!(await confirmRepeat(ps))) return;
    // 1) location must be on
    if (state.geo === 'ask' && !(await askLocation())) return;
    let pos = state.pos;
    if (!pos || state.geo !== 'ok') {
      $('.hint', btn).textContent = 'نحدد موقعك…';
      pos = await freshPosition();
      updateLoc();
      if (!pos || state.geo !== 'ok') {
        updateLoc();
        if (state.geo === 'denied' || state.geo === 'unsupported' || state.geo === 'error') return locationHelp();
        return F.toast(locInfo().text, 'bad');
      }
    }
    // 2) live selfie (+ optional site name)
    const shot = await selfieSheet(ps);
    if (!shot) return;
    // 3) submit with a fresh position
    btn.classList.add('loading');
    $('.lbl', btn).textContent = 'جارٍ التسجيل…';
    $('.hint', btn).textContent = 'نرفع الصورة والموقع';
    try {
      pos = (await freshPosition()) || pos;
      if (!pos) throw { code: 'location_required' };
      const r = await F.rpc('alfikr_emp_punch', {
        p_token: state.token, p_type: ps, p_lat: pos.lat, p_lng: pos.lng, p_accuracy: pos.acc,
        p_site: shot.site, p_photo: shot.photo,
      });
      btn.classList.remove('loading');
      btn.classList.add('success');
      $('.fp-wrap', btn).innerHTML = F.ICONS.check.replace('<svg', '<svg class="ok-check"');
      $('.lbl', btn).textContent = ps === 'in' ? 'تم تسجيل الحضور' : 'تم تسجيل الانصراف';
      $('.hint', btn).textContent = F.fmtTime(ps === 'in' ? r.check_in : r.check_out, state.me.timezone);
      burst(btn);
      F.vibrate([20, 60, 40]);
      F.toast(ps === 'in' ? (r.status === 'late' ? 'تم تسجيل حضورك (متأخر)' : 'تم تسجيل حضورك، يوماً موفقاً ✨') : 'تم تسجيل انصرافك، شكراً لجهودك 🌙', 'ok');
      setTimeout(async () => { try { await loadMe(); } catch (e) {} if (state.tab === 'home') render(); }, 1600);
    } catch (e) {
      btn.classList.remove('loading');
      $('.lbl', btn).textContent = ps === 'in' ? 'تسجيل الحضور' : 'تسجيل الانصراف';
      btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
      F.vibrate([40, 50, 40]);
      if (e.code === 'unauthorized') return logout(true);
      F.toast(F.errorText(e), 'bad');
      updateLoc();
      if (/^already_|^not_checked/.test(e.code || '')) refresh();
    }
  }

  /* ───────── selfie camera ───────── */
  // Opens the front camera inside the app (no gallery). Resolves { photo, site } or null.
  function selfieSheet(ps) {
    return new Promise((resolve) => {
      let stream = null, done = false, photo = null;
      const recent = (state.me.recent_sites || []);
      // Only today's own text is carried over (check-in → check-out). Older text is offered as a
      // suggestion but never filled in by itself, so a one-off note can't follow the employee every day.
      const lastSite = (ps === 'out' && state.me.today && state.me.today.in_site) || '';
      const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
      F.sheet(`
        <h3>${ps === 'in' ? 'تسجيل الحضور' : 'تسجيل الانصراف'}</h3>
        <p class="muted small" style="margin:-8px 0 14px">التقط صورة سيلفي الآن لإثبات تواجدك، وسيُحفظ موقعك الحالي معها</p>
        <div class="cam"><video id="camVideo" playsinline autoplay muted></video><img id="camShot" alt="" hidden>
          <div class="cam-ring"></div><div class="cam-msg" id="camMsg">جارٍ تشغيل الكاميرا…</div></div>
        <label class="field" style="margin-top:16px"><span>مكان العمل اليوم (اختياري)</span>
          <input class="input" id="camSite" list="siteList" maxlength="80" placeholder="مثال: مشروع حي النرجس" value="${F.esc(lastSite)}">
          <datalist id="siteList">${recent.map((x) => `<option value="${F.esc(x)}">`).join('')}</datalist></label>
        <input type="file" id="camFile" accept="image/*" capture="user" hidden>
        <div id="camActions"><button class="btn block" id="camSnap" disabled>${F.ICONS.camera} التقط الصورة</button></div>
        <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`,
      (el, close) => {
        const video = $('#camVideo', el), img = $('#camShot', el), msg = $('#camMsg', el), actions = $('#camActions', el);
        const snapBtn = () => $('#camSnap', el);
        const setShot = (dataUrl) => {
          photo = dataUrl;
          img.src = dataUrl; img.hidden = false; video.hidden = true; msg.hidden = true;
          stop();
          actions.innerHTML = `<div class="grid-2"><button class="btn ghost" id="camRetake">إعادة التصوير</button>
            <button class="btn" id="camOk">${F.ICONS.check} تأكيد ${ps === 'in' ? 'الحضور' : 'الانصراف'}</button></div>`;
          $('#camRetake', el).onclick = () => { photo = null; img.hidden = true; video.hidden = false; actions.innerHTML = `<button class="btn block" id="camSnap">${F.ICONS.camera} التقط الصورة</button>`; startCam(); };
          $('#camOk', el).onclick = () => { done = true; const site = $('#camSite', el).value.trim(); close(); resolve({ photo, site }); };
        };
        const useFileFallback = () => {
          msg.textContent = 'اضغط لفتح الكاميرا';
          actions.innerHTML = `<button class="btn block" id="camSnap">${F.ICONS.camera} فتح الكاميرا</button>`;
          snapBtn().onclick = () => $('#camFile', el).click();
          $('#camFile', el).onchange = async (ev) => {
            const f = ev.target.files && ev.target.files[0];
            if (!f) return;
            if (Date.now() - f.lastModified > 3 * 60e3) return F.toast('التقط صورة جديدة الآن، لا يمكن استخدام صورة قديمة', 'bad');
            const bmp = await loadImage(URL.createObjectURL(f));
            setShot(stamp(bmp, bmp.naturalWidth || bmp.width, bmp.naturalHeight || bmp.height, false));
          };
        };
        async function startCam() {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return useFileFallback();
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }, audio: false });
            if (done) return stop();
            video.srcObject = stream;
            await video.play().catch(() => {});
            msg.hidden = true;
            const b = snapBtn(); b.disabled = false;
            b.onclick = () => { if (!video.videoWidth) return; F.vibrate(15); setShot(stamp(video, video.videoWidth, video.videoHeight, true)); };
          } catch (err) {
            if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
              msg.textContent = F.errorText({ code: 'camera_denied' });
              F.toast(F.errorText({ code: 'camera_denied' }), 'bad');
            } else useFileFallback();
          }
        }
        startCam();
      }, () => { stop(); if (!done) resolve(null); });
    });
  }
  function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }
  // Crops to a square, draws the selfie (mirrored like the preview), and stamps the time and position on it.
  function stamp(source, w, h, mirror) {
    const size = 540, side = Math.min(w, h);
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const x = c.getContext('2d');
    x.save();
    if (mirror) { x.translate(size, 0); x.scale(-1, 1); }
    x.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    x.restore();
    const g = x.createLinearGradient(0, size - 90, 0, size);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.65)');
    x.fillStyle = g; x.fillRect(0, size - 90, size, 90);
    x.fillStyle = '#fff'; x.font = '600 18px system-ui, sans-serif'; x.textBaseline = 'bottom'; x.textAlign = 'center';
    const n = now();
    const when = n.toLocaleString('en-GB', { timeZone: state.me.timezone, dateStyle: 'medium', timeStyle: 'short' });
    x.fillText(when, size / 2, size - 44);
    if (state.pos) x.fillText(`${state.pos.lat.toFixed(5)}, ${state.pos.lng.toFixed(5)}  ±${Math.round(state.pos.acc || 0)}m`, size / 2, size - 20);
    return c.toDataURL('image/jpeg', 0.78);
  }

  function burst(btn) {
    const colors = ['#2dd4bf', '#d9a13b', '#f5d08a', '#16a34a', '#fb923c'];
    for (let i = 0; i < 18; i++) {
      const p = document.createElement('span');
      p.className = 'burst';
      p.style.setProperty('--a', (i * 20) + 'deg');
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 80) + 'ms';
      btn.appendChild(p);
      setTimeout(() => p.remove(), 1000);
    }
  }

  function historyView() {
    const me = state.me, tz = me.timezone;
    const hist = me.history || [];
    const late = hist.filter((h) => h.status === 'late').length;
    const n = now();
    const totalMs = hist.reduce((s, h) => s + workedMs(h, n), 0);
    const items = hist.map((h, i) => {
      const dur = h.last_in ? 'لم ينصرف' : F.fmtDuration(workedMs(h, n));
      const d = new Date(h.work_date + 'T12:00:00Z');
      return `<div class="item" style="animation-delay:${Math.min(i, 12) * 40}ms">
        <div class="avatar" style="flex-direction:column;line-height:1.1;font-size:15px">${d.getUTCDate()}<span class="tiny" style="font-size:10px;font-weight:600">${d.toLocaleDateString(F.LOCALE, { month: 'short', timeZone: 'UTC' })}</span></div>
        <div class="meta">
          <div class="t">${F.fmtDate(h.work_date, { month: undefined, day: undefined })}</div>
          <div class="s"><span class="num">${F.fmtTime(h.check_in, tz)}</span> ← <span class="num">${h.last_in ? '—' : F.fmtTime(h.check_out, tz)}</span> · ${dur}${h.in_site ? ' · ' + F.esc(h.in_site) : ''}</div>
        </div>
        ${F.statusPill(h.status)}
      </div>`;
    }).join('');
    return `
    <header class="hero"><div class="hero-top"><div><p class="sub">آخر 30 يوماً</p><h1>سجل الحضور</h1></div>
      <div class="row" style="gap:8px">${F.langSwitch('glass')}<button class="icon-btn" id="refreshBtn" aria-label="تحديث">${F.ICONS.refresh}</button></div></div></header>
    <div class="page">
      <div class="card lift"><div class="stats3">
        <div><div class="k">أيام الحضور</div><div class="v">${hist.length.toLocaleString(F.LOCALE)}</div></div>
        <div><div class="k">مرات التأخير</div><div class="v" style="color:var(--warn)">${late.toLocaleString(F.LOCALE)}</div></div>
        <div><div class="k">إجمالي الساعات</div><div class="v">${Math.round(totalMs / 36e5).toLocaleString(F.LOCALE)}</div></div>
      </div></div>
      <div class="section-title"><span>التفاصيل</span></div>
      ${hist.length ? `<div class="list">${items}</div>` : '<div class="card empty"><div class="ico">🗓️</div>لا توجد سجلات بعد<br><span class="small">ستظهر هنا بصمات الحضور والانصراف</span></div>'}
    </div>`;
  }

  /* ───────── medical excuses (photographed pages → one PDF) ───────── */
  const DOC_TITLES = ['عذر طبي', 'إجازة مرضية', 'تقرير طبي', 'مراجعة مستشفى', 'موعد طبي'];
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  function docsView() {
    const docs = state.docs;
    const items = (docs || []).map((d, i) => `<a class="item tap doc-item" href="${F.esc(d.url || '#')}" target="_blank" rel="noopener" style="animation-delay:${Math.min(i, 12) * 40}ms">
      <div class="avatar doc-ico">PDF</div>
      <div class="meta"><div class="t">${F.esc(d.title)}</div>
        <div class="s">${F.fmtDate(d.created_at, { year: 'numeric', weekday: undefined })} · <span class="num">${d.pages}</span> ${d.pages === 1 ? 'صفحة' : 'صفحات'} · <span class="num">${fmtSize(d.size_bytes)}</span></div></div>
      <span class="open-ico">${F.ICONS.doc}</span></a>`).join('');
    return `
    <header class="hero"><div class="hero-top"><div><p class="sub">صوّر العذر الطبي وارفعه PDF</p><h1>العذر الطبي</h1></div>
      <div class="row" style="gap:8px">${F.langSwitch('glass')}<button class="icon-btn" id="refreshBtn" aria-label="تحديث">${F.ICONS.refresh}</button></div></div></header>
    <div class="page">
      <div class="card lift center">
        <div class="scan-badge">${F.ICONS.camera}</div>
        <div class="bold" style="font-size:17px">رفع عذر طبي</div>
        <p class="muted small" style="margin:4px 0 14px">صوّر كل صفحة بالكاميرا، ونحوّلها لك إلى ملف PDF واحد</p>
        <button class="btn block" id="newDoc">${F.ICONS.camera} تصوير العذر الطبي</button>
      </div>
      <div class="section-title"><span>الأعذار المرفوعة</span>${docs ? `<span class="tiny muted">${docs.length}</span>` : ''}</div>
      ${!docs ? '<div class="card"><div class="skel" style="height:56px"></div><div class="skel" style="height:56px;margin-top:10px"></div></div>'
        : docs.length ? `<div class="list">${items}</div>` : '<div class="card empty"><div class="ico">📄</div>لم ترفع أي عذر طبي بعد</div>'}
    </div>`;
  }
  async function mountDocs(force) {
    $('#newDoc').onclick = scanSheet;
    if (state.docs && !force) return;
    try {
      state.docs = await F.rpc('alfikr_emp_docs', { p_token: state.token });
      if (state.tab === 'docs') { $('#view').innerHTML = docsView(); $('#newDoc').onclick = scanSheet; const r = $('#refreshBtn'); if (r) r.onclick = () => mountDocs(true); }
    } catch (e) { if (e.code === 'unauthorized') return logout(true); F.toast(F.errorText(e), 'bad'); }
  }

  // Document scanner: rear camera, capture page by page (or pick photos), then build one PDF and upload.
  function scanSheet() {
    const pages = [];
    let stream = null, done = false;
    const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
    F.sheet(`
      <h3>تصوير العذر الطبي</h3>
      <div class="scan-cam"><video id="scanVideo" playsinline autoplay muted></video><div class="scan-frame"></div>
        <div class="cam-msg" id="scanMsg">جارٍ تشغيل الكاميرا…</div><span class="scan-count" id="scanCount" hidden></span></div>
      <div class="grid-2" style="margin-top:12px">
        <button class="btn" id="scanSnap" disabled>${F.ICONS.camera} التقاط صفحة</button>
        <button class="btn ghost" id="scanPick">${F.ICONS.image} من الصور</button>
      </div>
      <input type="file" id="scanFile" accept="image/*" multiple hidden>
      <div class="thumbs" id="scanThumbs"></div>
      <label class="field" style="margin-top:14px"><span>اسم المستند *</span>
        <input class="input" id="docTitle" list="docTitles" maxlength="100" placeholder="مثال: إجازة مرضية">
        <datalist id="docTitles">${DOC_TITLES.map((t) => `<option value="${t}">`).join('')}</datalist></label>
      <label class="field"><span>ملاحظة (اختياري)</span><input class="input" id="docNote" maxlength="300"></label>
      <button class="btn block" id="docUpload" disabled>${F.ICONS.upload} حفظ كـ PDF ورفع</button>
      <button class="btn ghost block" data-close style="margin-top:10px">إلغاء</button>`,
    (el, close) => {
      const video = $('#scanVideo', el), msg = $('#scanMsg', el), thumbs = $('#scanThumbs', el), count = $('#scanCount', el);
      const upBtn = $('#docUpload', el), title = $('#docTitle', el);
      const refreshUi = () => {
        thumbs.innerHTML = pages.map((p, i) => `<div class="thumb"><img src="${p.dataUrl}" alt=""><span class="num">${i + 1}</span><button type="button" data-rm="${i}" aria-label="حذف الصفحة">×</button></div>`).join('');
        thumbs.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { pages.splice(Number(b.dataset.rm), 1); refreshUi(); });
        count.hidden = !pages.length;
        count.textContent = pages.length;
        upBtn.disabled = !pages.length || !title.value.trim();
      };
      title.oninput = refreshUi;
      const add = (p) => { pages.push(p); refreshUi(); F.vibrate(15); thumbs.scrollLeft = F.lang === 'en' ? thumbs.scrollWidth : -thumbs.scrollWidth; };
      (async () => {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = 'استخدم «من الصور» لإضافة الصفحات'; return; }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
          if (done) return stop();
          video.srcObject = stream;
          await video.play().catch(() => {});
          msg.hidden = true;
          const snap = $('#scanSnap', el);
          snap.disabled = false;
          snap.onclick = () => {
            if (!video.videoWidth) return;
            el.querySelector('.scan-cam').classList.remove('flash'); void el.offsetWidth; el.querySelector('.scan-cam').classList.add('flash');
            add(FikrPdf.pageFromSource(video, video.videoWidth, video.videoHeight, 1600));
          };
        } catch (err) {
          msg.textContent = err && err.name === 'NotAllowedError' ? F.errorText({ code: 'camera_denied' }) : 'استخدم «من الصور» لإضافة الصفحات';
        }
      })();
      $('#scanPick', el).onclick = () => $('#scanFile', el).click();
      $('#scanFile', el).onchange = async (ev) => {
        for (const f of Array.from(ev.target.files || [])) {
          try {
            const img = await loadImage(URL.createObjectURL(f));
            add(FikrPdf.pageFromSource(img, img.naturalWidth, img.naturalHeight, 1600));
          } catch (e) {}
        }
        ev.target.value = '';
      };
      upBtn.onclick = async () => {
        if (!pages.length || !title.value.trim()) return;
        F.busy(upBtn, true);
        try {
          const blob = FikrPdf.build(pages);
          if (blob.size > 12 * 1024 * 1024) throw { code: 'pdf_too_large' };
          const pdf = await FikrPdf.toDataUrl(blob);
          await F.rpc('alfikr_emp_upload_doc', { p_token: state.token, p_title: title.value.trim(), p_note: $('#docNote', el).value.trim(), p_pages: pages.length, p_pdf: pdf });
          done = true;
          close();
          F.toast('تم رفع الملف بنجاح ✓', 'ok');
          F.vibrate([20, 60, 40]);
          state.docs = null;
          if (state.tab === 'docs') { render(); }
        } catch (e) {
          F.busy(upBtn, false);
          if (e.code === 'unauthorized') { close(); return logout(true); }
          F.toast(F.errorText(e), 'bad');
        }
      };
    }, () => { done = true; stop(); });
  }

  function profileView() {
    const me = state.me, e = me.employee;
    const kv = (k, v) => (v ? `<div class="kv"><span class="k">${k}</span><span class="v">${v}</span></div>` : '');
    return `
    <header class="hero profile-head">
      <div class="avatar lg">${F.esc(F.initials(e.name))}</div>
      <h1>${F.esc(e.name)}</h1>
      <p class="sub">${F.esc(e.job_title || 'موظف')}${e.department ? ' · ' + F.esc(e.department) : ''}</p>
    </header>
    <div class="page">
      <div class="card lift">
        ${kv('رقم الهوية / الإقامة', e.national_id ? `<span class="num">${F.esc(e.national_id)}</span>` : '')}
        ${kv('الجوال', e.phone ? `<span class="num">${F.esc(e.phone)}</span>` : '')}
        ${kv('الرقم الوظيفي', `<span class="num">${F.esc(e.code)}</span>`)}
        ${kv('الجهة', F.esc(me.company))}
        ${kv('القسم', F.esc(e.department))}
        ${kv('وقت الدوام', `<span class="num">${F.fmtHM(e.shift_start)} – ${F.fmtHM(e.shift_end)}</span>`)}
        ${kv('مهلة التأخير', `${me.grace_minutes} دقيقة`)}
      </div>
      <div class="card">
        <div class="row between"><div><div class="bold">اللغة</div><div class="muted small">اختر لغة التطبيق</div></div>${F.langSwitch('lg')}</div>
      </div>
      <div class="card">
        <div class="row"><div style="flex:1"><div class="bold">أضف التطبيق للشاشة الرئيسية</div>
        <div class="muted small">من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية» للوصول السريع</div></div><img src="assets/logo.svg" width="40" height="40" alt=""></div>
      </div>
      <button class="btn soft-danger block" id="logoutBtn" style="margin-top:16px">${F.ICONS.logout.replace('<svg', '<svg width="20" height="20"')} تسجيل الخروج</button>
      <p class="center tiny muted" style="margin-top:18px">الفكر الصاعد · نظام الحضور والانصراف</p>
    </div>`;
  }

  // Re-draw the current screen in the newly chosen language.
  window.addEventListener('fikr:lang', () => {
    if (wantsAppScreen()) return showGetApp();
    if (state.me && !$('#app').classList.contains('hidden')) render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.token || !state.me) return;
    refresh();
    // back from the phone's Settings → check location again without a reload
    if (state.geo !== 'ok') autoGeo(true);
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted && state.me && state.geo !== 'ok') autoGeo(true); });

  boot();
})();
