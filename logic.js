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
  // interval: ۱ = هر هفته، ۲ = دو هفته یک‌بار (نبودنش یعنی ۱)
  function seriesStep(series) { return series && series.interval === 2 ? 14 : 7; }
  function seriesDates(series, today) {
    var horizon = addDays(today, HORIZON_DAYS), step = seriesStep(series);
    if (series.startDate > horizon) horizon = series.startDate;
    var next = series.generatedUntil ? addDays(series.generatedUntil, step) : series.startDate, out = [];
    while (next <= horizon) { out.push(next); next = addDays(next, step); }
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
  // جابه‌جایی یک تکرار «از این جلسه به بعد»: روز، ساعت، مدت یا فاصله‌ی تازه.
  // جلسه‌های برنامه‌ریزی‌شده‌ی همان تکرار از fromDate به بعد به ترتیب روی تاریخ‌های تازه می‌نشینند (شناسه و صورت‌حساب می‌ماند)؛
  // جلسه‌ی داخل صورت‌حساب مدت و مبلغش را نگه می‌دارد. اگر جلسه‌ها کم بیایند تا افق ۸ هفته ساخته می‌شوند و اگر زیاد بیایند حذف.
  // o: {series, sessions, fromDate, date, time, minutes, interval, client, settings, today, makeId}
  function moveSeries(o) {
    var ser = o.series, interval = o.interval === 2 ? 2 : 1, step = 7 * interval;
    var horizon = addDays(o.today, HORIZON_DAYS); if (o.date > horizon) horizon = o.date;
    var fut = o.sessions.filter(function (s) { return s.seriesId === ser.id && s.status === 'scheduled' && s.date >= o.fromDate; }).sort(bySortKey);
    var updated = [], deleted = [], last = null, k = 0;
    fut.forEach(function (s) {
      var d = addDays(o.date, k * step);
      if (d > horizon && !s.invoiceId) { deleted.push(s.id); return; }
      k++;
      var m = s.invoiceId ? s.minutes : o.minutes;
      var n = Object.assign({}, s, { date: d, time: o.time, minutes: m, amount: s.invoiceId ? s.amount : sessionAmount(s.rateUsed, m) });
      if (d !== s.date || o.time !== s.time) delete n.remindedAt;
      updated.push(n); if (!last || d > last) last = d;
    });
    var nser = Object.assign({}, ser, { startDate: o.date, time: o.time, minutes: o.minutes, interval: interval, active: true,
      generatedUntil: last || addDays(o.date, -step) });
    var b = buildSeriesSessions(nser, o.client, o.settings, o.today, o.makeId);
    nser.generatedUntil = b.generatedUntil;
    return { series: nser, updated: updated, deleted: deleted, created: b.sessions };
  }
  // ساعت و مدت معمول یک مراجع: از تکرار فعالش، وگرنه از آخرین جلسه‌اش.
  function usualSlot(clientId, sessions, series) {
    var act = (series || []).filter(function (x) { return x.clientId === clientId && x.active; })
      .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); })[0];
    if (act) return { time: act.time, minutes: act.minutes };
    var last = null;
    sessions.forEach(function (s) { if (s.clientId === clientId && (!last || bySortKey(s, last) > 0)) last = s; });
    return last ? { time: last.time, minutes: last.minutes } : null;
  }
  // برای هر مراجع: آخرین جلسه‌ی گذشته (هر وضعیت) و نزدیک‌ترین جلسه‌ی پیش‌رو
  function clientTimes(sessions, nowMs) {
    var out = {};
    sessions.forEach(function (s) {
      var o = out[s.clientId] || (out[s.clientId] = { last: null, next: null, upcoming: 0 });
      if (s.status === 'scheduled' && !isPast(s, nowMs)) { o.upcoming++; if (!o.next || bySortKey(s, o.next) < 0) o.next = s; }
      else if (!o.last || bySortKey(s, o.last) > 0) o.last = s;
    });
    return out;
  }
  // مراجعین فعالی که جلسه‌ی پیش‌رو ندارند ولی سابقه‌ی جلسه دارند؛ تازه‌ترین آخرین‌جلسه اول.
  // withinDays: فقط آن‌هایی که آخرین جلسه‌شان در این چند روز اخیر بوده (برای اعلان امروز).
  function clientsWithoutUpcoming(clients, sessions, today, withinDays, nowMs) {
    var ct = clientTimes(sessions, nowMs);
    return clients.filter(function (c) {
      var o = ct[c.id];
      if (c.archived || !o || o.upcoming || !o.last) return false;
      return withinDays == null || diffDays(o.last.date, today) <= withinDays;
    }).map(function (c) { return { client: c, last: ct[c.id].last.date, days: diffDays(ct[c.id].last.date, today) }; })
      .sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : 0; });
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


  /* ---------- ارز، صورت‌حساب و پرداخت ---------- */
  // مبلغ ارزی به «واحد خرد» ذخیره می‌شود: سنت برای دلار و یورو، خود تومان برای تومان. نرخ = تومان به‌ازای یک واحد ارز.
  var CUR = { USD: { minor: 100, name: 'دلار' }, EUR: { minor: 100, name: 'یورو' }, TMN: { minor: 1, name: 'تومان' } };
  function curInfo(c) { return CUR[c] || CUR.USD; }
  function tomanToMinor(toman, rate, cur) { // گرد نیمه رو به بالا، با حساب صحیح
    var m = curInfo(cur).minor; if (cur === 'TMN') return toman;
    return Math.floor((2 * toman * m + rate) / (2 * rate));
  }
  function minorToToman(minor, rate, cur) {
    var m = curInfo(cur).minor; if (cur === 'TMN') return minor;
    return Math.floor((2 * minor * rate + m) / (2 * m));
  }
  function fmtCur(minor, cur) {
    var ci = curInfo(cur), neg = minor < 0, a = Math.abs(minor);
    if (ci.minor === 1) return (neg ? '−' : '') + money(a) + ' ' + ci.name;
    var whole = Math.floor(a / 100), cents = a % 100;
    return (neg ? '−' : '') + money(whole) + '٫' + faNum(pad(cents)) + ' ' + ci.name;
  }
  function parseMinor(str, cur) {
    var t = toEnDigits(str).replace(/[٫\/]/g, '.').replace(/[٬,،\s]/g, '');
    if (curInfo(cur).minor === 1) return /^\d+$/.test(t) ? parseInt(t, 10) : NaN;
    if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
    var parts = t.split('.'), c = (parts[1] || '') + '00';
    return parseInt(parts[0], 10) * 100 + parseInt(c.slice(0, 2), 10);
  }
  function itemCharge(s, abs) { return s.status === 'scheduled' ? s.amount : chargeInfo(s, abs).charge; }
  function invoiceable(s, abs) { return !s.invoiceId && itemCharge(s, abs) > 0; }
  function itemLabel(s, abs) {
    if (s.status === 'scheduled') return isPast(s) ? 'بی‌وضعیت' : 'پیش‌رو';
    if (s.status === 'held') return 'برگزارشده';
    return STATUS[s.status] + ' (پولی)';
  }
  function buildInvoice(opts) { // {id, no, client, sessions, abs, issueDate, rate}
    var c = opts.client, cur = c.currency || 'USD', rate = cur === 'TMN' ? 1 : opts.rate;
    if (!opts.sessions.length) return { error: 'هیچ جلسه‌ای انتخاب نشده.' };
    if (!(rate > 0) || rate % 1) return { error: 'نرخ ارز نامعتبر است.' };
    var items = [], total = 0;
    for (var i = 0; i < opts.sessions.length; i++) {
      var s = opts.sessions[i];
      if (s.clientId !== c.id) return { error: 'همه‌ی جلسه‌ها باید مال یک مراجع باشند.' };
      if (s.invoiceId) return { error: 'یکی از جلسه‌ها قبلاً در صورت‌حساب دیگری است.' };
      var amt = itemCharge(s, opts.abs);
      if (!(amt > 0)) return { error: 'جلسه‌ی رایگان یا بخشیده‌شده در صورت‌حساب نمی‌آید.' };
      items.push({ sessionId: s.id, amount: amt, date: s.date, minutes: s.minutes, label: itemLabel(s, opts.abs) });
      total += amt;
    }
    items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return { invoice: { id: opts.id, no: opts.no, clientId: c.id, currency: cur, issueDate: opts.issueDate, rate: rate,
      items: items, tomanTotal: total, requestedMinor: tomanToMinor(total, rate, cur), createdAt: Date.now() } };
  }
  function removeInvoiceItem(inv, sessionId) {
    var items = inv.items.filter(function (x) { return x.sessionId !== sessionId; });
    var total = items.reduce(function (a, x) { return a + x.amount; }, 0);
    return Object.assign({}, inv, { items: items, tomanTotal: total, requestedMinor: tomanToMinor(total, inv.rate, inv.currency) });
  }
  function nextInvoiceNo(invoices) { return invoices.reduce(function (m, x) { return Math.max(m, x.no || 0); }, 0) + 1; }
  /* ---------- پرداخت، اعتبار (پیش‌پرداخت) و بازگشت اعتبار ----------
     هر دریافت پول یک رکورد مستقل است: {kind:'payment', clientId, currency, amountMinor, rate, toman, alloc:[...]}.
     alloc می‌گوید کدام بخش آن به کدام صورت‌حساب ({invoiceId, minor}) یا بازگشت اعتبار ({refundId, minor}) رسیده.
     هر چه اختصاص نیافته، اعتبار (بستانکاری) مراجع است. بازگشت اعتبار: {kind:'refund', ...} که از اعتبار برداشته می‌شود.
     رکورد قدیمی (نسخه‌ی ۲.۰) با invoiceId و بدون alloc هنوز درست خوانده می‌شود. */
  function isRefund(p) { return p.kind === 'refund'; }
  function allocsOf(p) {
    if (isRefund(p)) return [];
    return p.alloc || (p.invoiceId ? [{ invoiceId: p.invoiceId, minor: p.amountMinor }] : []);
  }
  function allocatedMinor(p) { return allocsOf(p).reduce(function (a, x) { return a + x.minor; }, 0); }
  function unallocated(p) { return isRefund(p) ? 0 : p.amountMinor - allocatedMinor(p); }
  function byPayDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0); }
  function makePayment(opts) { // {id, clientId|invoice, currency, date, amountMinor, rate, kind}
    var cur = opts.invoice ? opts.invoice.currency : opts.currency, clientId = opts.invoice ? opts.invoice.clientId : opts.clientId;
    var rate = cur === 'TMN' ? 1 : opts.rate;
    if (!CUR[cur]) return { error: 'ارز نامعتبر است.' };
    if (!(opts.amountMinor > 0) || opts.amountMinor % 1) return { error: 'مبلغ نامعتبر است.' };
    if (!(rate > 0) || rate % 1) return { error: 'نرخ ارز نامعتبر است.' };
    var p = { id: opts.id, kind: opts.kind === 'refund' ? 'refund' : 'payment', clientId: clientId, date: opts.date, currency: cur,
      amountMinor: opts.amountMinor, rate: rate, toman: minorToToman(opts.amountMinor, rate, cur), createdAt: opts.createdAt || Date.now() };
    if (p.kind === 'payment') p.alloc = [];
    return { payment: p };
  }
  function withAlloc(p, target, minor) { // نسخه‌ی تازه‌ی پرداخت با یک اختصاص بیشتر (هم‌مقصدها جمع می‌شوند)
    var list = allocsOf(p).map(function (x) { return Object.assign({}, x); }), key = target.invoiceId ? 'invoiceId' : 'refundId', hit = null;
    list.forEach(function (x) { if (x[key] && x[key] === target[key]) hit = x; });
    if (hit) hit.minor += minor; else { var o = { minor: minor }; o[key] = target[key]; list.push(o); }
    var n = Object.assign({}, p, { alloc: list }); delete n.invoiceId; if (!n.kind) n.kind = 'payment';
    return n;
  }
  function invoiceStatus(inv, payments) {
    var parts = [], paid = 0, received = 0, fx = 0, seen = {}, mine = [];
    payments.forEach(function (p) {
      allocsOf(p).forEach(function (a) {
        if (a.invoiceId !== inv.id) return;
        var t = minorToToman(a.minor, p.rate, p.currency), f = t - minorToToman(a.minor, inv.rate, inv.currency);
        paid += a.minor; received += t; fx += f;
        parts.push({ payment: p, minor: a.minor, toman: t, fx: f, whole: a.minor === p.amountMinor });
        if (!seen[p.id]) { seen[p.id] = 1; mine.push(p); }
      });
    });
    parts.sort(function (a, b) { return byPayDate(a.payment, b.payment); });
    var rem = inv.requestedMinor - paid;
    return { parts: parts, payments: mine, paidMinor: paid, remainingMinor: Math.max(0, rem), overMinor: Math.max(0, -rem),
      receivedToman: received, fxToman: fx, status: paid <= 0 ? (inv.requestedMinor > 0 ? 'issued' : 'settled') : rem > 0 ? 'partial' : 'settled' };
  }
  // آیا این پول پیش از صدور صورت‌حساب رسیده بود (پیش‌پرداخت/بستانکاری)؟
  function paidFromCredit(p, inv) { return p.createdAt && inv.createdAt ? p.createdAt < inv.createdAt : p.date < inv.issueDate; }
  function fxDiff(p, inv) { // اختلاف نرخِ بخشی از پرداخت که به این صورت‌حساب رسیده
    var m = 0; allocsOf(p).forEach(function (a) { if (a.invoiceId === inv.id) m += a.minor; });
    return minorToToman(m, p.rate, p.currency) - minorToToman(m, inv.rate, inv.currency);
  }
  var INV_STATUS = { issued: 'صادرشده', partial: 'بخشی پرداخت‌شده', settled: 'تسویه‌شده' };
  // اعتبار آزاد مراجع در یک ارز
  function creditOf(payments, clientId, cur) {
    return payments.reduce(function (a, p) { return a + (p.clientId === clientId && p.currency === cur ? unallocated(p) : 0); }, 0);
  }
  // اختصاص FIFO اعتبار آزاد مراجع به یک مقصد (صورت‌حساب یا بازگشت اعتبار)، تا سقف need
  function allocateCredit(payments, clientId, cur, need, target) {
    var left = need, updated = [];
    payments.filter(function (p) { return p.clientId === clientId && p.currency === cur && unallocated(p) > 0; }).sort(byPayDate).forEach(function (p) {
      if (left <= 0) return;
      var take = Math.min(left, unallocated(p));
      updated.push(withAlloc(p, target, take)); left -= take;
    });
    return { updated: updated, minor: need - left };
  }
  function applyCredit(inv, payments) {
    var st = invoiceStatus(inv, payments);
    return allocateCredit(payments, inv.clientId, inv.currency, st.remainingMinor, { invoiceId: inv.id });
  }
  // پرداخت تازه: اول به این صورت‌حساب (یا اگر نباشد به صورت‌حساب‌های باز، قدیمی‌تر اول)، بقیه اعتبار می‌ماند
  function distributePayment(p, invoices, payments, onlyInvoiceId) {
    var open = invoices.filter(function (i) {
      return i.clientId === p.clientId && i.currency === p.currency && (!onlyInvoiceId || i.id === onlyInvoiceId);
    }).sort(function (a, b) { return a.issueDate < b.issueDate ? -1 : a.issueDate > b.issueDate ? 1 : (a.no || 0) - (b.no || 0); });
    var n = p;
    open.forEach(function (i) {
      var left = unallocated(n); if (left <= 0) return;
      var rem = invoiceStatus(i, payments).remainingMinor; if (rem <= 0) return;
      n = withAlloc(n, { invoiceId: i.id }, Math.min(left, rem));
    });
    return n;
  }
  function makeRefund(opts, payments) { // {id, clientId, currency, date, amountMinor, rate}
    var r = makePayment(Object.assign({}, opts, { kind: 'refund' })); if (r.error) return r;
    var a = allocateCredit(payments, opts.clientId, r.payment.currency, r.payment.amountMinor, { refundId: opts.id });
    if (a.minor < r.payment.amountMinor) return { error: 'مبلغ بازگشت از اعتبار مراجع بیشتر است.' };
    return { refund: r.payment, updated: a.updated };
  }
  // برداشتن همه‌ی اختصاص‌ها به یک مقصد (حذف صورت‌حساب یا حذف بازگشت اعتبار): پول به اعتبار برمی‌گردد
  function releaseTarget(payments, key, id) {
    var out = [];
    payments.forEach(function (p) {
      var a = allocsOf(p); if (!a.some(function (x) { return x[key] === id; })) return;
      var n = Object.assign({}, p, { alloc: a.filter(function (x) { return x[key] !== id; }).map(function (x) { return Object.assign({}, x); }) });
      delete n.invoiceId; if (!n.kind) n.kind = 'payment'; out.push(n);
    });
    return out;
  }
  // اگر مبلغ صورت‌حساب کم شد و پرداختی‌اش بیشتر از آن است، اضافه (از آخرین پرداخت‌ها) به اعتبار برمی‌گردد
  function trimInvoice(inv, payments) {
    var over = invoiceStatus(inv, payments).overMinor, out = [];
    if (!over) return out;
    payments.filter(function (p) { return allocsOf(p).some(function (x) { return x.invoiceId === inv.id; }); }).sort(byPayDate).reverse().forEach(function (p) {
      if (over <= 0) return;
      var list = allocsOf(p).map(function (x) { return Object.assign({}, x); });
      list.forEach(function (x) { if (x.invoiceId === inv.id && over > 0) { var c = Math.min(over, x.minor); x.minor -= c; over -= c; } });
      var n = Object.assign({}, p, { alloc: list.filter(function (x) { return x.minor > 0; }) }); delete n.invoiceId; if (!n.kind) n.kind = 'payment';
      out.push(n);
    });
    return out;
  }
  // تبدیل پرداخت‌های نسخه‌ی ۲.۰ به شکل تازه؛ اضافه‌پرداخت قدیمی اعتبار می‌شود
  function migratePayments(invoices, payments) {
    var invMap = {}, used = {}, out = [];
    invoices.forEach(function (i) { invMap[i.id] = i; });
    payments.forEach(function (p) { if (p.alloc) p.alloc.forEach(function (a) { if (a.invoiceId) used[a.invoiceId] = (used[a.invoiceId] || 0) + a.minor; }); });
    payments.filter(function (p) { return !p.alloc && !isRefund(p); }).sort(byPayDate).forEach(function (p) {
      var inv = invMap[p.invoiceId], m = 0;
      if (inv) { m = Math.min(Math.max(0, inv.requestedMinor - (used[inv.id] || 0)), p.amountMinor); used[inv.id] = (used[inv.id] || 0) + m; }
      var n = Object.assign({}, p, { kind: 'payment', clientId: p.clientId || (inv && inv.clientId), alloc: m ? [{ invoiceId: inv.id, minor: m }] : [] });
      delete n.invoiceId; out.push(n);
    });
    return out;
  }
  // حساب هر مراجع به تفکیک ارز: due = طلب باز صورت‌حساب‌ها، credit = اعتبار آزاد
  function clientAccounts(invoices, payments) {
    var out = {};
    function slot(cid, cur) { var c = out[cid] || (out[cid] = {}); return c[cur] || (c[cur] = { due: 0, credit: 0 }); }
    invoices.forEach(function (inv) { var st = invoiceStatus(inv, payments); slot(inv.clientId, inv.currency).due += st.remainingMinor; if (st.overMinor) slot(inv.clientId, inv.currency).credit += st.overMinor; });
    payments.forEach(function (p) { var u = unallocated(p); if (u > 0) slot(p.clientId, p.currency).credit += u; });
    return out;
  }
  function clientBalances(invoices, payments) { // خالص: مثبت یعنی طلب، منفی یعنی بستانکاری مراجع
    var acc = clientAccounts(invoices, payments), out = {};
    Object.keys(acc).forEach(function (cid) { out[cid] = {}; Object.keys(acc[cid]).forEach(function (k) { out[cid][k] = acc[cid][k].due - acc[cid][k].credit; }); });
    return out;
  }
  function uninvoiced(sessions, abs, clientId) {
    var r = { count: 0, toman: 0 };
    sessions.forEach(function (s) {
      if (s.invoiceId || (clientId && s.clientId !== clientId)) return;
      var k = chargeInfo(s, abs).kind;
      if (k === 'held' || k === 'charged') { r.count++; r.toman += s.amount; }
    });
    return r;
  }
  // دریافتی در روز واریز با تومانِ نرخ همان روز (پیش‌پرداخت هم)؛ بازگشت اعتبار در روز خودش کم می‌شود.
  function receivedSummary(payments, from, to) {
    var r = { total: 0, count: 0, refunds: 0, byClient: {} };
    payments.forEach(function (p) {
      if (p.date < from || p.date > to) return;
      var v = isRefund(p) ? -p.toman : p.toman;
      r.total += v; if (isRefund(p)) r.refunds++; else r.count++;
      r.byClient[p.clientId] = (r.byClient[p.clientId] || 0) + v;
    });
    return r;
  }
  function invoiceText(inv, client, payments) {
    var lines = ['صورت‌حساب شماره ' + faNum(inv.no) + (client && client.name ? ' — ' + client.name : ''), 'تاریخ: ' + jDateStr(inv.issueDate, true) + ' (' + gDateStr(inv.issueDate) + ')', ''];
    inv.items.forEach(function (x) {
      lines.push('• ' + weekdayName(x.date) + ' ' + jDateStr(x.date) + ' (' + gDateStr(x.date) + ')، ' + faNum(x.minutes) + ' دقیقه' + (x.label === 'برگزارشده' || x.label === 'پیش‌رو' ? '' : '، ' + x.label) + ': ' + money(x.amount) + ' تومان');
    });
    lines.push('', 'جمع: ' + money(inv.tomanTotal) + ' تومان');
    if (inv.currency !== 'TMN') lines.push('معادل: ' + fmtCur(inv.requestedMinor, inv.currency) + ' (نرخ ' + money(inv.rate) + ' تومان)');
    if (payments) {
      var st = invoiceStatus(inv, payments), credit = creditOf(payments, inv.clientId, inv.currency);
      if (st.paidMinor) {
        var fc = st.parts.filter(function (x) { return paidFromCredit(x.payment, inv); }).length;
        lines.push('پرداخت‌شده' + (!fc ? '' : fc === st.parts.length ? ' از پیش‌پرداخت' : ' (از جمله از پیش‌پرداخت)') + ': ' + fmtCur(st.paidMinor, inv.currency));
        lines.push(st.remainingMinor ? 'مانده‌ی قابل پرداخت: ' + fmtCur(st.remainingMinor, inv.currency) : 'این صورت‌حساب تسویه شده است.');
      }
      if (credit > 0) lines.push('اعتبار باقی‌مانده‌ی شما: ' + fmtCur(credit, inv.currency));
    }
    return lines.join('\n');
  }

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
    var iids = {}, invoices = d.invoices || [], payments = d.payments || [];
    for (i = 0; i < invoices.length; i++) {
      var v = invoices[i];
      if (!v || typeof v.id !== 'string' || !cids[v.clientId] || !Array.isArray(v.items) || !(v.rate > 0) || !CUR[v.currency]) return { ok: false, error: 'اطلاعات یک صورت‌حساب ناقص است.' };
      iids[v.id] = 1;
    }
    var pids = {};
    for (i = 0; i < payments.length; i++) if (payments[i] && payments[i].kind === 'refund') pids[payments[i].id] = 1;
    for (i = 0; i < payments.length; i++) {
      var p = payments[i];
      if (!p || typeof p.id !== 'string' || !(p.amountMinor > 0) || !(p.rate > 0)) return { ok: false, error: 'اطلاعات یک پرداخت ناقص است.' };
      if (p.alloc || p.kind) { // شکل تازه
        if (!cids[p.clientId] || !CUR[p.currency]) return { ok: false, error: 'اطلاعات یک پرداخت ناقص است.' };
        var al = p.alloc || [], sum = 0;
        if (!Array.isArray(al)) return { ok: false, error: 'اطلاعات یک پرداخت ناقص است.' };
        for (var j = 0; j < al.length; j++) {
          var a = al[j];
          if (!a || !(a.minor > 0) || !(a.invoiceId ? iids[a.invoiceId] : pids[a.refundId])) return { ok: false, error: 'اختصاص یک پرداخت به صورت‌حساب نامعتبر است.' };
          sum += a.minor;
        }
        if (sum > p.amountMinor) return { ok: false, error: 'اختصاص یک پرداخت از مبلغش بیشتر است.' };
      } else if (!iids[p.invoiceId]) return { ok: false, error: 'اطلاعات یک پرداخت ناقص است.' };
    }
    return { ok: true, counts: { clients: clients.length, sessions: sessions.length, invoices: invoices.length, payments: payments.length }, exportedAt: o.exportedAt };
  }

  /* ---------- جستجوی مراجع (فارسی‌محور) ---------- */
  // keepSpaces: فاصله‌ها یکی می‌شوند ولی می‌مانند (نیم‌فاصله همیشه حذف می‌شود)
  function normFa(s, keepSpaces) {
    var t = toEnDigits(s).toLowerCase()
      .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه').replace(/[أإآٱ]/g, 'ا').replace(/ؤ/g, 'و')
      .replace(/[\u064B-\u065F\u0670\u0640\u200c\u200d\u200e\u200f]/g, '');
    return keepSpaces ? t.replace(/\s+/g, ' ').trim() : t.replace(/\s+/g, '');
  }
  // هر کلمه‌ی جستجو باید در نام باشد. «محمدرضا» با «محمد رضا» هم جور است، ولی تکه‌ای که از وسط یک کلمه
  // شروع شود و از مرز کلمه بگذرد (مثل «ارش» در «نگار شاه») جور نیست.
  function matchClient(name, query) {
    var n1 = normFa(name, true), words = n1.split(' '), n2 = words.join(''), starts = [], pos = 0;
    words.forEach(function (w) { starts.push(pos); pos += w.length; });
    var toks = String(query || '').split(/\s+/).map(function (x) { return normFa(x); }).filter(Boolean);
    return toks.every(function (t) {
      if (n1.indexOf(t) >= 0) return true;
      return starts.some(function (i) { return n2.substr(i, t.length) === t; });
    });
  }
  // فیلتر و مرتب‌سازی: شروع‌شونده با عبارت جستجو، بعد آخرین جلسه‌ی تا امروز (تازه‌تر بالاتر)، بعد نام.
  function rankClients(clients, sessions, query, today) {
    var last = {}, q = normFa(query || '');
    sessions.forEach(function (s) { if (s.date <= today && (!last[s.clientId] || s.date > last[s.clientId])) last[s.clientId] = s.date; });
    return clients.filter(function (c) { return matchClient(c.name, query); }).sort(function (a, b) {
      if (q) { var pa = normFa(a.name).indexOf(q) === 0, pb = normFa(b.name).indexOf(q) === 0; if (pa !== pb) return pa ? -1 : 1; }
      var la = last[a.id] || '', lb = last[b.id] || '';
      if (la !== lb) return la > lb ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'fa');
    });
  }

  /* ---------- تداخل جلسه‌ها ---------- */
  function toMinutes(t) { var a = t.split(':'); return +a[0] * 60 + +a[1]; }
  function absMin(date, time) { return diffDays('2000-01-01', date) * 1440 + toMinutes(time); }
  // cands: جلسه‌های تازه یا ویرایش‌شده. با جلسه‌های دیگر (به‌جز لغو و غیبت) مقایسه می‌شوند؛ عبور از نیمه‌شب هم حساب است.
  function findClashes(cands, sessions) {
    var ids = {}, res = [];
    cands.forEach(function (c) { ids[c.id] = 1; });
    var others = sessions.filter(function (s) { return !ids[s.id] && !isAbsence(s); });
    cands.forEach(function (c) {
      if (isAbsence(c) || !(c.minutes > 0)) return;
      var a = absMin(c.date, c.time), ae = a + c.minutes;
      others.forEach(function (o) {
        var b = absMin(o.date, o.time);
        if (a < b + o.minutes && b < ae) res.push({ session: c, other: o });
      });
    });
    return res;
  }

  /* ---------- چیدمان تایم‌لاین ---------- */
  // items: [{id, start, end}] به دقیقه از نیمه‌شبِ همان روز. جلسه‌های هم‌پوشان در ستون‌های کنار هم قرار می‌گیرند.
  function layoutDay(items) {
    var sorted = items.slice().sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var out = [], cluster = [], laneEnds = [], clusterEnd = -Infinity;
    function flush() { var n = laneEnds.length; cluster.forEach(function (x) { x.lanes = n; }); cluster = []; laneEnds = []; }
    sorted.forEach(function (it) {
      if (it.start >= clusterEnd) { flush(); clusterEnd = -Infinity; }
      var lane = -1;
      for (var i = 0; i < laneEnds.length; i++) if (laneEnds[i] <= it.start) { lane = i; break; }
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(it.end); } else laneEnds[lane] = it.end;
      var o = { id: it.id, start: it.start, end: it.end, lane: lane, lanes: 1 };
      cluster.push(o); out.push(o); clusterEnd = Math.max(clusterEnd, it.end);
    });
    flush();
    return out;
  }
  // بازه‌ی ساعت‌های نمایش: پیش‌فرض [h0, h1] که اگر جلسه‌ای بیرون از آن باشد، خودکار بزرگ می‌شود.
  function timelineBounds(items, h0, h1) {
    var from = h0 * 60, to = h1 * 60;
    items.forEach(function (it) { if (it.start < from) from = it.start; if (it.end > to) to = it.end; });
    return { from: Math.floor(from / 60), to: Math.min(Math.ceil(to / 60), 34) };
  }

  /* ---------- درآمد روزبه‌روز ---------- */
  function dailyBreakdown(sessions, payments, from, to) {
    var abs = computeAbsences(sessions), map = {}, out = [];
    for (var d = from; d <= to; d = addDays(d, 1)) { map[d] = { date: d, sessions: 0, held: 0, minutes: 0, earned: 0, received: 0, payments: 0 }; out.push(map[d]); }
    sessions.forEach(function (s) {
      var r = map[s.date]; if (!r) return;
      r.sessions++;
      if (s.status === 'held') { r.held++; r.minutes += s.minutes; r.earned += s.amount; }
      else if (isAbsence(s) && chargeInfo(s, abs).kind === 'charged') r.earned += s.amount;
    });
    payments.forEach(function (p) { var r = map[p.date]; if (r) { r.received += isRefund(p) ? -p.toman : p.toman; r.payments++; } });
    return out;
  }

  /* ---------- گزارش سالانه‌ی شمسی ---------- */
  function jYearRange(jy) { return [fromJalali(jy, 1, 1), fromJalali(jy, 12, jMonthLength(jy, 12))]; }
  function yearSummary(sessions, payments, jy, nowMs) {
    var KEYS = ['earned', 'held', 'minutes', 'chargedAbs', 'freeAbs', 'received'];
    var months = [], total = {}, byClient = {};
    KEYS.forEach(function (k) { total[k] = 0; });
    function slot(cid) { return byClient[cid] || (byClient[cid] = { earned: 0, held: 0, minutes: 0, received: 0 }); }
    for (var m = 1; m <= 12; m++) {
      var r = jMonthRange(jy, m), inc = incomeSummary(sessions, r[0], r[1], nowMs), rec = receivedSummary(payments, r[0], r[1]);
      var row = { jm: m, from: r[0], to: r[1], earned: inc.earned, held: inc.held, minutes: inc.minutes, chargedAbs: inc.chargedAbs, freeAbs: inc.freeAbs, received: rec.total };
      months.push(row);
      KEYS.forEach(function (k) { total[k] += row[k]; });
      Object.keys(inc.byClient).forEach(function (cid) { var b = slot(cid), v = inc.byClient[cid]; b.earned += v.earned; b.held += v.held; b.minutes += v.minutes; });
      Object.keys(rec.byClient).forEach(function (cid) { slot(cid).received += rec.byClient[cid]; });
    }
    return { jy: jy, from: jYearRange(jy)[0], to: jYearRange(jy)[1], months: months, total: total, byClient: byClient };
  }

  /* ---------- خروجی CSV برای Excel ---------- */
  // BOM اول فایل لازم است تا Excel فارسی را درست نشان دهد. اعداد با رقم لاتین تا قابل محاسبه باشند.
  function csvCell(v) { var s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }
  function jSlash(date) { var j = toJalali(date); return j.jy + '/' + pad(j.jm) + '/' + pad(j.jd); }
  function minorPlain(minor, cur) { return curInfo(cur).minor === 1 ? String(minor) : (minor < 0 ? '-' : '') + Math.floor(Math.abs(minor) / 100) + '.' + pad(Math.abs(minor) % 100); }
  function byId(list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; }
  function sessionsCsv(sessions, clients, invoices, from, to, nowMs) {
    var abs = computeAbsences(sessions), cm = byId(clients), im = byId(invoices);
    var FIN = { held: 'درآمد', free: 'غیبت رایگان', charged: 'غیبت پولی', forgiven: 'بخشیده‌شده' };
    var rows = [['تاریخ شمسی', 'تاریخ میلادی', 'روز', 'ساعت (تهران)', 'مراجع', 'مدت (دقیقه)', 'وضعیت', 'وضعیت مالی', 'مبلغ حساب‌شده (تومان)', 'تعرفه‌ی ۶۰ دقیقه (تومان)', 'شماره‌ی صورت‌حساب']];
    sessions.filter(function (s) { return s.date >= from && s.date <= to; }).sort(bySortKey).forEach(function (s) {
      var ci = chargeInfo(s, abs), sch = s.status === 'scheduled', inv = s.invoiceId ? im[s.invoiceId] : null;
      rows.push([jSlash(s.date), s.date, weekdayName(s.date), s.time, (cm[s.clientId] || {}).name || '', s.minutes, STATUS[s.status],
        sch ? (isPast(s, nowMs) ? 'بی‌وضعیت' : 'پیش‌رو') : FIN[ci.kind], sch ? '' : ci.charge, s.rateUsed, inv ? inv.no : '']);
    });
    return toCsv(rows);
  }
  function paymentsCsv(payments, clients, invoices, from, to) {
    var cm = byId(clients), im = byId(invoices);
    var rows = [['تاریخ شمسی', 'تاریخ میلادی', 'مراجع', 'نوع', 'مبلغ', 'ارز', 'نرخ (تومان)', 'معادل تومان', 'صورت‌حساب‌ها', 'به بستانکاری']];
    payments.filter(function (p) { return p.date >= from && p.date <= to; }).slice().sort(byPayDate).forEach(function (p) {
      var rf = isRefund(p), inv = allocsOf(p).filter(function (a) { return a.invoiceId && im[a.invoiceId]; }).map(function (a) { return im[a.invoiceId].no; });
      rows.push([jSlash(p.date), p.date, (cm[p.clientId] || {}).name || '', rf ? 'بازگشت اعتبار' : 'دریافت', minorPlain(rf ? -p.amountMinor : p.amountMinor, p.currency),
        curInfo(p.currency).name, p.currency === 'TMN' ? '' : p.rate, rf ? -p.toman : p.toman, inv.join(' و '), rf ? '' : minorPlain(unallocated(p), p.currency)]);
    });
    return toCsv(rows);
  }

  /* ---------- داده‌ی تصویر صورت‌حساب ---------- */
  function invoiceModel(inv, client, payments, issuer) {
    var isT = inv.currency === 'TMN', rows = inv.items.map(function (x) {
      return { date: weekdayName(x.date) + ' ' + jDateStr(x.date, true), gdate: gDateStr(x.date), desc: faNum(x.minutes) + ' دقیقه' + (x.label === 'برگزارشده' || x.label === 'پیش‌رو' ? '' : '، ' + x.label), amount: money(x.amount) };
    });
    var totals = [{ label: 'جمع', value: money(inv.tomanTotal) + ' تومان', strong: isT }];
    if (!isT) totals.push({ label: 'معادل (نرخ ' + money(inv.rate) + ' تومان)', value: fmtCur(inv.requestedMinor, inv.currency), strong: true });
    var st = payments ? invoiceStatus(inv, payments) : null, credit = payments ? creditOf(payments, inv.clientId, inv.currency) : 0;
    if (st && st.paidMinor) {
      var fc = st.parts.filter(function (x) { return paidFromCredit(x.payment, inv); }).length;
      totals.push({ label: 'پرداخت‌شده' + (!fc ? '' : fc === st.parts.length ? ' از پیش‌پرداخت' : ' (با پیش‌پرداخت)'), value: fmtCur(st.paidMinor, inv.currency) });
      totals.push(st.remainingMinor ? { label: 'مانده‌ی قابل پرداخت', value: fmtCur(st.remainingMinor, inv.currency), strong: true, accent: true } : { label: 'وضعیت', value: 'تسویه‌شده ✓', ok: true });
    }
    if (credit > 0) totals.push({ label: 'اعتبار باقی‌مانده‌ی شما', value: fmtCur(credit, inv.currency), ok: true });
    return { title: 'صورت‌حساب شماره ' + faNum(inv.no), issuer: issuer || '', client: client && client.name || '',
      date: jDateStr(inv.issueDate, true) + '  (' + gDateStr(inv.issueDate) + ')', rows: rows, totals: totals,
      status: st ? st.status : 'issued' };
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
    jMonthRange: jMonthRange, addJMonth: addJMonth, buildBackup: buildBackup, validateBackup: validateBackup,
    CUR: CUR, curInfo: curInfo, tomanToMinor: tomanToMinor, minorToToman: minorToToman, fmtCur: fmtCur, parseMinor: parseMinor,
    itemCharge: itemCharge, invoiceable: invoiceable, buildInvoice: buildInvoice, removeInvoiceItem: removeInvoiceItem,
    nextInvoiceNo: nextInvoiceNo, makePayment: makePayment, fxDiff: fxDiff, invoiceStatus: invoiceStatus, INV_STATUS: INV_STATUS,
    clientBalances: clientBalances, clientAccounts: clientAccounts, uninvoiced: uninvoiced,
    isRefund: isRefund, allocsOf: allocsOf, paidFromCredit: paidFromCredit, unallocated: unallocated, creditOf: creditOf, allocateCredit: allocateCredit, applyCredit: applyCredit,
    distributePayment: distributePayment, makeRefund: makeRefund, releaseTarget: releaseTarget, trimInvoice: trimInvoice, migratePayments: migratePayments, receivedSummary: receivedSummary, invoiceText: invoiceText,
    normFa: normFa, matchClient: matchClient, rankClients: rankClients, toMinutes: toMinutes, findClashes: findClashes,
    layoutDay: layoutDay, timelineBounds: timelineBounds, dailyBreakdown: dailyBreakdown,
    seriesStep: seriesStep, moveSeries: moveSeries, usualSlot: usualSlot, clientTimes: clientTimes, clientsWithoutUpcoming: clientsWithoutUpcoming,
    jYearRange: jYearRange, yearSummary: yearSummary, toCsv: toCsv, sessionsCsv: sessionsCsv, paymentsCsv: paymentsCsv, invoiceModel: invoiceModel
  };
});
