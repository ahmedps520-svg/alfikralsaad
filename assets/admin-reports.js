/* الفكر الصاعد — admin reports: Excel exports, payroll summary, employee import, printable sheets.
 * Loaded after admin.js and registers itself on FikrAdmin.reports.
 */
(function () {
  const F = window.Fikr, A = window.FikrAdmin, X = window.FikrXlsx;
  const $ = (s, el) => (el || document).querySelector(s);
  const T = F.T;
  const rtl = () => F.lang !== 'en';

  /* ───────── shared calculations ───────── */
  const toMin = (hm) => { const [h, m] = String(hm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const shiftMinutes = (e) => ((toMin(e.shift_end) - toMin(e.shift_start)) + 1440) % 1440 || 1440;
  function localMinutes(iso) {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: A.state.tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const g = (t) => Number((p.find((x) => x.type === t) || {}).value || 0);
    return (g('hour') % 24) * 60 + g('minute');
  }
  const clock = (iso) => (iso ? F.fmtTime(iso, A.state.tz) : ''); // 12-hour: 6:30 ص
  const weekday = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(F.LOCALE, { weekday: 'long', timeZone: 'UTC' });
  // Minutes late for a first check-in; 0 when inside the grace period.
  function lateMinutes(iso, shiftStart, grace) {
    let diff = localMinutes(iso) - toMin(shiftStart);
    if (diff < -720) diff += 1440;
    return diff > grace ? diff : 0;
  }
  // Lateness is counted only when the system recorded the employee late at check-in, so a later change
  // of shift never turns an on-time day into a late one. The minutes use the shift in the employee's file.
  const dayLate = (status, iso, shiftStart, grace) => (status === 'present' || !shiftStart ? 0 : lateMinutes(iso, shiftStart, grace));
  const localDate = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: A.state.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const hhmm = (mins) => { const m = Math.max(0, Math.round(mins)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const decimalHours = (mins) => Math.round((Math.max(0, mins) / 60) * 100) / 100;
  // Where the selfie was really taken (GPS), linked to the map. Staff housing is named and marked.
  // The employee's own typed note is kept in its own column, never shown as the location.
  const sitePlace = (p) => {
    if (!p || p.lat == null) return '';
    const text = p.housing ? `🏠 ${p.housing.name}` : `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`;
    return { text, url: `https://maps.google.com/?q=${p.lat},${p.lng}` };
  };
  const housingNote = (h) => (h ? `${T('بصمة من')} ${h.name}` : '');

  // Every print in the chosen range, oldest first (photo links are skipped, so this is fast).
  async function allPunches(from, to, employee, noSearch) {
    let all = [], before = null;
    const search = (!noSearch && (A.state.recQ || '').trim()) || null; // the employee search on the prints page
    for (let i = 0; i < 60; i++) {
      const res = await A.call('alfikr_admin_punches', { p_from: from || null, p_to: to || null, p_employee: employee || null, p_q: search, p_limit: 500, p_photos: false, p_before: before });
      all = all.concat(res.items);
      before = res.next_before;
      if (!before) break;
    }
    return all.sort((a, b) => (a.at < b.at ? -1 : 1));
  }
  // Groups prints by employee + day, and pairs each check-in with the check-out after it.
  function dayGroups(punches) {
    const groups = new Map();
    punches.forEach((p) => {
      const k = p.employee_id + '|' + p.work_date;
      if (!groups.has(k)) groups.set(k, { employee_id: p.employee_id, work_date: p.work_date, name: p.name, status: p.day_status || null, punches: [], pairs: [] });
      groups.get(k).punches.push(p);
    });
    groups.forEach((g) => {
      let open = null;
      g.punches.forEach((p) => {
        if (p.type === 'in') { if (open) g.pairs.push({ in: open, out: null }); open = p; }
        else { g.pairs.push({ in: open, out: p }); open = null; }
      });
      if (open) g.pairs.push({ in: open, out: null });
    });
    return Array.from(groups.values());
  }
  const pairMinutes = (pair, today) => {
    if (!pair.in) return 0;
    if (pair.out) return Math.max(0, (Date.parse(pair.out.at) - Date.parse(pair.in.at)) / 60000);
    return pair.in.work_date === today ? Math.max(0, (Date.now() - Date.parse(pair.in.at)) / 60000) : 0; // still at work today
  };

  // One row per employee per day: all prints in one cell, first check-in, last check-out, total.
  function dayRows(punches) {
    const s = A.state, today = F.todayISO(s.tz);
    const emps = new Map(s.list.employees.map((e) => [e.id, e]));
    const grace = Number(s.list.settings.grace_minutes) || 0;
    return dayGroups(punches).sort((a, b) => (a.work_date === b.work_date ? a.name.localeCompare(b.name, 'ar') : a.work_date < b.work_date ? -1 : 1)).map((g) => {
      const e = emps.get(g.employee_id) || {};
      const firstIn = g.punches.find((p) => p.type === 'in');
      const last = g.punches[g.punches.length - 1];
      const lastOut = last.type === 'out' ? last : null;
      const minutes = g.pairs.reduce((sum, pair) => sum + pairMinutes(pair, today), 0);
      return {
        g, e, firstIn, lastOut, minutes,
        late: firstIn && !A.isOffDay(g.work_date) ? dayLate(g.status, firstIn.at, e.shift_start, grace) : 0,
        // the recorded status doesn't fit the current shift: the employee had other hours that day
        otherShift: !!(g.status && firstIn && e.shift_start && (g.status === 'late') !== (lateMinutes(firstIn.at, e.shift_start, grace) > 0)),
        missingOut: last.type === 'in' && g.work_date < today,
        weak: g.punches.some(A.isWeakGps),
        off: A.isOffDay(g.work_date),
        sites: Array.from(new Set(g.punches.map((p) => (p.site || '').trim()).filter(Boolean))),
        housing: (g.punches.find((p) => p.housing) || {}).housing || null,
        car: g.punches.some((p) => p.car),
      };
    });
  }
  // Total lateness per employee, each employee once (never repeated on the day rows): most late first.
  function lateTotals(rows) {
    const by = new Map();
    rows.forEach((r) => {
      if (!r.late) return;
      const t = by.get(r.g.employee_id) || { name: r.g.name, e: r.e, days: 0, mins: 0 };
      t.days++; t.mins += r.late; by.set(r.g.employee_id, t);
    });
    return Array.from(by.values()).sort((a, b) => b.mins - a.mins || String(a.name).localeCompare(String(b.name), 'ar'));
  }
  const lateTable = (totals, title, withAbsent) => (totals.length ? `<h2 class="p-h2">${title}</h2>
    <table><thead><tr>${['#', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', ...(withAbsent ? ['أيام الغياب'] : []), 'أيام التأخير', 'إجمالي التأخير'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
    ${totals.map((t, i) => `<tr><td class="num">${i + 1}</td><td>${F.esc(t.name)}</td><td class="num">${F.esc(t.e.national_id || '')}</td><td>${F.esc(t.e.department || '—')}</td>${withAbsent ? `<td class="num">${t.absent || '—'}</td>` : ''}<td class="num">${t.days || '—'}</td><td class="num">${t.mins ? hhmm(t.mins) : '—'}</td></tr>`).join('')}</tbody></table>` : '');
  // The same with the absent days added: everyone who was late or absent, most absent first.
  function dayTotals(rows, absent) {
    const by = new Map(lateTotals(rows).map((t) => [t.e.id || t.name, { ...t, absent: 0 }]));
    absent.forEach(({ e }) => {
      if (!by.has(e.id)) by.set(e.id, { name: e.name, e, days: 0, mins: 0, absent: 0 });
      by.get(e.id).absent++;
    });
    return Array.from(by.values()).sort((a, b) => b.absent - a.absent || b.mins - a.mins || String(a.name).localeCompare(String(b.name), 'ar'));
  }
  // Per-employee totals for [from, to]: work days, present, absent, late days/minutes, worked, overtime.
  // Weekends come from Settings; an employee isn't counted absent before the day they were added,
  // and today isn't counted absent until the day is over.
  function summarize(people, groups, from, to) {
    const s = A.state, today = F.todayISO(s.tz);
    const grace = Number(s.list.settings.grace_minutes) || 0;
    const weekend = new Set(s.list.settings.weekend_days || []);
    const byEmp = new Map();
    groups.forEach((g) => {
      if (g.work_date < from || g.work_date > to) return;
      if (!byEmp.has(g.employee_id)) byEmp.set(g.employee_id, new Map());
      byEmp.get(g.employee_id).set(g.work_date, g);
    });
    return people.map((e) => {
      const days = byEmp.get(e.id) || new Map();
      const sched = shiftMinutes(e);
      const joined = e.created_at ? localDate(e.created_at) : from;
      const left = e.active ? '' : Array.from(days.keys()).sort().pop() || from; // no longer working here: nothing counts after the last print
      const t = { e, workDays: 0, present: 0, absent: 0, lateDays: 0, lateMins: 0, worked: 0, overtime: 0, missing: 0, off: 0 };
      for (let d = from; d <= to; d = F.addDays(d, 1)) {
        const off = weekend.has(new Date(d + 'T12:00:00Z').getUTCDay());
        const g = days.get(d);
        if (left && d > left) break;
        if (off && d <= today && (g || d >= joined)) t.off++;
        if (!g) {
          if (!off && d >= joined && d < today) { t.workDays++; t.absent++; }
          continue;
        }
        if (!off) t.workDays++;
        t.present++;
        const firstIn = g.punches.find((p) => p.type === 'in');
        if (firstIn && !off && e.shift_start) { const l = dayLate(g.status, firstIn.at, e.shift_start, grace); if (l) { t.lateDays++; t.lateMins += l; } }
        const mins = g.pairs.reduce((sum, pair) => sum + pairMinutes(pair, today), 0);
        t.worked += mins;
        t.overtime += off ? mins : Math.max(0, mins - sched);
        if (d < today && g.pairs.some((pair) => pair.in && !pair.out)) t.missing++;
      }
      return t;
    });
  }
  // Weekly days off (Friday, from Settings) are listed in every attendance report as «إجازة أسبوعية»,
  // one row per employee, so the dates run without gaps. They are never counted as absence.
  const OFF_LABEL = 'إجازة أسبوعية';
  function offDays(people, groups, from, to) {
    const today = F.todayISO(A.state.tz);
    const seen = new Set(), last = new Map();
    groups.forEach((g) => {
      seen.add(g.employee_id + '|' + g.work_date);
      if (!last.has(g.employee_id) || g.work_date > last.get(g.employee_id)) last.set(g.employee_id, g.work_date);
    });
    const out = [];
    for (let d = from; d <= to && d <= today; d = F.addDays(d, 1)) {
      if (!A.isOffDay(d)) continue;
      people.forEach((e) => {
        if (seen.has(e.id + '|' + d) || (e.created_at && d < localDate(e.created_at))) return;
        if (!e.active && !(last.get(e.id) > d)) return; // no longer working here
        out.push({ d, e });
      });
    }
    return out;
  }
  // "أيام الإجازة (الجمعة)"
  const offHeader = () => {
    const names = (A.state.list.settings.weekend_days || []).map((n) => A.dayName(n)).join(' · ');
    return T('أيام الإجازة') + (names ? ` (${names})` : '');
  };
  const byDayName = (a, b) => (a.d === b.d ? String(a.name).localeCompare(String(b.name), 'ar') : a.d < b.d ? -1 : 1);
  // Who the summary covers: the chosen employee, or everyone matching the prints-page search,
  // or every active employee (plus anyone inactive who has prints in the period).
  function summaryPeople(groups) {
    const s = A.state;
    const withPrints = new Set(groups.map((g) => g.employee_id));
    const q = (s.recQ || '').trim().toLowerCase(), qd = A.toDigits(q);
    return s.list.employees.filter((e) => {
      if (s.recEmp) return e.id === s.recEmp;
      if (q) return withPrints.has(e.id) || String(e.name || '').toLowerCase().includes(q) ||
        (qd.length >= 3 && [e.national_id, e.phone].some((x) => A.toDigits(x).includes(qd)));
      return e.active || withPrints.has(e.id);
    }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  }
  const monthLabel = (ym) => new Date(ym + '-15T12:00:00Z').toLocaleDateString(F.LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

  const CAR_NOTE = 'بصمة من داخل السيارة';
  const printsText = (g) => g.punches.map((p) => `${T(p.type === 'in' ? 'حضور' : 'انصراف')} ${clock(p.at)}`).join(' · ');
  const rowNotes = (r) => [r.car ? CAR_NOTE : '', r.off ? 'عمل في عطلة' : '', r.missingOut ? 'نسي الانصراف' : '', r.weak ? 'GPS ضعيف' : ''].filter(Boolean);
  // Every note for a day row, translated: housing first (it matters most), then the audit notes and the employee's text.
  const rowNotesText = (r) => [housingNote(r.housing)].concat(rowNotes(r).map(T), r.sites.length ? [`${T('ملاحظة الموظف')}: ${r.sites.join(' · ')}`] : []).filter(Boolean).join(' · ');
  // Absent days: working days in [from, to] with no print, from the day the employee was added.
  // Today counts only once the shift (plus the grace period) has started; the Excel file leaves today
  // out, like the monthly totals beside it.
  function absentDays(people, groups, from, to, includeToday = true) {
    const s = A.state, today = F.todayISO(s.tz);
    const grace = Number(s.list.settings.grace_minutes) || 0;
    const weekend = new Set(s.list.settings.weekend_days || []);
    const seen = new Set(), last = new Map();
    groups.forEach((g) => {
      seen.add(g.employee_id + '|' + g.work_date);
      if (!last.has(g.employee_id) || g.work_date > last.get(g.employee_id)) last.set(g.employee_id, g.work_date);
    });
    const nowMin = localMinutes(new Date().toISOString());
    const out = [];
    for (let d = from; d <= to && (includeToday ? d <= today : d < today); d = F.addDays(d, 1)) {
      if (weekend.has(new Date(d + 'T12:00:00Z').getUTCDay())) continue;
      people.forEach((e) => {
        if (!e.active && !(last.get(e.id) > d)) return; // no longer working here
        const joined = e.created_at ? localDate(e.created_at) : from;
        if (d < joined || seen.has(e.id + '|' + d)) return;
        if (d === today && (!e.shift_start || nowMin <= toMin(e.shift_start) + grace)) return;
        out.push({ d, e });
      });
    }
    return out;
  }

  /* ───────── Excel: attendance ───────── */
  async function exportAttendance(btn) {
    F.busy(btn, true);
    try {
      const s = A.state;
      await A.ensureList();
      const punches = await allPunches(s.recFrom, s.recTo, s.recEmp);
      if (!punches.length && !s.recFrom) return F.toast('لا توجد بصمات في هذه الفترة', 'bad');
      const emps = new Map(s.list.employees.map((e) => [e.id, e]));
      const today = F.todayISO(s.tz);
      // Monthly totals per employee (one row per employee per month in the chosen period).
      const groups = dayGroups(punches);
      const from = s.recFrom || punches[0].work_date.slice(0, 8) + '01'; // whole months when no start date is chosen
      const to = s.recTo && s.recTo < today ? s.recTo : today;
      const people = summaryPeople(groups);
      const offs = offDays(people, groups, from, to);
      if (!punches.length && !offs.length && !absentDays(people, groups, from, to, false).length) return F.toast('لا توجد بصمات في هذه الفترة', 'bad');
      const totals = lateTotals(dayRows(punches));
      const absentList = absentDays(people, groups, from, to, false);
      const daily = dayRows(punches).map((r) => ({ d: r.g.work_date, name: r.g.name, row: [
        r.g.work_date, weekday(r.g.work_date), r.g.name, r.e.national_id || '', r.e.phone || '', r.e.department || '',
        printsText(r.g), r.firstIn ? clock(r.firstIn.at) : '', sitePlace(r.firstIn), r.lastOut ? clock(r.lastOut.at) : '', sitePlace(r.lastOut),
        r.minutes ? hhmm(r.minutes) : '', r.late ? hhmm(r.late) : '', r.g.punches.length, rowNotesText(r),
      ] })).concat(offs.map(({ d, e }) => ({ d, name: e.name, row: [
        d, weekday(d), e.name, e.national_id || '', e.phone || '', e.department || '', T(OFF_LABEL), '', '', '', '', '', '', 0, T(OFF_LABEL),
      ] })), absentList.map(({ d, e }) => ({ d, name: e.name, row: [
        d, weekday(d), e.name, e.national_id || '', e.phone || '', e.department || '', T('غائب'), '', '', '', '', '', '', 0, T('غائب'),
      ] }))).sort(byDayName).map((x) => x.row);
      // the total comes once per employee, under the days
      dayTotals(dayRows(punches), absentList).forEach((t) => daily.push(X.totalRow([T('إجمالي الموظف'), '', t.name, t.e.national_id || '', t.e.phone || '', t.e.department || '', '', '', '', '', '', '', hhmm(t.mins), '', `${T('أيام الغياب')}: ${t.absent} · ${T('أيام التأخير')}: ${t.days}`])));
      const late = dayRows(punches).filter((r) => r.late).map((r) => [
        r.g.work_date, weekday(r.g.work_date), r.g.name, r.e.national_id || '', r.e.department || '', F.fmtHM(r.e.shift_start, true),
        clock(r.firstIn.at), hhmm(r.late), r.late, [housingNote(r.housing), r.car ? T(CAR_NOTE) : ''].filter(Boolean).join(' · '),
      ]);
      totals.forEach((t) => late.push(X.totalRow([T('إجمالي التأخير'), '', t.name, t.e.national_id || '', t.e.department || '', '', '', hhmm(t.mins), t.mins, `${T('أيام التأخير')}: ${t.days}`])));
      const raw = punches.map((p) => {
        const e = emps.get(p.employee_id) || {};
        return [p.work_date, weekday(p.work_date), clock(p.at), p.name, e.national_id || p.national_id || '', e.phone || p.phone || '', e.department || '',
          T(p.type === 'in' ? 'حضور' : 'انصراف'), sitePlace(p), p.lat != null ? Number(p.lat) : '', p.lng != null ? Number(p.lng) : '', p.accuracy != null ? Number(p.accuracy) : '',
          housingNote(p.housing), p.car ? T('نعم') : '', (p.site || '').trim()];
      });
      const absent = absentList.slice().sort((a, b) => (a.d === b.d ? String(a.e.name).localeCompare(String(b.e.name), 'ar') : a.d < b.d ? -1 : 1))
        .map(({ d, e }) => [d, weekday(d), e.name, e.national_id || '', e.phone || '', e.department || '', `${F.fmtHM(e.shift_start, true)} - ${F.fmtHM(e.shift_end, true)}`]);
      const monthly = [];
      for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = F.addDays(monthEnd(ym), 1).slice(0, 7)) {
        const mFrom = ym + '-01' < from ? from : ym + '-01';
        const mTo = monthEnd(ym) > to ? to : monthEnd(ym);
        summarize(people, groups, mFrom, mTo).forEach((t) => monthly.push([
          monthLabel(ym), t.e.code || '', t.e.name, t.e.national_id || '', t.e.department || '', `${F.fmtHM(t.e.shift_start, true)} - ${F.fmtHM(t.e.shift_end, true)}`,
          t.workDays, t.present, t.absent, t.off, t.lateDays, hhmm(t.lateMins), decimalHours(t.lateMins), hhmm(t.worked), mFrom, mTo,
        ]));
      }
      X.download(`attendance_${s.recFrom || 'all'}_${s.recTo || today}.xlsx`, [
        { name: T('الإجمالي الشهري'), rtl: rtl(), rows: monthly, widths: [16, 12, 28, 16, 16, 15, 11, 11, 11, 20, 12, 14, 14, 14, 12, 12],
          headers: ['الشهر', 'الرقم الوظيفي', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'الدوام', 'أيام العمل', 'أيام الحضور', 'أيام الغياب',
            offHeader(), 'أيام التأخير', 'إجمالي التأخير (س:د)', 'إجمالي التأخير (عشري)', 'ساعات العمل (س:د)', 'من', 'إلى'].map(T) },
        { name: T('الحضور والانصراف'), rtl: rtl(), rows: daily, widths: [18, 11, 26, 15, 14, 16, 46, 10, 26, 10, 26, 14, 16, 12, 30],
          headers: ['التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'الجوال', 'القسم', 'البصمات', 'أول حضور', 'موقع الحضور', 'آخر انصراف', 'موقع الانصراف', 'مدة العمل (س:د)', 'التأخير (س:د)', 'عدد البصمات', 'ملاحظات'].map(T) },
        { name: T('المتأخرين'), rtl: rtl(), rows: late, widths: [18, 13, 28, 22, 16, 14, 12, 18, 14, 30],
          headers: ['التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'بداية الدوام', 'أول حضور', 'مدة التأخير (س:د)', 'دقائق التأخير', 'ملاحظات'].map(T) },
        { name: T('الغياب'), rtl: rtl(), rows: absent, widths: [12, 13, 28, 22, 14, 16, 22],
          headers: ['التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'الجوال', 'القسم', 'الدوام'].map(T) },
        { name: T('كل البصمات'), rtl: rtl(), rows: raw,
          headers: ['التاريخ', 'يوم الأسبوع', 'الوقت', 'الاسم', 'رقم الهوية / الإقامة', 'الجوال', 'القسم', 'النوع', 'الموقع', 'خط العرض', 'خط الطول', 'الدقة (م)', 'سكن الموظفين', 'داخل السيارة', 'ملاحظة الموظف'].map(T) },
      ]);
      F.toast('تم تصدير الملف', 'ok');
    } catch (e) { A.fail(e); } finally { F.busy(btn, false); }
  }

  /* ───────── Excel: payroll summary ───────── */
  async function exportPayroll(btn) {
    F.busy(btn, true);
    try {
      const s = A.state;
      await A.ensureList();
      const today = F.todayISO(s.tz);
      const from = s.recFrom || today.slice(0, 8) + '01';
      const to = s.recTo && s.recTo < today ? s.recTo : today;
      if (from > to) return F.toast('لا توجد بصمات في هذه الفترة', 'bad');
      const punches = await allPunches(from, to, s.recEmp);
      const groups = dayGroups(punches);
      const rows = summarize(summaryPeople(groups), groups, from, to).map((t) => [
        t.e.code || '', t.e.name, t.e.national_id || '', t.e.phone || '', t.e.job_title || '', t.e.department || '', `${F.fmtHM(t.e.shift_start, true)} - ${F.fmtHM(t.e.shift_end, true)}`,
        from, to, t.workDays, t.present, t.absent, t.off, t.lateDays, t.lateMins, hhmm(t.lateMins), decimalHours(t.lateMins),
        hhmm(t.worked), decimalHours(t.worked), hhmm(t.overtime), decimalHours(t.overtime), t.missing]);
      const notes = [
        'أيام العمل: أيام الفترة بدون أيام العطلة الأسبوعية المحددة في الإعدادات، ومن تاريخ إضافة الموظف.',
        'أيام الغياب: أيام العمل التي لم يسجّل فيها الموظف أي بصمة (لا يُحسب اليوم الحالي غياباً قبل انتهائه).',
        'أيام الإجازة: أيام العطلة الأسبوعية في الفترة، ولا تُحسب غياباً ولا ضمن أيام العمل.',
        'التأخير: يُحسب من أول حضور في اليوم مقارنةً ببداية دوام الموظف الحالية، إذا تجاوز مهلة التأخير. اليوم المسجّل «في الوقت» عند البصمة لا يُحسب تأخيراً حتى لو تغيّر الدوام بعده.',
        'ساعات العمل: مجموع الفترات بين كل حضور والانصراف الذي يليه. الحضور بلا انصراف في يوم سابق لا تُحسب مدته ويُعدّ «نسيان انصراف».',
        'الساعات الإضافية: ما زاد على مدة الدوام اليومية، وكل ساعات العمل في أيام العطلة.',
      ];
      X.download(`payroll_${from}_${to}.xlsx`, [
        { name: T('ملخص الرواتب'), rtl: rtl(), rows,
          headers: ['الرقم الوظيفي', 'الاسم', 'رقم الهوية / الإقامة', 'الجوال', 'المسمى الوظيفي', 'القسم', 'الدوام', 'من', 'إلى', 'أيام العمل', 'أيام الحضور', 'أيام الغياب',
            offHeader(), 'أيام التأخير', 'دقائق التأخير', 'إجمالي التأخير (س:د)', 'إجمالي التأخير (عشري)', 'ساعات العمل (س:د)', 'ساعات العمل (عشري)', 'الساعات الإضافية (س:د)', 'الساعات الإضافية (عشري)', 'نسيان الانصراف'].map(T) },
        { name: T('طريقة الحساب'), rtl: rtl(), headers: [T('طريقة الحساب')], rows: notes.map((n) => [T(n)]), widths: [120] },
      ]);
      F.toast('تم تصدير الملف', 'ok');
    } catch (e) { A.fail(e); } finally { F.busy(btn, false); }
  }

  /* ───────── Excel: employees export + import ───────── */
  const EMP_HEADERS = ['الاسم الكامل', 'رقم الهوية / الإقامة', 'رقم الجوال', 'الرقم الوظيفي', 'المسمى الوظيفي', 'القسم', 'بداية الدوام', 'نهاية الدوام', 'الحالة', 'الرمز السري'];
  function exportEmployees(list) {
    if (!list.length) return F.toast('لا توجد نتائج', 'bad');
    X.download(`employees_${F.todayISO(A.state.tz)}.xlsx`, [{
      name: T('الموظفون'), rtl: rtl(), headers: EMP_HEADERS.map(T),
      rows: list.map((e) => [e.name, e.national_id || '', e.phone || '', e.code || '', e.job_title || '', e.department || '', F.fmtHM(e.shift_start, true), F.fmtHM(e.shift_end, true), T(e.active ? 'نشط' : 'موقوف'), e.pin || '']),
    }]);
    F.toast('تم تصدير الملف', 'ok');
  }
  function downloadTemplate() {
    const help = [
      'اكتب كل موظف في صف واحد في الورقة الأولى، ولا تغيّر عناوين الأعمدة.',
      'الاسم الكامل ورقم الهوية / الإقامة (10 أرقام) مطلوبان. رقم الهوية هو رقم دخول الموظف.',
      'رقم الجوال اختياري، ويُستخدم لتذكير الموظف عبر واتساب.',
      'بداية ونهاية الدوام بصيغة 08:00. إذا تُركت فارغة تكون 08:00 إلى 16:00.',
      'الحالة: نشط أو موقوف. إذا تُركت فارغة يكون الموظف نشطاً.',
      'الرمز السري من 4 إلى 8 أرقام. إذا تُرك فارغاً لموظف جديد يُنشأ رمز تلقائياً ويظهر في قائمة الموظفين.',
      'الموظف الموجود مسبقاً (نفس رقم الهوية) تُحدَّث بياناته، والخانات الفارغة لا تغيّر شيئاً.',
    ];
    X.download('employees_template.xlsx', [
      { name: T('الموظفون'), rtl: rtl(), headers: EMP_HEADERS.map(T), rows: [], widths: [28, 22, 16, 14, 20, 18, 14, 14, 12, 12] },
      { name: T('تعليمات'), rtl: rtl(), headers: [T('تعليمات')], rows: help.map((h) => [T(h)]), widths: [110] },
    ]);
  }

  // Column finder: the first unused column whose header contains one of the words.
  const COLS = [
    ['code', ['الوظيفي', 'employee no', 'emp no', 'code']],
    ['national_id', ['الهوية', 'الإقامة', 'الاقامة', 'iqama', 'national', 'id']],
    ['phone', ['الجوال', 'الهاتف', 'mobile', 'phone']],
    ['job_title', ['المسمى', 'job', 'title']],
    ['department', ['القسم', 'department', 'dept']],
    ['shift_start', ['بداية', 'start']],
    ['shift_end', ['نهاية', 'end']],
    ['active', ['الحالة', 'status', 'active']],
    ['pin', ['الرمز', 'pin']],
    ['name', ['الاسم', 'name']],
  ];
  function mapColumns(header) {
    const heads = header.map((h) => String(h).toLowerCase());
    const map = {}, used = new Set();
    COLS.forEach(([key, words]) => {
      const i = heads.findIndex((h, idx) => !used.has(idx) && words.some((w) => h.includes(w)));
      if (i >= 0) { map[key] = i; used.add(i); }
    });
    return map;
  }
  // Excel may hand back a time as a fraction of a day, "8:30", "08:30:00" or "8:30 PM".
  function cleanTime(v) {
    const s = String(v || '').replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    if (!s) return '';
    if (/^0?\.\d+$/.test(s) || s === '0') { const m = Math.round(Number(s) * 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
    const m = /^(\d{1,2})[:.](\d{2})/.exec(s);
    if (!m) return '';
    let h = Number(m[1]);
    if (/pm|م/i.test(s) && h < 12) h += 12;
    if (/am|ص/i.test(s) && h === 12) h = 0;
    return h < 24 && Number(m[2]) < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : '';
  }
  const isInactive = (v) => /موقوف|غير|inactive|suspend|^0$|^no$|^false$/i.test(String(v).trim());

  function importEmployees() {
    let ready = [];
    F.sheet(`<h3>استيراد الموظفين من Excel</h3>
      <p class="muted small" style="margin-top:-8px">أضف موظفين جدداً أو حدّث بيانات الحاليين دفعة واحدة من ملف Excel (‎.xlsx) أو CSV.</p>
      <button class="btn ghost block" type="button" id="imTpl">${F.ICONS.download} تحميل القالب</button>
      <label class="file-drop" for="imFile">${F.ICONS.upload}<span id="imName">اختر ملف Excel</span></label>
      <input type="file" id="imFile" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden>
      <div id="imPreview"></div>
      <button class="btn block" id="imRun" hidden style="margin-top:12px"></button>
      <button class="btn ghost block" data-close style="margin-top:10px">إغلاق</button>`, (el, close) => {
      const box = $('#imPreview', el), run = $('#imRun', el);
      $('#imTpl', el).onclick = downloadTemplate;
      $('#imFile', el).onchange = async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        $('#imName', el).textContent = file.name;
        run.hidden = true; ready = [];
        let rows;
        try { rows = await X.read(file); } catch (e) { box.innerHTML = '<div class="notice bad">تعذّرت قراءة الملف. احفظه بصيغة Excel (‎.xlsx) أو CSV وحاول مجدداً.</div>'; return; }
        if (rows.length < 2) { box.innerHTML = '<div class="notice bad">الملف لا يحتوي على بيانات.</div>'; return; }
        const col = mapColumns(rows[0]);
        if (col.name == null || col.national_id == null) { box.innerHTML = '<div class="notice bad">يجب أن يحتوي الملف على عمودي «الاسم الكامل» و«رقم الهوية / الإقامة». حمّل القالب واستخدمه.</div>'; return; }
        const emps = A.state.list.employees;
        const key9 = (p) => A.toDigits(p).slice(-9);
        const seen = new Set();
        const parsed = rows.slice(1).map((r, i) => {
          const cell = (k) => (col[k] == null ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim());
          const p = { name: cell('name'), national_id: A.toDigits(cell('national_id')) };
          const phone = cell('phone'); if (phone) p.phone = phone;
          ['code', 'job_title', 'department'].forEach((k) => { if (cell(k)) p[k] = cell(k); });
          ['shift_start', 'shift_end'].forEach((k) => { const t = cleanTime(cell(k)); if (t) p[k] = t; });
          if (cell('active')) p.active = !isInactive(cell('active'));
          const pin = A.toDigits(cell('pin')); if (pin) p.pin = pin;
          const existing = emps.find((e) => p.national_id && e.national_id === p.national_id)
            || (phone && key9(phone).length === 9 ? emps.find((e) => !e.national_id && e.phone && key9(e.phone) === key9(phone)) : null);
          let error = '';
          if (!p.name) error = 'missing_fields';
          else if (!/^\d{10}$/.test(p.national_id)) error = 'bad_national_id';
          else if (seen.has(p.national_id)) error = 'duplicate_national_id';
          else if (p.pin && !/^\d{4,8}$/.test(p.pin)) error = 'bad_pin';
          if (!error) seen.add(p.national_id);
          return { line: i + 2, p, existing, error };
        });
        ready = parsed.filter((x) => !x.error);
        const bad = parsed.filter((x) => x.error);
        const fresh = ready.filter((x) => !x.existing).length;
        box.innerHTML = `<div class="stats3 im-stats">
            <div><div class="k">جديد</div><div class="v" style="color:var(--ok)">${fresh}</div></div>
            <div><div class="k">تحديث بيانات</div><div class="v" style="color:var(--info)">${ready.length - fresh}</div></div>
            <div><div class="k">أخطاء</div><div class="v" style="color:var(--bad)">${bad.length}</div></div></div>
          ${bad.length ? `<div class="notice bad"><div>${bad.slice(0, 8).map((x) => `<div><span>صف</span> <b class="num">${x.line}</b> — <span>${F.esc(F.errorText({ code: x.error }))}</span></div>`).join('')}${bad.length > 8 ? '<div>…</div>' : ''}</div></div>` : ''}
          <div class="im-table"><table><thead><tr><th>الاسم</th><th>رقم الهوية / الإقامة</th><th>الدوام</th><th></th></tr></thead><tbody>
            ${ready.slice(0, 25).map((x) => `<tr><td>${F.esc(x.p.name)}</td><td class="num">${F.esc(x.p.national_id)}</td><td class="num">${F.esc(x.p.shift_start || (x.existing ? x.existing.shift_start : '08:00'))}–${F.esc(x.p.shift_end || (x.existing ? x.existing.shift_end : '16:00'))}</td>
              <td><span class="pill ${x.existing ? 'info' : 'ok'}">${x.existing ? 'تحديث بيانات' : 'جديد'}</span></td></tr>`).join('')}
          </tbody></table></div>${ready.length > 25 ? `<p class="tiny muted center">+ <span class="num">${ready.length - 25}</span></p>` : ''}`;
        if (ready.length) { run.hidden = false; run.innerHTML = `${F.ICONS.upload} <span>استيراد</span> <b class="num">${ready.length}</b> <span>موظف</span>`; }
      };
      run.onclick = async () => {
        F.busy(run, true);
        let created = 0, updated = 0;
        const failed = [];
        try {
          for (let i = 0; i < ready.length; i += 40) {
            const part = ready.slice(i, i + 40);
            const res = await A.call('alfikr_admin_import_employees', { p_rows: part.map((x) => x.p) });
            res.results.forEach((r, k) => {
              if (r.ok) { if (r.action === 'created') created++; else updated++; } else failed.push({ line: part[k].line, error: r.error });
            });
          }
          await A.refreshEmployees();
          run.hidden = true;
          box.innerHTML = `<div class="confirm-box"><div class="ico" style="background:var(--ok-bg);color:var(--ok)">✓</div><h3>تم الاستيراد</h3></div>
            <div class="stats3 im-stats">
              <div><div class="k">أُضيف</div><div class="v" style="color:var(--ok)">${created}</div></div>
              <div><div class="k">حُدِّث</div><div class="v" style="color:var(--info)">${updated}</div></div>
              <div><div class="k">تعذّر</div><div class="v" style="color:var(--bad)">${failed.length}</div></div></div>
            ${failed.length ? `<div class="notice bad"><div>${failed.slice(0, 10).map((x) => `<div><span>صف</span> <b class="num">${x.line}</b> — <span>${F.esc(F.errorText({ code: x.error }))}</span></div>`).join('')}</div></div>` : ''}
            ${created ? '<p class="tiny muted center">الرموز السرية للموظفين الجدد تظهر في قائمة الموظفين عند الضغط على «إظهار الرموز».</p>' : ''}`;
          F.toast('تم الاستيراد', 'ok');
        } catch (e) { A.fail(e); F.busy(run, false); }
      };
    });
  }

  /* ───────── printable sheets ───────── */
  function printHtml(html) {
    const area = $('#printArea');
    area.innerHTML = html;
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); area.innerHTML = ''; };
    window.addEventListener('afterprint', done, { once: true });
    setTimeout(() => window.print(), 150);
  }
  function printHead(title, lines, side) {
    const st = A.state.list.settings;
    const contact = [st.company_phone, st.company_email].filter(Boolean).map(F.esc).join(' · ');
    return `<div class="p-head"><div>
        <div class="p-company">${F.esc(st.company_name)}</div>
        <h1>${title}</h1>
        ${lines.map((l) => `<p>${l}</p>`).join('')}
      </div><div class="p-side">${contact ? `<div class="num">${contact}</div>` : ''}${side.map((x) => `<div>${x}</div>`).join('')}</div></div>`;
  }
  const printFoot = () => `<div class="p-foot"><div><span>اعتماد: الموارد البشرية</span><i></i></div><div><span>اعتماد: المدير العام</span><i></i></div></div>`;
  const kvText = (label, value) => `<span>${label}</span>: <b>${value}</b>`;

  async function printDaily(list) {
    try {
      await A.ensureList();
      const s = A.state, o = s.overview, tz = o.timezone;
      const grace = Number(s.list.settings.grace_minutes) || 0;
      const present = list.filter((r) => r.check_in).length;
      const late = list.filter((r) => r.status === 'late').length;
      const statusText = (r) => { const b = A.bucket(r); return b === 'off' ? OFF_LABEL : b === 'absent' ? 'غائب' : r.status === 'late' ? 'متأخر' : b === 'out' ? 'انصرف' : 'في الوقت'; };
      // Lateness of each employee from the start of the month up to this day.
      const shownIds = new Set(list.map((r) => r.id));
      const monthLate = lateTotals(dayRows(await allPunches(s.date.slice(0, 8) + '01', s.date, null, true)).filter((r) => shownIds.has(r.g.employee_id)));
      const late1 = (r) => (r.check_in && !A.isOffDay(s.date) ? dayLate(r.status, r.check_in, r.shift_start, grace) : 0);
      const filterNames = { in: 'في العمل', late: 'متأخر', absent: 'غائب', out: 'انصرف', off: OFF_LABEL, present: 'حاضر', housing: 'من السكن', car: 'من السيارة' };
      const off = list.filter((r) => A.bucket(r) === 'off').length;
      const filters = [
        s.deptFilter ? kvText('القسم', s.deptFilter === '__none__' ? '<span>بدون قسم</span>' : F.esc(s.deptFilter)) : '',
        s.siteFilter ? kvText('الموقع', F.esc(s.siteFilter)) : '',
        s.filter !== 'all' ? kvText('الحالة', `<span>${filterNames[s.filter]}</span>`) : '',
      ].filter(Boolean);
      printHtml(printHead('<span>كشف الحضور والانصراف اليومي</span>',
        [`${F.fmtDate(s.date, { year: 'numeric' })} <span class="num">(${s.date})</span>`].concat(filters.length ? [filters.join(' · ')] : []),
        [kvText('تاريخ الطباعة', `<span class="num">${F.todayISO(tz)}</span>`), kvText('مهلة التأخير', `<span class="num">${grace}</span> <span>د</span>`)]) + `
        <div class="p-sum">${[['العدد', list.length], ['حاضر', present], ['متأخر', late], ...(off ? [[OFF_LABEL, off]] : [['غائب', list.length - present]]), ['نسبة الحضور', off ? '—' : (list.length ? Math.round((present / list.length) * 100) : 0) + '%']]
          .map(([k, v]) => `<span><span>${k}</span> <b class="num">${v}</b></span>`).join('')}</div>
        <table><thead><tr>${['#', 'التاريخ', 'رقم الهوية / الإقامة', 'الاسم', 'القسم', 'الدوام', 'الحضور', 'الانصراف', 'التأخير', 'مدة العمل', 'الحالة', 'الموقع'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
        ${list.map((r, i) => `<tr><td class="num">${i + 1}</td><td class="num">${s.date}</td><td class="num">${F.esc(r.national_id || r.code || '')}</td><td><b>${F.esc(r.name)}</b></td><td>${F.esc(r.department || '—')}</td>
          <td class="num">${F.fmtHM(r.shift_start)} – ${F.fmtHM(r.shift_end)}</td><td class="num">${r.check_in ? F.fmtTime(r.check_in, tz) : '—'}</td><td class="num">${r.check_in && !r.last_in ? F.fmtTime(r.check_out, tz) : '—'}</td>
          <td class="num">${late1(r) ? hhmm(late1(r)) : '—'}</td><td>${r.check_in ? F.fmtDuration(A.workedMs(r)) : '—'}</td><td>${statusText(r)}</td><td>${r.in_housing || r.out_housing ? `<b class="p-bad">🏠 ${F.esc((r.in_housing || r.out_housing).name)}</b>` : r.car ? '<b class="p-bad">🚗 <span>من السيارة</span></b>' : F.esc(r.in_site || '')}</td></tr>`).join('')}
        </tbody></table>${lateTable(monthLate, 'إجمالي التأخير لكل موظف من أول الشهر')}${printFoot()}`);
    } catch (e) { A.fail(e); }
  }

  // Printed list of absent days (the «الغياب» filter on the prints page): the chosen dates,
  // or the last 7 days when none are chosen, at most 62 days.
  async function printAbsent() {
    const s = A.state, today = F.todayISO(s.tz);
    const to = s.recTo && s.recTo < today ? s.recTo : today;
    let from = s.recFrom || F.addDays(to, -6);
    if (F.addDays(from, 61) < to) from = F.addDays(to, -61);
    const punches = await allPunches(from, to, s.recEmp);
    const groups = dayGroups(punches);
    const rows = absentDays(summaryPeople(groups), groups, from, to);
    if (!rows.length) return F.toast('لا يوجد غياب في هذه الفترة', 'ok');
    const people = new Set(rows.map((x) => x.e.id)).size;
    printHtml(printHead('<span>كشف الغياب</span>',
      [`<span>من</span> <span class="num">${from}</span> <span>إلى</span> <span class="num">${to}</span>`],
      [kvText('تاريخ الطباعة', `<span class="num">${today}</span>`), kvText('أيام الغياب', `<span class="num">${rows.length}</span>`), kvText('الموظفون', `<span class="num">${people}</span>`)]) + `
      <table><thead><tr>${['#', 'التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'الجوال', 'القسم', 'الدوام'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(({ d, e }, i) => `<tr><td class="num">${i + 1}</td><td class="num">${d}</td><td>${weekday(d)}</td><td><b>${F.esc(e.name)}</b></td><td class="num">${F.esc(e.national_id || '')}</td>
        <td class="num">${F.esc(e.phone || '')}</td><td>${F.esc(e.department || '—')}</td><td class="num">${F.fmtHM(e.shift_start)} – ${F.fmtHM(e.shift_end)}</td></tr>`).join('')}
      </tbody></table>${printFoot()}`);
  }

  async function printPrints(btn) {
    F.busy(btn, true);
    try {
      const s = A.state;
      await A.ensureList();
      if (s.recAudit === 'absent') return await printAbsent();
      const punches = await allPunches(s.recFrom, s.recTo, s.recEmp);
      const today = F.todayISO(s.tz);
      const groups = dayGroups(punches);
      const from = s.recFrom || (punches[0] && punches[0].work_date), to = s.recTo && s.recTo < today ? s.recTo : today;
      const plain = !['weak', 'missing', 'late', 'housing', 'car'].includes(s.recAudit); // the full list, not one of the filters
      const people = plain && from ? summaryPeople(groups) : [];
      const offs = people.length ? offDays(people, groups, from, to) : [];
      const absent = people.length ? absentDays(people, groups, from, to) : [];
      const rows = dayRows(punches).filter((r) => (s.recAudit === 'weak' ? r.weak : s.recAudit === 'missing' ? r.missingOut : s.recAudit === 'late' ? r.late : s.recAudit === 'housing' ? r.housing : s.recAudit === 'car' ? r.car : true))
        .map((r) => ({ ...r, d: r.g.work_date, name: r.g.name })).concat(offs.map(({ d, e }) => ({ d, name: e.name, e, blank: OFF_LABEL, minutes: 0 })), absent.map(({ d, e }) => ({ d, name: e.name, e, blank: 'غائب', absent: true, minutes: 0 }))).sort(byDayName);
      if (!rows.length) return F.toast('لا توجد بصمات في هذه الفترة', 'bad');
      if (rows.length > 2000) return F.toast('الفترة كبيرة جداً للطباعة، اختر فترة أقصر أو استخدم تصدير Excel', 'bad');
      const period = s.recFrom || s.recTo
        ? `<span>من</span> <span class="num">${s.recFrom || '—'}</span> <span>إلى</span> <span class="num">${s.recTo || today}</span>` : '<span>منذ البداية</span>';
      const one = s.recEmp && s.list.employees.find((e) => e.id === s.recEmp);
      const lines = [period];
      if (one) lines.push(kvText('الموظف', F.esc(one.name)));
      if ((s.recQ || '').trim()) lines.push(kvText('البحث', F.esc(s.recQ.trim())));
      // one total per employee, after the days: a single line for one employee, a table for several
      const totals = plain ? dayTotals(dayRows(punches), absent) : s.recAudit === 'late' ? lateTotals(dayRows(punches)) : [];
      const totalMins = rows.reduce((sum, r) => sum + r.minutes, 0);
      const chip = (p) => `<span class="p-chip ${p.type}"><span>${p.type === 'in' ? 'حضور' : 'انصراف'}</span> <span class="num">${clock(p.at)}</span></span>`;
      printHtml(printHead('<span>كشف البصمات</span>', lines,
        [kvText('تاريخ الطباعة', `<span class="num">${today}</span>`), kvText('عدد الأسطر', `<span class="num">${rows.length}</span>`),
          ...(plain ? [kvText('أيام الغياب', `<span class="num">${absent.length}</span>`)] : []), kvText('إجمالي ساعات العمل', `<span class="num">${hhmm(totalMins)}</span>`)]) + `
        <table class="p-days"><thead><tr>${['#', 'التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'البصمات', 'أول حضور', 'آخر انصراف', 'مدة العمل', 'التأخير', 'الموقع', 'ملاحظات'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
        ${rows.map((r, i) => r.blank ? `<tr class="${r.absent ? 'p-absent' : 'p-off'}"><td class="num">${i + 1}</td><td class="num">${r.d}</td><td>${weekday(r.d)}</td><td><b>${F.esc(r.name)}</b></td>
          <td class="num">${F.esc(r.e.national_id || '')}</td><td>${F.esc(r.e.department || '—')}</td><td colspan="7">${r.blank}</td></tr>` : `<tr><td class="num">${i + 1}</td><td class="num">${r.g.work_date}</td><td>${weekday(r.g.work_date)}</td><td><b>${F.esc(r.g.name)}</b></td>
          <td class="num">${F.esc(r.e.national_id || '')}</td><td>${F.esc(r.e.department || '—')}</td><td class="p-prints">${r.g.punches.map(chip).join(' ')}</td>
          <td class="num">${r.firstIn ? clock(r.firstIn.at) : '—'}</td><td class="num">${r.lastOut ? clock(r.lastOut.at) : '—'}</td><td class="num">${r.minutes ? hhmm(r.minutes) : '—'}</td>
          <td class="num">${r.late ? hhmm(r.late) : '—'}</td><td>${r.housing ? `<b class="p-bad">🏠 ${F.esc(r.housing.name)}</b>` : F.esc(r.sites.join(' · ') || '—')}</td><td>${rowNotes(r).map((x) => `<span ${x === CAR_NOTE ? 'class="p-bad"' : ''}>${x}</span>`).join(' · ')}</td></tr>`).join('')}
        ${one && totals.length && plain ? `<tr class="p-total"><td colspan="10">إجمالي الغياب</td><td colspan="3"><span>أيام الغياب</span>: <span class="num">${totals[0].absent}</span></td></tr>` : ''}
        ${one && totals.length ? `<tr class="p-total"><td colspan="10">إجمالي التأخير</td><td class="num">${hhmm(totals[0].mins)}</td><td colspan="2"><span>أيام التأخير</span>: <span class="num">${totals[0].days}</span></td></tr>` : ''}
        </tbody></table>${one ? '' : lateTable(totals, plain ? 'إجمالي الغياب والتأخير لكل موظف' : 'إجمالي التأخير لكل موظف', plain)}${printFoot()}`);
    } catch (e) { A.fail(e); } finally { F.busy(btn, false); }
  }

  /* ───────── violations: day by day for the month, and the month's total per employee ───────── */
  const VIOLATIONS = [
    { id: 'late', label: 'تأخير' },
    { id: 'early', label: 'بداية قبل الموعد' }, { id: 'after', label: 'نهاية بعد الموعد' },
    { id: 'housing', label: 'بصمة من السكن', red: true }, { id: 'car', label: 'بصمة من السيارة', red: true },
  ];
  const monthPunches = (month) => {
    const today = F.todayISO(A.state.tz), end = monthEnd(month);
    return allPunches(month + '-01', end < today ? end : today, null, true);
  };
  // tol = minutes allowed before the start / after the end. Days off have no shift times, so only the
  // place (housing, car) counts there. A day counts once per kind of violation.
  function violations(punches, month, tol) {
    const byEmp = new Map(), days = [];
    const wrap = (m) => ((m + 720 + 1440) % 1440) - 720;
    dayRows(punches).forEach((r) => {
      const e = r.e, shift = !r.off && !r.otherShift && e.shift_start && e.shift_end;
      const before = shift && r.firstIn ? wrap(toMin(e.shift_start) - localMinutes(r.firstIn.at)) : 0;
      const beyond = shift && r.lastOut ? wrap(localMinutes(r.lastOut.at) - toMin(e.shift_end)) : 0;
      const x = {
        d: r.g.work_date, e: e.id ? e : { id: r.g.employee_id, name: r.g.name }, firstIn: r.firstIn, lastOut: r.lastOut, off: r.off,
        late: r.late, early: before > tol ? before : 0, after: beyond > tol ? beyond : 0,
        housing: r.housing ? r.g.punches.filter((p) => p.housing).length : 0, place: r.housing, car: r.g.punches.filter((p) => p.car).length,
      };
      if (!VIOLATIONS.some((k) => x[k.id])) return;
      days.push(x);
      if (!byEmp.has(x.e.id)) byEmp.set(x.e.id, { e: x.e, days: [], total: 0, n: { late: 0, early: 0, after: 0, housing: 0, car: 0 }, mins: { late: 0, early: 0, after: 0 } });
      const p = byEmp.get(x.e.id);
      p.days.push(x);
      VIOLATIONS.forEach((k) => { if (x[k.id]) { p.n[k.id]++; p.total++; } });
      p.mins.late += x.late; p.mins.early += x.early; p.mins.after += x.after;
    });
    const people = Array.from(byEmp.values()).sort((a, b) => b.total - a.total || String(a.e.name).localeCompare(String(b.e.name), 'ar'));
    return { month, tol, days, people };
  }
  // One day in words: "بداية قبل الموعد 0:25 (6:05 ص) · بصمة من سكن مكة"
  function violationText(x, only) {
    const has = (k) => x[k] && (!only || only === 'all' || only === k);
    return [
      has('late') ? `${T('تأخير')} ${hhmm(x.late)} (${clock(x.firstIn.at)})` : '',
      has('early') ? `${T('بداية قبل الموعد')} ${hhmm(x.early)} (${clock(x.firstIn.at)})` : '',
      has('after') ? `${T('نهاية بعد الموعد')} ${hhmm(x.after)} (${clock(x.lastOut.at)})` : '',
      has('housing') ? F.esc(housingNote(x.place)) : '',
      has('car') ? T(CAR_NOTE) : '',
    ].filter(Boolean).join(' · ');
  }
  const byName = (people) => people.slice().sort((a, b) => String(a.e.name).localeCompare(String(b.e.name), 'ar'));
  const shiftText = (e) => (e.shift_start ? `${F.fmtHM(e.shift_start, true)} - ${F.fmtHM(e.shift_end, true)}` : '');
  function exportViolations(v) {
    if (!v.days.length) return F.toast('لا توجد مخالفات في هذا الشهر', 'ok');
    const totals = v.people.map((p) => [p.e.code || '', p.e.name, p.e.national_id || '', p.e.department || '', shiftText(p.e), p.days.length,
      p.n.late, hhmm(p.mins.late), p.n.early, hhmm(p.mins.early), p.n.after, hhmm(p.mins.after), p.n.housing, p.n.car, p.total]);
    const sum = (f) => v.people.reduce((t, p) => t + f(p), 0);
    if (totals.length) totals.push(X.totalRow([T('الإجمالي'), '', '', '', '', sum((p) => p.days.length), sum((p) => p.n.late), hhmm(sum((p) => p.mins.late)), sum((p) => p.n.early), hhmm(sum((p) => p.mins.early)), sum((p) => p.n.after), hhmm(sum((p) => p.mins.after)), sum((p) => p.n.housing), sum((p) => p.n.car), sum((p) => p.total)]));
    // Day by day, employee after employee, each closed by one total row.
    const daily = [];
    byName(v.people).forEach((p) => {
      p.days.forEach((x) => daily.push([x.d, weekday(x.d), x.e.name, x.e.national_id || '', x.e.department || '', shiftText(x.e), x.firstIn ? clock(x.firstIn.at) : '', x.lastOut ? clock(x.lastOut.at) : '',
        x.late ? hhmm(x.late) : '', x.early ? hhmm(x.early) : '', x.after ? hhmm(x.after) : '', x.place ? x.place.name : '', x.car ? T('نعم') : '', VIOLATIONS.filter((k) => x[k.id]).length]));
      daily.push(X.totalRow([T('إجمالي الموظف'), '', p.e.name, p.e.national_id || '', p.e.department || '', '', '', '', hhmm(p.mins.late), hhmm(p.mins.early), hhmm(p.mins.after), p.n.housing, p.n.car, p.total]));
    });
    X.download(`violations_${v.month}.xlsx`, [
      { name: T('إجمالي الشهر'), rtl: rtl(), rows: totals, widths: [14, 28, 22, 16, 22, 16, 14, 22, 20, 22, 20, 22, 18, 18, 18],
        headers: ['الرقم الوظيفي', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'الدوام', 'أيام المخالفات', 'أيام التأخير', 'إجمالي التأخير (س:د)', 'أيام بداية قبل الموعد', 'إجمالي ما قبل الموعد (س:د)', 'أيام نهاية بعد الموعد', 'إجمالي ما بعد الموعد (س:د)', 'أيام بصمة السكن', 'أيام بصمة السيارة', 'إجمالي المخالفات'].map(T) },
      { name: T('الحصر اليومي'), rtl: rtl(), rows: daily, widths: [18, 13, 28, 22, 16, 22, 13, 13, 16, 20, 20, 18, 16, 16],
        headers: ['التاريخ', 'يوم الأسبوع', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'الدوام', 'أول حضور', 'آخر انصراف', 'التأخير (س:د)', 'قبل الموعد (س:د)', 'بعد الموعد (س:د)', 'بصمة من السكن', 'داخل السيارة', 'عدد المخالفات'].map(T) },
    ]);
    F.toast('تم تصدير الملف', 'ok');
  }
  // Prints only what is chosen: kind = one violation or 'all', emp = one employee or all of them,
  // part = 'total' (month total), 'daily' (day by day) or 'both'.
  function printViolations(v, { kind = 'all', emp = null, part = 'both' } = {}) {
    const kinds = VIOLATIONS.filter((k) => kind === 'all' || k.id === kind), all = kind === 'all';
    const hit = (x) => (!emp || x.e.id === emp) && kinds.some((k) => x[k.id]);
    const days = v.days.filter(hit);
    const people = v.people.filter((p) => (!emp || p.e.id === emp) && kinds.some((k) => p.n[k.id]))
      .map((p) => ({ ...p, count: kinds.reduce((t, k) => t + p.n[k.id], 0) }))
      .sort((a, b) => b.count - a.count || String(a.e.name).localeCompare(String(b.e.name), 'ar'));
    if (!days.length) return F.toast('لا توجد مخالفات في هذا الشهر', 'ok');
    const one = emp && people[0].e;
    const td = (x) => `<td class="num">${x}</td>`;
    const table = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    const count = (p, k) => (p.n[k.id] ? p.n[k.id] + (p.mins[k.id] && k.id !== 'late' ? ` (${hhmm(p.mins[k.id])})` : '') : '—');
    const totals = () => table(['#', 'الاسم', 'رقم الهوية / الإقامة', 'القسم', 'الدوام'].concat(all ? ['أيام المخالفات'] : [], kinds.map((k) => (k.id === 'late' ? 'أيام التأخير' : k.label)), ['إجمالي التأخير'], all ? ['إجمالي المخالفات'] : []),
      people.map((p, i) => `<tr>${td(i + 1)}<td>${F.esc(p.e.name)}</td>${td(F.esc(p.e.national_id || ''))}<td>${F.esc(p.e.department || '—')}</td>${td(p.e.shift_start ? `${F.fmtHM(p.e.shift_start)} – ${F.fmtHM(p.e.shift_end)}` : '—')}
        ${all ? td(p.days.length) : ''}${kinds.map((k) => td(count(p, k))).join('')}${td(p.mins.late ? hhmm(p.mins.late) : '—')}${all ? td(p.count) : ''}</tr>`));
    const cell = {
      late: (x) => td(x.late ? hhmm(x.late) : '—'), early: (x) => td(x.early ? hhmm(x.early) : '—'), after: (x) => td(x.after ? hhmm(x.after) : '—'),
      housing: (x) => `<td>${x.place ? `<span class="p-bad">${F.esc(x.place.name)}</span>` : '—'}</td>`, car: (x) => `<td>${x.car ? '<span class="p-bad">نعم</span>' : '—'}</td>`,
    };
    // Day by day, employee after employee, each closed by one row with the employee's totals.
    const lead = one ? 6 : 7;
    const sumCell = (p, k) => td(!p.n[k.id] ? '—' : k.id in p.mins ? hhmm(p.mins[k.id]) : p.n[k.id]);
    let line = 0;
    const daily = () => table(['#', 'التاريخ', 'يوم الأسبوع'].concat(one ? [] : ['الاسم'], ['الدوام', 'أول حضور', 'آخر انصراف'], kinds.map((k) => k.label)),
      byName(people).flatMap((p) => p.days.filter(hit).map((x) => `<tr>${td(++line)}${td(x.d)}<td>${weekday(x.d)}</td>${one ? '' : `<td>${F.esc(x.e.name)}</td>`}${td(x.e.shift_start ? `${F.fmtHM(x.e.shift_start)} – ${F.fmtHM(x.e.shift_end)}` : '—')}
        ${td(x.firstIn ? clock(x.firstIn.at) : '—')}${td(x.lastOut ? clock(x.lastOut.at) : '—')}${kinds.map((k) => cell[k.id](x)).join('')}</tr>`)
        .concat(`<tr class="p-total"><td colspan="${lead}"><span>إجمالي</span> ${F.esc(p.e.name)}${kinds.some((k) => k.id === 'late') ? '' : ` — <span>إجمالي التأخير في الشهر</span>: <span class="num">${hhmm(p.mins.late)}</span>`}</td>${kinds.map((k) => sumCell(p, k)).join('')}</tr>`)));
    const lines = [`<span>${monthLabel(v.month)}</span>`];
    if (one) lines.push(kvText('الموظف', F.esc(one.name)));
    if (!all) lines.push(kvText('المخالفة', `<span>${kinds[0].label}</span>`));
    printHtml(printHead('<span>حصر المخالفات الشهري</span>', lines,
      [kvText('تاريخ الطباعة', `<span class="num">${F.todayISO(A.state.tz)}</span>`), kvText('السماحية', `<span class="num">${v.tol}</span> <span>د</span>`)]
        .concat(one ? [] : [kvText('الموظفون المخالفون', `<span class="num">${people.length}</span>`)], [kvText('عدد المخالفات', `<span class="num">${people.reduce((t, p) => t + p.count, 0)}</span>`)]))
      + (part !== 'daily' ? `<h2 class="p-h2">إجمالي الشهر</h2>${totals()}` : '')
      + (part !== 'total' ? `<h2 class="p-h2">الحصر اليومي</h2>${daily()}` : '') + printFoot());
  }

  A.reports = { VIOLATIONS, monthPunches, violations, violationText, exportViolations, printViolations, exportAttendance, exportPayroll, exportEmployees, importEmployees, printDaily, printPrints };
})();
