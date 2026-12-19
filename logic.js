/* دفتر جلسات — منطق خالص (بدون DOM). در مرورگر و Node هر دو اجرا می‌شود. */
(function (root, factory) {
  var L = factory();
  if (typeof module === 'object' && module.exports) module.exports = L;
  else root.Logic = L;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TEHRAN = 'Asia/Tehran';
  var FREE_ABSENCES = 3;
  var DAY = 86400000;
  var HORIZON_DAYS = 56; // ۸ هفته

  /* ---------- اعداد و قالب‌بندی ---------- */
  var FA = '۰۱۲۳۴۵۶۷۸۹', AR = '٠١٢٣٤٥٦٧٨٩';
  function faNum(x) { return String(x).replace(/[0-9]/g, function (d) { return FA[d]; }); }
  function toEnDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[۰-۹]/g, function (d) { return FA.indexOf(d); })
      .replace(/[٠-٩]/g, function (d) { return AR.indexOf(d); });
  }
  function parseIntInput(s) {
    var t = toEnDigits(s).replace(/[٬,،\s]/g, '');
    if (!/^\d+$/.test(t)) return NaN;
    return parseInt(t, 10);
  }
  function money(n) {
    var neg = n < 0;
    var s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + faNum(s);
  }


  /* ---------- عدد به حروف ---------- */
  var W1 = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
  var W10 = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  var W20 = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  var W100 = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  var SCALE = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد'];
  function three(n) {
    var h = Math.floor(n / 100), r = n % 100, out = [];
    if (h) out.push(W100[h]);
    if (r >= 10 && r < 20) out.push(W10[r - 10]);
    else { if (r >= 20) out.push(W20[Math.floor(r / 10)]); if (r % 10) out.push(W1[r % 10]); }
    return out.join(' و ');
  }
  function numWords(n) {
    n = Math.floor(Math.abs(Number(n)));
    if (!isFinite(n)) return '';
    if (n === 0) return 'صفر';
    var parts = [], i = 0;
    while (n > 0 && i < SCALE.length) {
      var g = n % 1000;
      if (g) parts.unshift(i === 1 && g === 1 ? 'هزار' : three(g) + (SCALE[i] ? ' ' + SCALE[i] : ''));
      n = Math.floor(n / 1000); i++;
    }
    return parts.join(' و ');
  }

  /* ---------- مبلغ جلسه ---------- */
  // تعرفه‌ی ۶۰ دقیقه ÷ ۶۰ × دقیقه، گرد به نزدیک‌ترین ۱۰٬۰۰۰ (نیمه رو به بالا) با حساب صحیح، بدون خطای اعشاری.
  function sessionAmount(rate60, minutes) {
    rate60 = Number(rate60); minutes = Number(minutes);
    if (!(rate60 > 0) || !(minutes > 0) || rate60 % 1 || minutes % 1) return 0;
    var n = rate60 * minutes; // مقدار دقیق = n / 60
    return Math.floor((n + 300000) / 600000) * 10000;
  }
  function exactAmount(rate60, minutes) { return rate60 * minutes / 60; }
  function effectiveRate(client, settings) {
    return client && client.rate > 0 ? client.rate : settings.defaultRate;
  }

  /* ---------- تاریخ میلادی (رشته‌ی YYYY-MM-DD به وقت تهران) ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parseYmd(s) { var a = s.split('-'); return { y: +a[0], m: +a[1], d: +a[2] }; }
  function addDays(s, n) {
    var p = parseYmd(s), t = new Date(Date.UTC(p.y, p.m - 1, p.d) + n * DAY);
    return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function diffDays(a, b) { // b - a
    var pa = parseYmd(a), pb = parseYmd(b);
    return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / DAY);
  }
  function weekday(s) { // ۰ = شنبه … ۶ = جمعه
    var p = parseYmd(s);
    return (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 1) % 7;
  }
  function weekStart(s) { return addDays(s, -weekday(s)); }

  /* ---------- تقویم جلالی (الگوریتم jalaali-js) ---------- */
  var BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  function div(a, b) { return ~~(a / b); }
  function mod(a, b) { return a - ~~(a / b) * b; }
  function jalCal(jy, withoutLeap) {
    var bl = BREAKS.length, gy = jy + 621, leapJ = -14, jp = BREAKS[0], jm, jump, leap, leapG, march, n, i;
    if (jy < jp || jy >= BREAKS[bl - 1]) throw new Error('Invalid Jalaali year ' + jy);
    for (i = 1; i < bl; i += 1) {
      jm = BREAKS[i]; jump = jm - jp;
      if (jy < jm) break;
      leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = jm;
    }
    n = jy - jp;
    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    march = 20 + leapJ - leapG;
    if (withoutLeap) return { gy: gy, march: march };
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap: leap, gy: gy, march: march };
  }
  function g2d(gy, gm, gd) {
    var d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
    return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  }
  function d2g(jdn) {
    var j = 4 * jdn + 139361631, i, gd, gm, gy;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    i = div(mod(j, 1461), 4) * 5 + 308;
    gd = div(mod(i, 153), 5) + 1;
    gm = mod(div(i, 153), 12) + 1;
    gy = div(j, 1461) - 100100 + div(8 - gm, 6);
    return { gy: gy, gm: gm, gd: gd };
  }
  function j2d(jy, jm, jd) {
    var r = jalCal(jy, true);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  }
  function d2j(jdn) {
    var gy = d2g(jdn).gy, jy = gy - 621, r = jalCal(jy, false), k = jdn - g2d(gy, 3, r.march), jm, jd;
    if (k >= 0) {
      if (k <= 185) { jm = 1 + div(k, 31); jd = mod(k, 31) + 1; return { jy: jy, jm: jm, jd: jd }; }
      k -= 186;
    } else {
      jy -= 1; k += 179;
      if (r.leap === 1) k += 1;
    }
    jm = 7 + div(k, 30); jd = mod(k, 30) + 1;
    return { jy: jy, jm: jm, jd: jd };
  }
  function toJalali(date) { var p = parseYmd(date); return d2j(g2d(p.y, p.m, p.d)); }
  function fromJalali(jy, jm, jd) { var g = d2g(j2d(jy, jm, jd)); return ymd(g.gy, g.gm, g.gd); }
  function isLeapJalali(jy) { return jalCal(jy, false).leap === 0; }
  function jMonthLength(jy, jm) { return jm <= 6 ? 31 : jm <= 11 ? 30 : isLeapJalali(jy) ? 30 : 29; }

  var J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  var G_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
  var WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
  function jDateStr(date, withYear) {
    var j = toJalali(date);
    return faNum(j.jd) + ' ' + J_MONTHS[j.jm - 1] + (withYear ? ' ' + faNum(j.jy) : '');
  }
  function gDateStr(date) { var p = parseYmd(date); return faNum(p.d) + ' ' + G_MONTHS[p.m - 1] + ' ' + faNum(p.y); }
  function weekdayName(date) { return WEEKDAYS[weekday(date)]; }

  /* ---------- منطقه‌ی زمانی ---------- */
  var dtfCache = {};
  function dtf(tz) {
    return dtfCache[tz] || (dtfCache[tz] = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric'
    }));
  }
  function isValidTz(tz) { try { dtf(tz); return true; } catch (e) { return false; } }
  function zonedParts(utc, tz) {
    var p = {}, parts = dtf(tz).formatToParts(new Date(utc));
    for (var i = 0; i < parts.length; i++) p[parts[i].type] = parts[i].value;
    var h = +p.hour; if (h === 24) h = 0;
    return { y: +p.year, m: +p.month, d: +p.day, h: h, mi: +p.minute, s: +p.second };
  }
  function tzOffset(utc, tz) { // دقیقه: ساعت محلی − UTC
    var p = zonedParts(utc, tz);
    return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(utc / 1000) * 1000) / 60000);
  }
  function zonedToUtc(date, time, tz) {
    var p = parseYmd(date), t = time.split(':');
    var guess = Date.UTC(p.y, p.m - 1, p.d, +t[0], +t[1]);
    var o1 = tzOffset(guess, tz), u = guess - o1 * 60000, o2 = tzOffset(u, tz);
    if (o2 !== o1) u = guess - o2 * 60000;
    return u;
  }
  function localView(utc, tz) {
    var p = zonedParts(utc, tz);
    return { date: ymd(p.y, p.m, p.d), time: pad(p.h) + ':' + pad(p.mi) };
  }
  function todayTehran(nowMs) { return localView(nowMs == null ? Date.now() : nowMs, TEHRAN).date; }
  function sessionUtc(s) { return zonedToUtc(s.date, s.time, TEHRAN); }
  function endTime(time, minutes) {
    var t = time.split(':'), m = (+t[0] * 60 + +t[1] + minutes) % 1440;
    return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  function offsetDiff(utc, tz) { return tzOffset(utc, tz) - tzOffset(utc, TEHRAN); }
  // اگر اختلاف ساعت مراجع با تهران نسبت به همان ساعت در هفته‌ی قبل عوض شده باشد، برمی‌گرداند {prev, now}
  function dstShift(s, tz) {
    var u = sessionUtc(s), now = offsetDiff(u, tz), prev = offsetDiff(u - 7 * DAY, tz);
    return now === prev ? null : { prev: prev, now: now };
  }
  function clientLocal(s, tz) { return localView(sessionUtc(s), tz); }
  function fmtOffset(mins) { // اختلاف با تهران، مثل «۸:۳۰ عقب‌تر»
    if (mins === 0) return 'هم‌ساعت تهران';
    var a = Math.abs(mins), h = Math.floor(a / 60), m = a % 60;
    return faNum(h + (m ? ':' + pad(m) : '')) + ' ساعت ' + (mins < 0 ? 'عقب‌تر از' : 'جلوتر از') + ' تهران';
  }

  /* ---------- وضعیت جلسه و سهمیه‌ی غیبت ---------- */
  var STATUS = { scheduled: 'برنامه‌ریزی‌شده', held: 'برگزارشده', late_cancel: 'لغو دیرهنگام', no_show: 'غیبت' };
  function isAbsence(s) { return s.status === 'late_cancel' || s.status === 'no_show'; }
  function sortKey(s) { return s.date + 'T' + s.time + '#' + s.id; }
  function bySortKey(a, b) { var x = sortKey(a), y = sortKey(b); return x < y ? -1 : x > y ? 1 : 0; }
  // لغو دیرهنگام و غیبتِ بخشیده‌نشده‌ی هر مراجع به ترتیب تاریخ جلسه شمرده می‌شوند؛ سه مورد اول رایگان.
  function computeAbsences(sessions) {
    var by = {}, res = {};
    sessions.forEach(function (s) {
      if (isAbsence(s) && !s.forgiven) (by[s.clientId] = by[s.clientId] || []).push(s);
    });
    Object.keys(by).forEach(function (cid) {
      by[cid].sort(bySortKey).forEach(function (s, i) {
        res[s.id] = { index: i + 1, free: i < FREE_ABSENCES };
      });
    });
    return res;
  }
  function chargeInfo(s, abs) {
    if (s.status === 'scheduled') return { charge: s.amount, kind: 'expected' };
    if (s.status === 'held') return { charge: s.amount, kind: 'held' };
    if (s.forgiven) return { charge: 0, kind: 'forgiven' };
    var a = abs[s.id];
    return a.free ? { charge: 0, kind: 'free', index: a.index } : { charge: s.amount, kind: 'charged', index: a.index };
  }
  function quotaStatus(clientId, sessions) {
    var counted = 0, forgiven = 0;
    sessions.forEach(function (s) {
      if (s.clientId === clientId && isAbsence(s)) { if (s.forgiven) forgiven++; else counted++; }
    });
    return { used: Math.min(counted, FREE_ABSENCES), remaining: Math.max(0, FREE_ABSENCES - counted),
      charged: Math.max(0, counted - FREE_ABSENCES), forgiven: forgiven };
  }

  /* ---------- تکرار هفتگی ---------- */
  function seriesDates(series, today) {
    var horizon = addDays(today, HORIZON_DAYS);
    if (series.startDate > horizon) horizon = series.startDate;
    var next = series.generatedUntil ? addDays(series.generatedUntil, 7) : series.startDate, out = [];
    while (next <= horizon) { out.push(next); next = addDays(next, 7); }
    return out;
  }
  function buildSeriesSessions(series, client, settings, today, makeId) {
    var rate = effectiveRate(client, settings);
    var dates = seriesDates(series, today);
    return {
      sessions: dates.map(function (d) {
        return { id: makeId(), clientId: series.clientId, seriesId: series.id, date: d, time: series.time,
          minutes: series.minutes, rateUsed: rate, amount: sessionAmount(rate, series.minutes),
          status: 'scheduled', forgiven: false };
      }),
      generatedUntil: dates.length ? dates[dates.length - 1] : series.generatedUntil
    };
  }
  // پس از تغییر تعرفه: فقط جلسات برنامه‌ریزی‌شده‌ی امروز به بعد که در صورت‌حساب نیستند بازقیمت می‌شوند.
  function repriceFuture(sessions, clients, settings, today, onlyClientId) {
    var cmap = {}; clients.forEach(function (c) { cmap[c.id] = c; });
    var changed = [];
    sessions.forEach(function (s) {
      if (s.status !== 'scheduled' || s.date < today || s.invoiceId) return;
      if (onlyClientId && s.clientId !== onlyClientId) return;
      var rate = effectiveRate(cmap[s.clientId], settings), amt = sessionAmount(rate, s.minutes);
      if (rate !== s.rateUsed || amt !== s.amount) { s.rateUsed = rate; s.amount = amt; changed.push(s); }
    });
    return changed;
  }


  /* ---------- درآمد ---------- */
  function isPast(s, nowMs) { return sessionUtc(s) + s.minutes * 60000 <= (nowMs == null ? Date.now() : nowMs); }
  // درآمد کسب‌شده در بازه‌ی [from, to] بر پایه‌ی تاریخ جلسه و تومانِ تعرفه.
  // سهمیه‌ی غیبت روی کل درمان حساب می‌شود، نه فقط داخل بازه.
  function incomeSummary(sessions, from, to, nowMs) {
    var abs = computeAbsences(sessions);
    var t = { held: 0, minutes: 0, earned: 0, chargedAbs: 0, freeAbs: 0, pending: 0, pendingAmount: 0, upcoming: 0, upcomingAmount: 0, byClient: {} };
    sessions.forEach(function (s) {
      if (s.date < from || s.date > to) return;
      var c = t.byClient[s.clientId] || (t.byClient[s.clientId] = { held: 0, minutes: 0, earned: 0, chargedAbs: 0, freeAbs: 0, pending: 0 });
      var ci = chargeInfo(s, abs);
      if (s.status === 'held') { t.held++; t.minutes += s.minutes; t.earned += s.amount; c.held++; c.minutes += s.minutes; c.earned += s.amount; }
      else if (ci.kind === 'charged') { t.chargedAbs++; t.earned += s.amount; c.chargedAbs++; c.earned += s.amount; }
      else if (ci.kind === 'free' || ci.kind === 'forgiven') { t.freeAbs++; c.freeAbs++; }
      else if (isPast(s, nowMs)) { t.pending++; t.pendingAmount += s.amount; c.pending++; }
      else { t.upcoming++; t.upcomingAmount += s.amount; }
    });
    return t;
  }
  function jMonthRange(jy, jm) { return [fromJalali(jy, jm, 1), fromJalali(jy, jm, jMonthLength(jy, jm))]; }
  function addJMonth(jy, jm, n) { var t = jy * 12 + (jm - 1) + n; return { jy: Math.floor(t / 12), jm: t % 12 + 1 }; }

  /* ---------- پشتیبان ---------- */
  var BACKUP_STORES = ['clients', 'sessions', 'series', 'invoices', 'payments'];
  function buildBackup(st, nowMs) {
    var data = { settings: (st.settings ? [st.settings] : []).map(function (x) {
      var c = {}; Object.keys(x).forEach(function (k) { if (k !== 'pinHash' && k !== 'pinSalt') c[k] = x[k]; }); return c;
    }) };
    BACKUP_STORES.forEach(function (k) { data[k] = st[k] || []; });
    return { app: 'daftar-jalasat', format: 1, exportedAt: nowMs == null ? Date.now() : nowMs, data: data };
  }
  function validateBackup(o) {
    if (!o || o.app !== 'daftar-jalasat' || !o.data || typeof o.data !== 'object') return { ok: false, error: 'این فایل، پشتیبان دفتر جلسات نیست.' };
    var d = o.data;
    if (d.settings != null && !Array.isArray(d.settings)) return { ok: false, error: 'بخش تنظیمات فایل خراب است.' };
    for (var i = 0; i < BACKUP_STORES.length; i++) {
      var k = BACKUP_STORES[i];
      if (d[k] != null && !Array.isArray(d[k])) return { ok: false, error: 'بخش ' + k + ' فایل خراب است.' };
    }
    var cids = {}, clients = d.clients || [], sessions = d.sessions || [];
    for (i = 0; i < clients.length; i++) {
      var c = clients[i];
      if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.tz !== 'string') return { ok: false, error: 'اطلاعات یک مراجع ناقص است.' };
      cids[c.id] = 1;
    }
    for (i = 0; i < sessions.length; i++) {
      var s = sessions[i];
      if (!s || typeof s.id !== 'string' || !cids[s.clientId] || !/^\d{4}-\d\d-\d\d$/.test(s.date) || !/^\d\d:\d\d$/.test(s.time) ||
        !(s.minutes > 0) || !(s.amount >= 0) || !STATUS[s.status]) return { ok: false, error: 'اطلاعات یک جلسه ناقص یا نامعتبر است.' };
    }
    return { ok: true, counts: { clients: clients.length, sessions: sessions.length }, exportedAt: o.exportedAt };
  }

  /* ---------- پیام یادآوری ---------- */
  var OLD_TEMPLATE_V1 = 'سلام، وقت بخیر\nیادآوری جلسه: {روز} {تاریخ}، ساعت {ساعت} به وقت شما.\nلینک جلسه: {لینک}';
  var DEFAULT_TEMPLATE = 'سلام، وقت بخیر\nیادآوری جلسه: {روز} {تاریخ} ({تاریخ_میلادی})، ساعت {ساعت} به وقت شما.\nلینک جلسه: {لینک}';
  function reminderText(template, s, client) {
    var lv = clientLocal(s, client.tz);
    var map = {
      '{نام}': client.name || '', '{روز}': weekdayName(lv.date), '{تاریخ}': jDateStr(lv.date, true),
      '{تاریخ_میلادی}': gDateStr(lv.date), '{ساعت}': faNum(lv.time), '{مدت}': faNum(s.minutes),
      '{لینک}': client.link || '', '{پلتفرم}': client.platform || ''
    };
    return (template || DEFAULT_TEMPLATE).replace(/\{[^{}]+\}/g, function (k) {
      return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : k;
    });
  }

  return {
    TEHRAN: TEHRAN, FREE_ABSENCES: FREE_ABSENCES, HORIZON_DAYS: HORIZON_DAYS, STATUS: STATUS,
    J_MONTHS: J_MONTHS, WEEKDAYS: WEEKDAYS, DEFAULT_TEMPLATE: DEFAULT_TEMPLATE, OLD_TEMPLATE_V1: OLD_TEMPLATE_V1, numWords: numWords,
    faNum: faNum, toEnDigits: toEnDigits, parseIntInput: parseIntInput, money: money,
    sessionAmount: sessionAmount, exactAmount: exactAmount, effectiveRate: effectiveRate,
    ymd: ymd, parseYmd: parseYmd, addDays: addDays, diffDays: diffDays, weekday: weekday, weekStart: weekStart,
    toJalali: toJalali, fromJalali: fromJalali, isLeapJalali: isLeapJalali, jMonthLength: jMonthLength,
    jDateStr: jDateStr, gDateStr: gDateStr, weekdayName: weekdayName,
    isValidTz: isValidTz, tzOffset: tzOffset, zonedToUtc: zonedToUtc, localView: localView,
    todayTehran: todayTehran, sessionUtc: sessionUtc, endTime: endTime, offsetDiff: offsetDiff,
    dstShift: dstShift, clientLocal: clientLocal, fmtOffset: fmtOffset,
    isAbsence: isAbsence, bySortKey: bySortKey, computeAbsences: computeAbsences, chargeInfo: chargeInfo,
    quotaStatus: quotaStatus, seriesDates: seriesDates, buildSeriesSessions: buildSeriesSessions,
    repriceFuture: repriceFuture, reminderText: reminderText, isPast: isPast, incomeSummary: incomeSummary,
    jMonthRange: jMonthRange, addJMonth: addJMonth, buildBackup: buildBackup, validateBackup: validateBackup
  };
});
