/* WATCH-RA core logic, version 2.0.4
   Pure functions only: no screen, no storage. The same file runs in the phone browser
   (window.WR) and in Node for testing (module.exports).
   Thresholds marked OPERATIONAL are the investigators' own definitions and are to be
   locked before the Phase 1 analysis. */
(function (root) {
  'use strict';
  var WR = {};
  WR.VERSION = '2.0.4';

  /* ---------------------------------------------------------------- dates */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  WR.pad2 = pad2;
  WR.ymd = function (d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  WR.parseYmd = function (s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0); };
  WR.addDays = function (s, n) { var d = WR.parseYmd(s); d.setDate(d.getDate() + n); return WR.ymd(d); };
  WR.daysBetween = function (a, b) { return Math.round((WR.parseYmd(b) - WR.parseYmd(a)) / 86400000); };
  WR.hhmm = function (min) { if (min == null || isNaN(min)) return ''; min = Math.round(min); return pad2(Math.floor(min / 60) % 24) + ':' + pad2(min % 60); };
  WR.WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  WR.weekday = function (s) { return WR.parseYmd(s).getDay(); };
  /* National holidays observed across India. State holidays are added by the investigator in Settings. */
  WR.NATIONAL_HOLIDAYS = ['01-26', '08-15', '10-02'];
  WR.isHoliday = function (s, extra) {
    if (WR.NATIONAL_HOLIDAYS.indexOf(s.slice(5)) >= 0) return true;
    return !!(extra && extra.indexOf(s) >= 0);
  };

  /* ---------------------------------------------------------------- statistics */
  WR.mean = function (a) { if (!a.length) return null; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; };
  WR.sd = function (a) { if (a.length < 2) return null; var m = WR.mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / (a.length - 1)); };
  WR.median = function (a) { if (!a.length) return null; var b = a.slice().sort(function (x, y) { return x - y; }); var h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
  WR.round = function (x, d) { if (x == null || isNaN(x)) return null; var p = Math.pow(10, d || 0); return Math.round(x * p) / p; };

  WR.ranks = function (a) {
    var idx = a.map(function (v, i) { return [v, i]; }).sort(function (p, q) { return p[0] - q[0]; });
    var r = new Array(a.length), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      var avg = (i + j) / 2 + 1;
      for (var k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  WR.pearson = function (x, y) {
    var n = x.length; if (n < 3 || y.length !== n) return null;
    var mx = WR.mean(x), my = WR.mean(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    if (sxx === 0 || syy === 0) return null;
    return sxy / Math.sqrt(sxx * syy);
  };
  function lgamma(x) {
    var c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    var y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
    var s = 1.000000000190015;
    for (var j = 0; j < 6; j++) { y += 1; s += c[j] / y; }
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function betacf(a, b, x) {
    var MAXIT = 300, EPS = 3e-14, FPMIN = 1e-300;
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; var h = d;
    for (var m = 1; m <= MAXIT; m++) {
      var m2 = 2 * m, aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d;
      var del = d * c; h *= del; if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  function betai(a, b, x) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  /* two-sided P value of a t statistic */
  WR.tP = function (t, df) { if (df <= 0 || t == null || isNaN(t)) return null; if (!isFinite(t)) return 0; return betai(df / 2, 0.5, df / (df + t * t)); };
  function corrP(r, df) { if (r == null) return null; if (Math.abs(r) >= 1) return 0; return WR.tP(r * Math.sqrt(df / (1 - r * r)), df); }

  /* Spearman rank correlation. Returns {r, p, n}; r is null when n < 3 or a variable is constant. */
  WR.spearman = function (x, y) {
    var xs = [], ys = [];
    for (var i = 0; i < x.length; i++) if (x[i] != null && y[i] != null && !isNaN(x[i]) && !isNaN(y[i])) { xs.push(+x[i]); ys.push(+y[i]); }
    var n = xs.length; if (n < 3) return { r: null, p: null, n: n };
    var r = WR.pearson(WR.ranks(xs), WR.ranks(ys));
    return { r: r, p: corrP(r, n - 2), n: n };
  };
  /* Repeated-measures correlation (Bakdash and Marusich, 2017): the common within-patient
     association. Each variable is centred on the patient's own mean; df = N - k - 1. */
  WR.rmcorr = function (ids, x, y) {
    var g = {}, i;
    for (i = 0; i < ids.length; i++) {
      if (x[i] == null || y[i] == null || isNaN(x[i]) || isNaN(y[i])) continue;
      (g[ids[i]] = g[ids[i]] || []).push([+x[i], +y[i]]);
    }
    var sxy = 0, sxx = 0, syy = 0, N = 0, k = 0;
    Object.keys(g).forEach(function (id) {
      var a = g[id]; if (a.length < 2) return;
      var mx = WR.mean(a.map(function (p) { return p[0]; })), my = WR.mean(a.map(function (p) { return p[1]; }));
      a.forEach(function (p) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); syy += (p[1] - my) * (p[1] - my); });
      N += a.length; k++;
    });
    var df = N - k - 1;
    if (k < 1 || df < 1 || sxx === 0 || syy === 0) return { r: null, p: null, n: N, k: k, df: df };
    var r = sxy / Math.sqrt(sxx * syy);
    return { r: r, p: corrP(r, df), n: N, k: k, df: df };
  };

  /* ---------------------------------------------------------------- DAS28-CRP and flare */
  /* DAS28-CRP = 0.56*sqrt(TJC28) + 0.28*sqrt(SJC28) + 0.36*ln(CRP + 1) + 0.014*GH + 0.96
     CRP in mg/L, GH = patient global assessment of health, 0 to 100 mm. */
  WR.das28crp = function (tjc, sjc, crp, gh) {
    if ([tjc, sjc, crp, gh].some(function (v) { return v == null || v === '' || isNaN(v); })) return null;
    tjc = +tjc; sjc = +sjc; crp = +crp; gh = +gh;
    if (tjc < 0 || tjc > 28 || sjc < 0 || sjc > 28 || crp < 0 || gh < 0 || gh > 100) return null;
    return 0.56 * Math.sqrt(tjc) + 0.28 * Math.sqrt(sjc) + 0.36 * Math.log(crp + 1) + 0.014 * gh + 0.96;
  };
  WR.dasCategory = function (d) { if (d == null) return ''; return d < 2.6 ? 'Remission' : d <= 3.2 ? 'Low' : d <= 5.1 ? 'Moderate' : 'High'; };
  /* DAS28-based flare: rise of more than 1.2 from the reference visit, or more than 0.6 when the
     current DAS28 is 3.2 or above (van der Maas et al., 2013, criterion 2). */
  WR.dasFlare = function (ref, cur) {
    if (ref == null || cur == null) return null;
    /* scores are compared as reported, to two decimal places */
    cur = Math.round(cur * 100) / 100; ref = Math.round(ref * 100) / 100;
    var rise = Math.round((cur - ref) * 100) / 100;
    return rise > 1.2 || (rise > 0.6 && cur >= 3.2);
  };
  WR.JOINTS28 = ['R_shoulder', 'R_elbow', 'R_wrist', 'R_MCP1', 'R_MCP2', 'R_MCP3', 'R_MCP4', 'R_MCP5', 'R_IP1', 'R_PIP2', 'R_PIP3', 'R_PIP4', 'R_PIP5', 'R_knee',
    'L_shoulder', 'L_elbow', 'L_wrist', 'L_MCP1', 'L_MCP2', 'L_MCP3', 'L_MCP4', 'L_MCP5', 'L_IP1', 'L_PIP2', 'L_PIP3', 'L_PIP4', 'L_PIP5', 'L_knee'];

  /* ---------------------------------------------------------------- phone task read-outs */
  /* Geometry of the task, in millimetres (identical on every phone after calibration). */
  WR.TASK = { tapDiameter: 12, tapSeparation: 40, tapSeconds: 8, dragDisc: 12, dragTrack: 60, dragRing: 16, dragSnap: 2, dragStrokes: 3, typeDigits: 10, countdown: 3 };

  /* taps: [{t (ms from start), x, y (mm, origin midway between the circles)}] */
  WR.tapMetrics = function (taps) {
    var half = WR.TASK.tapSeparation / 2, rad = WR.TASK.tapDiameter / 2;
    var last = null, correct = [], dists = [], errors = 0;
    taps.forEach(function (p) {
      var dA = Math.hypot(p.x + half, p.y), dB = Math.hypot(p.x - half, p.y);
      var which = dA <= rad ? 'A' : dB <= rad ? 'B' : null;
      if (which && which !== last) { correct.push(p.t); dists.push(which === 'A' ? dA : dB); last = which; } else errors++;
    });
    var iti = []; for (var i = 1; i < correct.length; i++) iti.push(correct[i] - correct[i - 1]);
    return {
      tap_n_correct: correct.length, tap_n_error: errors,
      tap_iti_mean_ms: WR.round(WR.mean(iti), 1), tap_iti_sd_ms: WR.round(WR.sd(iti), 1),
      tap_dist_mean_mm: WR.round(WR.mean(dists), 2)
    };
  };
  /* strokes: [{ms, dev (max deviation from the line, mm), lifts}] */
  WR.dragMetrics = function (strokes) {
    var ms = strokes.map(function (s) { return s.ms; }), dev = strokes.map(function (s) { return s.dev; });
    var lifts = 0; strokes.forEach(function (s) { lifts += s.lifts || 0; });
    return { drag_n: strokes.length, drag_time_mean_ms: WR.round(WR.mean(ms), 0), drag_dev_max_mm: WR.round(dev.length ? Math.max.apply(null, dev) : null, 2), drag_dev_mean_mm: WR.round(WR.mean(dev), 2), drag_lifts: lifts };
  };
  /* keys: [{t, k}] where k is '0'..'9' or 'B' (backspace); target: the 10-digit string shown */
  WR.typeMetrics = function (keys, target) {
    var typed = '', wrong = 0, corr = 0, doneAt = null;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i].k;
      if (k === 'B') { if (typed.length) { typed = typed.slice(0, -1); corr++; } continue; }
      if (typed.length >= target.length) { wrong++; continue; }
      if (target.charAt(typed.length) !== k) wrong++;
      typed += k;
      if (typed === target) { doneAt = keys[i].t; break; }
    }
    var used = doneAt == null ? keys : keys.filter(function (e) { return e.t <= doneAt; });
    var gaps = []; for (var j = 1; j < used.length; j++) gaps.push(used[j].t - used[j - 1].t);
    return {
      type_complete: doneAt != null ? 1 : 0,
      type_time_s: doneAt != null && used.length ? WR.round((doneAt - used[0].t) / 1000, 2) : null,
      type_iki_mean_ms: WR.round(WR.mean(gaps), 1), type_wrong: wrong, type_corrections: corr
    };
  };
  WR.randomDigits = function (n, rnd) { var s = ''; rnd = rnd || Math.random; for (var i = 0; i < n; i++) s += Math.floor(rnd() * 10); return s; };

  /* Self-reported duration of morning stiffness, asked once a day. */
  WR.EMS = [
    { code: 0, label: 'No stiffness', mid: 0 }, { code: 1, label: 'Less than 15 minutes', mid: 7.5 },
    { code: 2, label: '15 to 30 minutes', mid: 22.5 }, { code: 3, label: '30 to 60 minutes', mid: 45 },
    { code: 4, label: '1 to 2 hours', mid: 90 }, { code: 5, label: 'More than 2 hours', mid: 150 },
    { code: 6, label: 'Still stiff now', mid: null }
  ];

  /* ---------------------------------------------------------------- band data: reading Google Health API points */
  function dateObjToYmd(d) {
    if (!d) return null;
    if (typeof d === 'string') return d.slice(0, 10);
    if (d.year) return d.year + '-' + pad2(d.month || 1) + '-' + pad2(d.day || 1);
    return null;
  }
  function offsetSec(s) { if (s == null) return null; var m = /^(-?\d+(?:\.\d+)?)s$/.exec(String(s)); return m ? parseFloat(m[1]) : null; }
  /* Local (civil) date and minute of day for one end of an interval or for a sample time. */
  function civil(civilObj, utcIso, utcOffset, fallbackOffsetSec) {
    if (civilObj && civilObj.date) {
      var t = civilObj.time || {};
      return { date: dateObjToYmd(civilObj.date), min: (t.hours || 0) * 60 + (t.minutes || 0) + (t.seconds || 0) / 60 };
    }
    if (!utcIso) return null;
    var ms = Date.parse(utcIso); if (isNaN(ms)) return null;
    var off = offsetSec(utcOffset); if (off == null) off = fallbackOffsetSec;
    if (off == null) { var d0 = new Date(ms); return { date: WR.ymd(d0), min: d0.getHours() * 60 + d0.getMinutes() + d0.getSeconds() / 60 }; }
    var d = new Date(ms + off * 1000);
    return { date: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()), min: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 };
  }
  WR._civil = civil;
  function emptyDay() { return { steps: {}, sleep: [] }; }
  function day(acc, date) { return acc.days[date] || (acc.days[date] = emptyDay()); }

  /* acc = {days:{}, hr:{}} is filled in place. Any mixture of data types may be passed. Returns counts by type. */
  WR.ingestPoints = function (acc, points, fallbackOffsetSec) {
    var n = { steps: 0, sleep: 0, heartRate: 0, rhr: 0, hrv: 0, temp: 0, sedentary: 0, other: 0 };
    acc.days = acc.days || {}; acc.hr = acc.hr || {};
    (points || []).forEach(function (p) {
      var a, b, d, v;
      if (p.steps) {
        a = civil(p.steps.interval && p.steps.interval.civilStartTime, p.steps.interval && p.steps.interval.startTime, p.steps.interval && p.steps.interval.startUtcOffset, fallbackOffsetSec);
        if (!a) return;
        var cnt = +p.steps.count || 0, mins = 1;
        if (p.steps.interval.startTime && p.steps.interval.endTime) mins = Math.max(1, Math.round((Date.parse(p.steps.interval.endTime) - Date.parse(p.steps.interval.startTime)) / 60000));
        for (var i = 0; i < mins; i++) {
          var m = Math.floor(a.min) + i, dd = a.date;
          while (m >= 1440) { m -= 1440; dd = WR.addDays(dd, 1); }
          d = day(acc, dd); d.steps[m] = (d.steps[m] || 0) + cnt / mins;
        }
        n.steps++;
      } else if (p.sleep) {
        var iv = p.sleep.interval || {};
        a = civil(iv.civilStartTime, iv.startTime, iv.startUtcOffset, fallbackOffsetSec);
        b = civil(iv.civilEndTime, iv.endTime, iv.endUtcOffset, fallbackOffsetSec);
        if (!a || !b) return;
        var st = (p.sleep.stages || []).map(function (s) {
          return { type: s.type, a: Date.parse(s.startTime), b: Date.parse(s.endTime) };
        }).filter(function (s) { return !isNaN(s.a) && !isNaN(s.b); }).sort(function (x, y) { return x.a - y.a; });
        var firstAsleep = -1, lastAsleep = -1;
        st.forEach(function (s, i) { if (s.type !== 'AWAKE') { if (firstAsleep < 0) firstAsleep = i; lastAsleep = i; } });
        var awakenings = 0, waso = 0, asleep = 0;
        st.forEach(function (s, i) {
          var dur = (s.b - s.a) / 60000;
          if (s.type === 'AWAKE') { if (i > firstAsleep && i < lastAsleep && firstAsleep >= 0) { awakenings++; waso += dur; } } else asleep += dur;
        });
        var sum = p.sleep.summary || {}, meta = p.sleep.metadata || {};
        var durMin = iv.startTime && iv.endTime ? (Date.parse(iv.endTime) - Date.parse(iv.startTime)) / 60000 : null;
        var rec = {
          startDate: a.date, startMin: Math.round(a.min), endMin: Math.round(b.min), durMin: WR.round(durMin, 0),
          asleepMin: sum.minutesAsleep != null ? +sum.minutesAsleep : (st.length ? WR.round(asleep, 0) : null),
          awakeMin: st.length ? WR.round(waso, 0) : (sum.minutesAwake != null ? +sum.minutesAwake : null),
          awakenings: st.length ? awakenings : null,
          main: meta.mainSleep === true, nap: meta.nap === true, startMs: Date.parse(iv.startTime) || null, endMs: Date.parse(iv.endTime) || null
        };
        d = day(acc, b.date);
        if (!d.sleep.some(function (s) { return s.startDate === rec.startDate && s.startMin === rec.startMin && s.endMin === rec.endMin; })) d.sleep.push(rec);
        n.sleep++;
      } else if (p.heartRate) {
        var stt = p.heartRate.sampleTime || {};
        a = civil(stt.civilTime, stt.physicalTime, stt.utcOffset, fallbackOffsetSec);
        v = +p.heartRate.beatsPerMinute;
        if (!a || !v) return;
        var h = acc.hr[a.date] || (acc.hr[a.date] = { sum: new Float32Array(1440), n: new Uint16Array(1440) });
        var mm = Math.floor(a.min); h.sum[mm] += v; h.n[mm]++;
        n.heartRate++;
      } else if (p.dailyRestingHeartRate) {
        d = dateObjToYmd(p.dailyRestingHeartRate.date); if (!d) return;
        day(acc, d).rhr = +p.dailyRestingHeartRate.beatsPerMinute || null; n.rhr++;
      } else if (p.dailyHeartRateVariability) {
        d = dateObjToYmd(p.dailyHeartRateVariability.date); if (!d) return;
        day(acc, d).hrv = WR.round(+p.dailyHeartRateVariability.averageHeartRateVariabilityMilliseconds, 1); n.hrv++;
      } else if (p.dailySleepTemperatureDerivations) {
        var t = p.dailySleepTemperatureDerivations; d = dateObjToYmd(t.date); if (!d) return;
        var dy = day(acc, d);
        dy.tempNight = t.nightlyTemperatureCelsius != null ? +t.nightlyTemperatureCelsius : null;
        dy.tempBase = t.baselineTemperatureCelsius != null ? +t.baselineTemperatureCelsius : null;
        dy.tempSd30 = t.relativeNightlyStddev30dCelsius != null ? +t.relativeNightlyStddev30dCelsius : null;
        n.temp++;
      } else if (p.sedentaryPeriod) {
        var si = p.sedentaryPeriod.interval || {};
        a = civil(si.civilStartTime, si.startTime, si.startUtcOffset, fallbackOffsetSec);
        if (!a || !si.startTime || !si.endTime) return;
        d = day(acc, a.date); d.sedentaryMin = (d.sedentaryMin || 0) + (Date.parse(si.endTime) - Date.parse(si.startTime)) / 60000; n.sedentary++;
      } else n.other++;
    });
    return n;
  };

  /* The main sleep episode that ends on a given date. OPERATIONAL: it must end between 03:00 and 14:00. */
  WR.mainSleep = function (dayRec, opts) {
    if (!dayRec || !dayRec.sleep || !dayRec.sleep.length) return null;
    var lo = (opts && opts.wakeFrom) != null ? opts.wakeFrom : 180, hi = (opts && opts.wakeTo) != null ? opts.wakeTo : 840;
    var c = dayRec.sleep.filter(function (s) { return !s.nap && s.endMin >= lo && s.endMin <= hi; });
    if (!c.length) return null;
    var m = c.filter(function (s) { return s.main; }); if (m.length) c = m;
    c.sort(function (x, y) { return (y.durMin || 0) - (x.durMin || 0); });
    return c[0];
  };

  /* Heart rate aggregates are worked out once, straight after a pull, and the raw samples are then dropped. */
  WR.finishHeartRate = function (acc) {
    Object.keys(acc.hr || {}).forEach(function (date) {
      var h = acc.hr[date], wear = 0; for (var i = 0; i < 1440; i++) if (h.n[i]) wear++;
      day(acc, date).wearMin = wear;
    });
    Object.keys(acc.days).forEach(function (date) {
      var s = WR.mainSleep(acc.days[date]); if (!s || !acc.hr) return;
      var sum = 0, n = 0, dd = s.startDate, m = s.startMin, guard = 0;
      while (!(dd === date && m >= s.endMin) && guard++ < 2000) {
        var h = acc.hr[dd]; if (h && h.n[m]) { sum += h.sum[m] / h.n[m]; n++; }
        m++; if (m >= 1440) { m = 0; dd = WR.addDays(dd, 1); }
      }
      if (n >= 30) acc.days[date].sleepHr = WR.round(sum / n, 1);
    });
    delete acc.hr;
  };

  /* Daily band read-outs for one date. `complete` = the calendar day is over. */
  WR.deriveDay = function (date, band, opts) {
    opts = opts || {};
    var thr = opts.wmtThreshold || 10;           /* OPERATIONAL: steps in one minute that count as movement */
    var horizon = opts.wmtHorizon || 180;        /* OPERATIONAL: search window after waking, minutes */
    var d = band && band.days && band.days[date];
    var o = { has_band: d ? 1 : 0, wake_time: '', sleep_start: '', tst_min: null, awakenings_n: null, waso_min: null, wmt_min: null, time_to_100_steps_min: null,
      first_hour_steps: null, day_steps: null, first_hour_share_pct: null, zero_step_min_awake: null, sedentary_min_device: null,
      rhr_bpm: null, sleep_hr_bpm: null, hrv_rmssd_ms: null, temp_night_c: null, temp_dev_device_c: null, wear_h: null, band_flag: '' };
    if (!d) return o;
    var steps = d.steps || {}, flags = [], total = 0, m;
    Object.keys(steps).forEach(function (k) { total += steps[k]; });
    var hasSteps = Object.keys(steps).length > 0;
    if (hasSteps) o.day_steps = Math.round(total);
    var s = WR.mainSleep(d, opts);
    if (s) {
      var w = s.endMin;
      o.wake_time = WR.hhmm(w); o.sleep_start = WR.hhmm(s.startMin);
      o.tst_min = s.asleepMin; o.awakenings_n = s.awakenings; o.waso_min = s.awakeMin;
      if (hasSteps) {
        var cum = 0, fh = 0;
        for (m = w; m < Math.min(1440, w + horizon); m++) {
          var c = steps[m] || 0;
          if (o.wmt_min == null && c >= thr) o.wmt_min = m - w;
          cum += c; if (o.time_to_100_steps_min == null && cum >= 100) o.time_to_100_steps_min = m - w + 1;
          if (m < w + 60) fh += c;
        }
        if (o.wmt_min == null) flags.push('no_movement_within_' + horizon + '_min');
        o.first_hour_steps = Math.round(fh);
        if (opts.complete && total > 0) o.first_hour_share_pct = WR.round(100 * fh / total, 1);
        if (opts.complete) {
          var z = 0, end = 1440;
          var next = band.days[WR.addDays(date, 1)], ns = next && WR.mainSleep(next, opts);
          if (ns && ns.startDate === date && ns.startMin > w) end = ns.startMin;
          for (m = w; m < end; m++) if (!steps[m]) z++;
          o.zero_step_min_awake = z;
        }
      } else flags.push('no_step_data');
    } else flags.push('no_main_sleep');
    if (d.sedentaryMin != null) o.sedentary_min_device = Math.round(d.sedentaryMin);
    o.rhr_bpm = d.rhr != null ? d.rhr : null; o.sleep_hr_bpm = d.sleepHr != null ? d.sleepHr : null; o.hrv_rmssd_ms = d.hrv != null ? d.hrv : null;
    o.temp_night_c = d.tempNight != null ? d.tempNight : null;
    if (d.tempNight != null && d.tempBase != null) o.temp_dev_device_c = WR.round(d.tempNight - d.tempBase, 2);
    if (d.wearMin != null) o.wear_h = WR.round(d.wearMin / 60, 1);
    o.band_flag = flags.join(';');
    return o;
  };

  /* Compact storage of minute steps: only minutes with steps are kept. */
  WR.packBand = function (acc) {
    var out = { days: {} };
    Object.keys(acc.days).forEach(function (date) {
      var d = acc.days[date], r = {}, k;
      for (k in d) if (k !== 'steps') r[k] = d[k];
      r.steps = {}; Object.keys(d.steps || {}).forEach(function (m) { var v = Math.round(d.steps[m] * 10) / 10; if (v > 0) r.steps[m] = v; });
      out.days[date] = r;
    });
    return out;
  };
  WR.mergeBand = function (old, add) {
    old = old || { days: {} }; old.days = old.days || {};
    Object.keys(add.days).forEach(function (date) {
      var a = add.days[date], o = old.days[date] || emptyDay(), k;
      for (k in a) {
        if (k === 'steps') { if (Object.keys(a.steps).length) o.steps = a.steps; }
        else if (k === 'sleep') { if (a.sleep.length) o.sleep = a.sleep; }
        else if (a[k] != null) o[k] = a[k];
      }
      old.days[date] = o;
    });
    return old;
  };

  /* ---------------------------------------------------------------- analysis tables */
  /* One row per patient-day: band read-outs, phone task read-outs and the day's stiffness report. */
  WR.TASK_KEYS = ['tap_n_correct', 'tap_iti_mean_ms', 'tap_iti_sd_ms', 'tap_dist_mean_mm', 'drag_time_mean_ms', 'drag_dev_mean_mm', 'drag_lifts', 'type_time_s', 'type_iki_mean_ms', 'type_wrong', 'type_corrections'];
  WR.DIFF_KEYS = ['tap_n_correct', 'tap_iti_mean_ms', 'drag_time_mean_ms', 'type_time_s'];
  WR.dailyRows = function (state, today) {
    var p = state.profile || {}, start = p.enrolDate, rows = [];
    if (!start) return rows;
    var last = today, opts = state.settings || {};
    var temps = [], date;
    for (date = start; date <= last; date = WR.addDays(date, 1)) { var bd = state.band && state.band.days && state.band.days[date]; if (bd && bd.tempNight != null) temps.push(bd.tempNight); }
    var ownBase = temps.length >= 5 ? WR.median(temps) : null;
    var hist = {}; WR.DIFF_KEYS.forEach(function (k) { hist[k] = []; });
    for (date = start; date <= last; date = WR.addDays(date, 1)) {
      var r = { study_id: p.studyId || '', date: date, study_day: WR.daysBetween(start, date) + 1, weekday: WR.WEEKDAYS[WR.weekday(date)],
        weekly_off: (p.offDays || []).indexOf(WR.weekday(date)) >= 0 ? 1 : 0, holiday: WR.isHoliday(date, opts.holidays) ? 1 : 0 };
      var b = WR.deriveDay(date, state.band, { wmtThreshold: opts.wmtThreshold, complete: date < today }), k;
      for (k in b) r[k] = b[k];
      r.temp_dev_own_c = (ownBase != null && b.temp_night_c != null) ? WR.round(b.temp_night_c - ownBase, 2) : null;
      var ses = (state.sessions || []).filter(function (s) { return s.date === date && s.valid !== false; });
      ['am', 'pm'].forEach(function (slot) {
        var s = ses.filter(function (x) { return x.slot === slot; }).pop();
        r['task_' + slot + '_time'] = s ? s.clock : '';
        WR.TASK_KEYS.forEach(function (key) { r[key + '_' + slot] = s && s.m[key] != null ? s.m[key] : null; });
      });
      WR.DIFF_KEYS.forEach(function (key) {
        var a = r[key + '_am'], c = r[key + '_pm'], diff = (a != null && c != null) ? WR.round(a - c, 2) : null;
        r[key + '_am_minus_pm'] = diff;
        var h = hist[key].slice(-14);
        r[key + '_diff_vs_base14'] = (diff != null && h.length >= 5) ? WR.round(diff - WR.median(h), 2) : null;
        if (diff != null) hist[key].push(diff);
      });
      var dl = (state.daily || {})[date] || {};
      r.ems_code = dl.ems != null ? dl.ems : null;
      r.ems_label = dl.ems != null ? WR.EMS[dl.ems].label : '';
      r.ems_minutes_mid = dl.ems != null ? WR.EMS[dl.ems].mid : null;
      r.self_wake_time = dl.wake || '';
      rows.push(r);
    }
    return rows;
  };
  WR.weeklyRows = function (state) {
    var p = state.profile || {};
    return (state.weekly || []).map(function (w) {
      return { study_id: p.studyId || '', date: w.date, study_day: p.enrolDate ? WR.daysBetween(p.enrolDate, w.date) + 1 : null,
        flare_now: w.flare, flare_since: w.flareSince || '', flare_severity: w.flareSev != null ? w.flareSev : null,
        pain_0_10: w.pain, stiffness_0_10: w.stiff, fatigue_0_10: w.fatigue, function_0_10: w.func, participation_0_10: w.part,
        sum_0_50: [w.pain, w.stiff, w.fatigue, w.func, w.part].every(function (v) { return v != null; }) ? w.pain + w.stiff + w.fatigue + w.func + w.part : null,
        self_tender_n: (w.tender || []).length, self_swollen_n: (w.swollen || []).length, self_tender_joints: (w.tender || []).join(' '), self_swollen_joints: (w.swollen || []).join(' '),
        worst_days: w.noWorstDay ? 'none' : (w.worstDays || []).join(' '), worst_day_pain: w.worstPain != null ? w.worstPain : null, worst_time_of_day: w.worstWhen || '',
        mtx: w.mtx || '', mtx_skip_reason: w.mtxReason || '', folic_acid: w.folic || '', steroid_mg_day: w.steroid != null ? w.steroid : null, steroid_self_increase: w.steroidUp ? 1 : 0,
        painkiller_days: w.nsaidDays != null ? w.nsaidDays : null, hand_photo_right: (w.photoR || w.photoId) ? 1 : 0, hand_photo_left: (w.photoL || w.photoId) ? 1 : 0 };
    });
  };
  WR.visitRows = function (state, today) {
    var p = state.profile || {}, vs = (state.visits || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var daily = WR.dailyRows(state, today), base = vs.length ? vs[0].das : null;
    return vs.map(function (v, i) {
      var win = daily.filter(function (r) { return r.date <= v.date && r.date > WR.addDays(v.date, -7); });
      function m7(key) { var a = win.map(function (r) { return r[key]; }).filter(function (x) { return x != null; }); return a.length ? WR.round(WR.mean(a), 2) : null; }
      var flareDas = i > 0 ? WR.dasFlare(base, v.das) : null, clin = v.rx && v.rx !== 'none';
      return { study_id: p.studyId || '', visit_no: i + 1, date: v.date, study_day: p.enrolDate ? WR.daysBetween(p.enrolDate, v.date) + 1 : null,
        tjc28: v.tjc, sjc28: v.sjc, crp_mg_l: v.crp, patient_global_0_100: v.gh, das28_crp: WR.round(v.das, 2), das28_category: WR.dasCategory(v.das),
        das28_change_from_baseline: i > 0 && v.das != null && base != null ? WR.round(v.das - base, 2) : null,
        flare_das28: flareDas == null ? null : (flareDas ? 1 : 0), treatment_change: v.rx || 'none', flare_clinician: i > 0 ? (clin ? 1 : 0) : null,
        flare_confirmed: i > 0 ? ((flareDas || clin) ? 1 : 0) : null,
        ems_minutes_history: v.ems != null ? v.ems : null, wrist_synovitis: (v.swollen || []).some(function (j) { return /wrist/.test(j); }) ? 1 : 0,
        tender_joints: (v.tender || []).join(' '), swollen_joints: (v.swollen || []).join(' '), esr_mm_h: v.esr != null ? v.esr : null,
        wmt_min_mean7: m7('wmt_min'), first_hour_share_pct_mean7: m7('first_hour_share_pct'), temp_dev_own_c_mean7: m7('temp_dev_own_c'), temp_dev_device_c_mean7: m7('temp_dev_device_c'),
        awakenings_n_mean7: m7('awakenings_n'), rhr_bpm_mean7: m7('rhr_bpm'), day_steps_mean7: m7('day_steps'),
        tap_n_correct_am_minus_pm_mean7: m7('tap_n_correct_am_minus_pm'), type_time_s_am_minus_pm_mean7: m7('type_time_s_am_minus_pm'), ems_code_mean7: m7('ems_code'), band_days_in_window: win.filter(function (r) { return r.has_band; }).length };
    });
  };
  /* Phase 1 correlations. `sets` = [{daily, visits}] for one or more patients. */
  WR.PAIRS_DAILY = [
    ['wmt_min', 'ems_code', 'Wake-to-movement time vs reported stiffness duration'],
    ['first_hour_share_pct', 'ems_code', 'First-hour activity share vs reported stiffness duration'],
    ['time_to_100_steps_min', 'ems_code', 'Time to first 100 steps vs reported stiffness duration'],
    ['tap_n_correct_am_minus_pm', 'ems_code', 'Tap count, morning minus afternoon, vs reported stiffness duration'],
    ['type_time_s_am_minus_pm', 'ems_code', 'Typing time, morning minus afternoon, vs reported stiffness duration'],
    ['drag_time_mean_ms_am_minus_pm', 'ems_code', 'Drag time, morning minus afternoon, vs reported stiffness duration']
  ];
  WR.PAIRS_VISIT = [
    ['wmt_min_mean7', 'das28_crp', 'Wake-to-movement time (7-day mean) vs DAS28-CRP'],
    ['first_hour_share_pct_mean7', 'das28_crp', 'First-hour activity share (7-day mean) vs DAS28-CRP'],
    ['ems_code_mean7', 'das28_crp', 'Reported stiffness duration (7-day mean) vs DAS28-CRP'],
    ['temp_dev_own_c_mean7', 'crp_mg_l', 'Wrist temperature deviation (7-day mean) vs CRP'],
    ['temp_dev_own_c_mean7', 'sjc28', 'Wrist temperature deviation (7-day mean) vs swollen joint count'],
    ['wmt_min_mean7', 'ems_minutes_history', 'Wake-to-movement time (7-day mean) vs stiffness by history (minutes)']
  ];
  WR.phase1 = function (sets) {
    var out = { daily: [], visit: [], patients: sets.length };
    function col(rows, key) { return rows.map(function (r) { return r[key]; }); }
    var allD = [], allV = [];
    sets.forEach(function (s) { allD = allD.concat(s.daily); allV = allV.concat(s.visits); });
    WR.PAIRS_DAILY.forEach(function (pr) {
      var rm = WR.rmcorr(col(allD, 'study_id'), col(allD, pr[0]), col(allD, pr[1]));
      var sp = sets.length === 1 ? WR.spearman(col(allD, pr[0]), col(allD, pr[1])) : null;
      out.daily.push({ x: pr[0], y: pr[1], label: pr[2], rm: rm, spearman: sp });
    });
    WR.PAIRS_VISIT.forEach(function (pr) {
      /* across patients: one value per patient (mean over that patient's visits) */
      var bx = [], by = [];
      sets.forEach(function (s) {
        var px = col(s.visits, pr[0]).filter(function (v) { return v != null; }), py = col(s.visits, pr[1]).filter(function (v) { return v != null; });
        if (px.length && py.length) { bx.push(WR.mean(px)); by.push(WR.mean(py)); }
      });
      out.visit.push({ x: pr[0], y: pr[1], label: pr[2], spearman: WR.spearman(bx, by), rm: WR.rmcorr(col(allV, 'study_id'), col(allV, pr[0]), col(allV, pr[1])) });
    });
    return out;
  };

  /* ---------------------------------------------------------------- files: zip, xlsx, ics */
  var CRC_T = null;
  function crc32(u8) {
    if (!CRC_T) { CRC_T = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
    var crc = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    return Uint8Array.from(Buffer.from(s, 'utf8'));
  }
  WR.utf8 = utf8;
  /* Zip archive without compression. files = [{name, data: Uint8Array | string}] */
  WR.zipStore = function (files) {
    var parts = [], central = [], offset = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var data = typeof f.data === 'string' ? utf8(f.data) : f.data, name = utf8(f.name), crc = crc32(data);
      var head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, data);
      central.push({ name: name, crc: crc, size: data.length, offset: offset });
      offset += head.length + name.length + data.length;
    });
    var cstart = offset;
    central.forEach(function (c) {
      var h = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(c.crc), u32(c.size), u32(c.size), u16(c.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset));
      parts.push(new Uint8Array(h), c.name); offset += h.length + c.name.length;
    });
    parts.push(new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(offset - cstart), u32(cstart), u16(0))));
    var total = 0; parts.forEach(function (p) { total += p.length; });
    var out = new Uint8Array(total), pos = 0; parts.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  };
  function xmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }
  function colName(i) { var s = ''; i++; while (i > 0) { var r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  /* Excel workbook. sheets = [{name, rows: [[cell, ...], ...], widths?: [n, ...]}]; the first row of each sheet is the header. */
  WR.buildXlsx = function (sheets) {
    var files = [];
    files.push({ name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>' });
    files.push({ name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' });
    files.push({ name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map(function (s, i) { return '<sheet name="' + xmlEsc(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>' });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' });
    files.push({ name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/></cellXfs></styleSheet>' });
    sheets.forEach(function (s, i) {
      var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
      var ncol = 0; s.rows.forEach(function (r) { if (r.length > ncol) ncol = r.length; });
      if (ncol) { x += '<cols>'; for (var c = 0; c < ncol; c++) { var w = (s.widths && s.widths[c]) || Math.min(60, Math.max(10, String(s.rows[0][c] == null ? '' : s.rows[0][c]).length + 3)); x += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + w + '" customWidth="1"/>'; } x += '</cols>'; }
      x += '<sheetData>';
      s.rows.forEach(function (r, ri) {
        x += '<row r="' + (ri + 1) + '">';
        r.forEach(function (v, ci) {
          if (v == null || v === '') { if (ri === 0) x += '<c r="' + colName(ci) + (ri + 1) + '" s="1"/>'; else x += '<c r="' + colName(ci) + (ri + 1) + '" s="2"/>'; return; }
          var ref = colName(ci) + (ri + 1), st = ri === 0 ? 1 : 2;
          if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '" s="' + st + '"><v>' + v + '</v></c>';
          else x += '<c r="' + ref + '" s="' + st + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(v) + '</t></is></c>';
        });
        x += '</row>';
      });
      x += '</sheetData></worksheet>';
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: x });
    });
    return WR.zipStore(files);
  };
  WR.rowsToSheet = function (name, rows, keys) {
    keys = keys || (rows.length ? Object.keys(rows[0]) : []);
    return { name: name, rows: [keys].concat(rows.map(function (r) { return keys.map(function (k) { return r[k]; }); })) };
  };
  /* Calendar file with the patient's reminders. ev = [{title, hour, minute, byday? ('MO'), startYmd, note}] */
  WR.buildIcs = function (ev) {
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WATCH-RA//Reminders 1.0//EN', 'CALSCALE:GREGORIAN'];
    ev.forEach(function (e, i) {
      var d = e.startYmd.replace(/-/g, '');
      L.push('BEGIN:VEVENT', 'UID:watchra-' + i + '-' + d + '@watch-ra', 'DTSTAMP:' + d + 'T000000Z',
        'DTSTART:' + d + 'T' + pad2(e.hour) + pad2(e.minute) + '00', 'DURATION:PT10M',
        'RRULE:FREQ=' + (e.byday ? 'WEEKLY;BYDAY=' + e.byday : 'DAILY') + (e.count ? ';COUNT=' + e.count : ''),
        'SUMMARY:' + e.title, 'DESCRIPTION:' + (e.note || ''), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e.title, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  };

  /* ---------------------------------------------------------------- data dictionary (first sheet of the workbook) */
  WR.DICTIONARY = [
    ['Sheet', 'Variable', 'Meaning', 'Unit or coding'],
    ['Daily', 'study_day', 'Day of the study; the enrolment date is day 1', 'number'],
    ['Daily', 'weekly_off / holiday', 'Patient\'s weekly off day; national or listed holiday', '1 = yes, 0 = no'],
    ['Daily', 'wake_time', 'End of the main sleep episode in the band sleep record', 'HH:MM, local time'],
    ['Daily', 'wmt_min', 'Wake-to-movement time: minutes from wake_time to the first minute with 10 or more steps (threshold set in Settings)', 'minutes; blank if none within 180 minutes'],
    ['Daily', 'time_to_100_steps_min', 'Minutes from wake_time until 100 steps have been taken in total (exploratory)', 'minutes'],
    ['Daily', 'first_hour_steps', 'Steps in the 60 minutes after wake_time', 'steps'],
    ['Daily', 'first_hour_share_pct', 'first_hour_steps as a percentage of day_steps; completed days only', 'per cent'],
    ['Daily', 'tst_min / awakenings_n / waso_min', 'Total sleep time; number of awakenings; minutes awake after sleep onset', 'minutes; count'],
    ['Daily', 'zero_step_min_awake', 'Minutes without steps between waking and the next sleep onset', 'minutes'],
    ['Daily', 'sedentary_min_device', 'Sedentary time as classified by the band', 'minutes'],
    ['Daily', 'rhr_bpm / sleep_hr_bpm / hrv_rmssd_ms', 'Resting heart rate; mean heart rate during the main sleep; heart rate variability during sleep', 'beats per minute; ms'],
    ['Daily', 'temp_dev_device_c', 'Night wrist skin temperature minus the band\'s own baseline', 'degrees Celsius'],
    ['Daily', 'temp_dev_own_c', 'Night wrist skin temperature minus this patient\'s median over the study (needs 5 nights)', 'degrees Celsius'],
    ['Daily', 'wear_h', 'Hours of the day with a heart rate signal', 'hours'],
    ['Daily', '..._am / ..._pm', 'Phone task read-out in the morning and in the afternoon session', 'see Task_sessions'],
    ['Daily', '..._am_minus_pm', 'Morning value minus afternoon value of the same day', 'same unit'],
    ['Daily', '..._diff_vs_base14', 'am_minus_pm value minus the median of the patient\'s previous 14 values (needs 5)', 'same unit'],
    ['Daily', 'ems_code', 'Reported duration of morning stiffness', '0 none, 1 <15 min, 2 15-30 min, 3 30-60 min, 4 1-2 h, 5 >2 h, 6 still stiff in the afternoon'],
    ['Task_sessions', 'tap_n_correct', 'Correct alternate taps in 8 seconds', 'count'],
    ['Task_sessions', 'tap_iti_mean_ms / tap_iti_sd_ms', 'Mean and standard deviation of the interval between correct taps', 'ms'],
    ['Task_sessions', 'tap_dist_mean_mm', 'Mean distance of correct taps from the circle centre', 'mm'],
    ['Task_sessions', 'drag_time_mean_ms', 'Mean time for one 60 mm drag stroke', 'ms'],
    ['Task_sessions', 'drag_dev_mean_mm / drag_dev_max_mm', 'Mean and greatest sideways deviation from the straight line', 'mm'],
    ['Task_sessions', 'drag_lifts', 'Number of times the finger left the disc before the ring was reached', 'count'],
    ['Task_sessions', 'type_time_s', 'Time from the first key to the last correct digit of a 10-digit number', 'seconds'],
    ['Task_sessions', 'type_iki_mean_ms', 'Mean interval between key presses', 'ms'],
    ['Task_sessions', 'type_wrong / type_corrections', 'Wrong keys; backspaces', 'count'],
    ['Weekly', 'flare_now', 'Patient-reported flare at the time of the weekly report', '1 = yes, 0 = no'],
    ['Weekly', 'pain / stiffness / fatigue / function / participation', 'Past-week ratings in the investigators\' own wording', '0 to 10; higher is worse'],
    ['Weekly', 'self_tender_n / self_swollen_n', 'Joints marked by the patient on the 28-joint map', 'count'],
    ['Weekly', 'worst_days', 'Day or days of worst pain in the past 7 days', 'dates, or none'],
    ['Weekly', 'mtx', 'Methotrexate this week', 'on_time, late, skipped, not_due'],
    ['Weekly', 'hand_photo_right / hand_photo_left', 'Photograph of that hand taken with the weekly report; each hand is photographed separately', '1 = yes, 0 = no'],
    ['Visits', 'das28_crp', '0.56*sqrt(TJC28) + 0.28*sqrt(SJC28) + 0.36*ln(CRP+1) + 0.014*GH + 0.96', 'score'],
    ['Visits', 'flare_das28', 'Rise in DAS28-CRP from the first visit of more than 1.2, or more than 0.6 with DAS28-CRP of 3.2 or above', '1 = yes, 0 = no'],
    ['Visits', 'flare_clinician', 'Glucocorticoid rescue or DMARD change directed by the clinician', '1 = yes, 0 = no'],
    ['Visits', '..._mean7', 'Mean of the daily variable over the 7 days ending on the visit date', 'same unit']
  ];

  /* ---------------------------------------------------------------- study server: how one participant's data are split into documents
     Each document has one kind of writer, so that the server rules stay simple:
       participants/{uid}                 written by admins:      study ID, kind, profile, study settings
       participants/{uid}/own/state       written by participant: stars, screen scale, app version
       participants/{uid}/days/{date}     written by participant: task sessions, stiffness report, medicine log of that day
       participants/{uid}/weekly/{id}     written by participant: weekly report
       participants/{uid}/photos/{id}     written by participant: one hand photograph (sent by sync.js)
       participants/{uid}/visits/{date}   written by admins:      clinic visit
       participants/{uid}/band/{date}     written by admins:      band data of that day
     The email ID is kept only in users/{uid}, never in these documents. */
  WR.ADMIN_SETTINGS = ['wmtThreshold', 'amFrom', 'amTo', 'pmFrom', 'pmTo', 'askStiffness', 'askWake', 'anyTime', 'holidays'];
  function clean(o) { return JSON.parse(JSON.stringify(o)); } /* drops undefined, which the server refuses */
  WR.hash = function (o) { var s = JSON.stringify(o), h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; };
  WR.cloudDocs = function (S) {
    var out = { root: null, own: null, days: {}, weekly: {}, visits: {}, band: {} }, st = S.settings || {}, adm = {};
    WR.ADMIN_SETTINGS.forEach(function (k) { if (st[k] !== undefined) adm[k] = st[k]; });
    out.root = clean({ studyId: (S.profile || {}).studyId || '', kind: (S.cloud || {}).kind || 'volunteer', profile: S.profile || null, settings: adm });
    out.own = clean({ stars: S.stars || 0, pxPerMm: st.pxPerMm || null, appVersion: WR.VERSION });
    function day(d) { return out.days[d] || (out.days[d] = { sessions: [], daily: null, medlog: null }); }
    (S.sessions || []).forEach(function (s) {
      var c = clean(s); if (c.raw) { c.rawJson = JSON.stringify(c.raw); delete c.raw; } /* the server does not store lists inside lists */
      day(s.date).sessions.push(c);
    });
    Object.keys(S.daily || {}).forEach(function (d) { day(d).daily = clean(S.daily[d]); });
    Object.keys(S.medlog || {}).forEach(function (d) { day(d).medlog = clean(S.medlog[d]); });
    var seen = {};
    (S.weekly || []).forEach(function (w) { seen[w.date] = (seen[w.date] || 0) + 1; out.weekly[w.date + (seen[w.date] > 1 ? '_' + seen[w.date] : '')] = clean(w); });
    (S.visits || []).forEach(function (v) { out.visits[v.date] = clean(v); });
    Object.keys((S.band || {}).days || {}).forEach(function (d) { out.band[d] = clean(S.band.days[d]); });
    return out;
  };
  /* The reverse: documents read from the server become one state. `blank` is an empty state from the app. */
  WR.stateFromDocs = function (d, blank) {
    var S = blank, root = d.root || {}, own = d.own || {}, k;
    S.profile = root.profile || null;
    for (k in (root.settings || {})) S.settings[k] = root.settings[k];
    if (own.pxPerMm) S.settings.pxPerMm = own.pxPerMm;
    S.stars = own.stars || 0;
    Object.keys(d.days || {}).sort().forEach(function (date) {
      var x = d.days[date];
      (x.sessions || []).forEach(function (s) { var c = clean(s); if (c.rawJson) { try { c.raw = JSON.parse(c.rawJson); } catch (e) { /* kept as text */ } delete c.rawJson; } S.sessions.push(c); });
      if (x.daily) S.daily[date] = x.daily;
      if (x.medlog) S.medlog[date] = x.medlog;
    });
    Object.keys(d.weekly || {}).sort().forEach(function (id) { S.weekly.push(d.weekly[id]); });
    Object.keys(d.visits || {}).sort().forEach(function (id) { S.visits.push(d.visits[id]); });
    S.band = { days: {} };
    Object.keys(d.band || {}).forEach(function (date) { var b = d.band[date]; if (!b.steps) b.steps = {}; if (!b.sleep) b.sleep = []; S.band.days[date] = b; });
    return S;
  };

  /* ---------------------------------------------------------------- demonstration data (never patient data) */
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  WR.makeDemo = function (today) {
    var rnd = mulberry32(20261229), days = 21, start = WR.addDays(today, -(days - 1));
    function g() { return (rnd() + rnd() + rnd() + rnd() - 2) / 0.58; } /* about standard normal */
    var st = { v: 1, demo: true,
      settings: { wmtThreshold: 10, askStiffness: true, pxPerMm: null, holidays: [] },
      profile: { studyId: 'DEMO-01', enrolDate: start, age: 46, sex: 'Female', hand: 'Right', raYears: 6, sero: 'Positive', mtxDose: 15, mtxDay: 0, folicDays: [2, 4], hcq: true, ssz: false, lef: false, pred: 5,
        enrich: 'Flare needing treatment change in the past 12 months', occupation: 'Group 3: wrists and hands, forceful or kneading (homemaker, cook, potter)', demand: 'Moderate', workHours: 8, offDays: [0],
        handConditions: [], sharedPhone: 'No', usualWake: '06:00', weeklyDay: 0, consentDate: start, bandIssued: start },
      sessions: [], daily: {}, weekly: [], visits: [], band: { days: {} }, stars: 0 };
    var acc = { days: {} };
    for (var i = 0; i < days; i++) {
      var date = WR.addDays(start, i);
      var act = i >= 12 && i <= 17 ? 1 - Math.abs(i - 14.5) / 3.5 : 0; /* a spell of higher disease activity in week 3 */
      act = Math.max(0, act);
      var wake = Math.round(360 + g() * 12 + act * 15), bed = Math.round(1380 + g() * 15), d = { steps: {}, sleep: [] };
      var wmt = Math.max(0, Math.round(3 + act * 16 + g() * 2.5));
      var m, level;
      for (m = wake + wmt; m < 1320; m++) {
        var since = m - wake; level = since < 60 ? (0.3 - act * 0.18) : 0.2;
        if (rnd() < level) d.steps[m] = Math.round(12 + rnd() * (since < 60 ? 26 - act * 12 : 36));
      }
      for (m = wake; m < wake + wmt; m++) if (rnd() < 0.25) d.steps[m] = Math.round(1 + rnd() * 5);
      var nAw = Math.max(0, Math.round(1.2 + act * 2.5 + g() * 0.8)), waso = Math.round(nAw * (6 + rnd() * 6));
      d.sleep.push({ startDate: WR.addDays(date, -1), startMin: bed, endMin: wake, durMin: 1440 - bed + wake, asleepMin: 1440 - bed + wake - waso, awakeMin: waso, awakenings: nAw, main: true, nap: false });
      d.rhr = Math.round(68 + act * 6 + g() * 1.5); d.hrv = WR.round(34 - act * 8 + g() * 2.5, 1); d.sleepHr = WR.round(62 + act * 5 + g(), 1);
      d.tempNight = WR.round(33.9 + act * 0.6 + g() * 0.12, 2); d.tempBase = 33.92; d.wearMin = Math.round(1290 + g() * 40);
      acc.days[date] = d;
      var ems = Math.max(0, Math.min(5, Math.round(1 + act * 3.2 + g() * 0.5)));
      st.daily[date] = { ems: ems };
      ['am', 'pm'].forEach(function (slot) {
        if (rnd() < 0.08) return; /* a missed session now and then */
        var stiff = slot === 'am' ? 1 + act * 0.9 : 1;
        var tapN = Math.round((slot === 'am' ? 36 : 41) / stiff + g() * 1.5);
        var mm = { tap_n_correct: tapN, tap_n_error: Math.max(0, Math.round(1 + g())), tap_iti_mean_ms: WR.round(8000 / tapN, 1), tap_iti_sd_ms: WR.round(28 * stiff + rnd() * 10, 1), tap_dist_mean_mm: WR.round(2.1 * stiff + g() * 0.2, 2),
          drag_n: 3, drag_time_mean_ms: Math.round((slot === 'am' ? 760 : 690) * stiff + g() * 40), drag_dev_mean_mm: WR.round(1.6 * stiff + g() * 0.2, 2), drag_dev_max_mm: WR.round(2.6 * stiff + g() * 0.3, 2), drag_lifts: act > 0.6 && slot === 'am' ? 1 : 0,
          type_complete: 1, type_time_s: WR.round((slot === 'am' ? 6.4 : 5.8) * stiff + g() * 0.3, 2), type_iki_mean_ms: WR.round((slot === 'am' ? 640 : 580) * stiff + g() * 25, 1), type_wrong: rnd() < 0.2 ? 1 : 0, type_corrections: 0 };
        mm.type_corrections = mm.type_wrong;
        st.sessions.push({ id: date + slot, date: date, slot: slot, clock: slot === 'am' ? WR.hhmm(wake + 25 + Math.round(rnd() * 20)) : WR.hhmm(810 + Math.round(rnd() * 80)), valid: true, m: mm });
        st.stars++;
      });
      if (i % 7 === 6) {
        var bad = act > 0.3;
        st.weekly.push({ date: date, flare: bad ? 1 : 0, flareSince: bad ? WR.addDays(date, -2) : '', flareSev: bad ? 6 : null, pain: bad ? 6 : 2, stiff: bad ? 7 : 2, fatigue: bad ? 5 : 3, func: bad ? 5 : 1, part: bad ? 4 : 1,
          tender: bad ? ['R_wrist', 'R_MCP2', 'R_MCP3', 'L_wrist', 'L_MCP2'] : ['R_MCP2'], swollen: bad ? ['R_wrist', 'R_MCP2'] : [], worstDays: bad ? [WR.addDays(date, -3)] : [], noWorstDay: !bad, worstPain: bad ? 7 : null, worstWhen: bad ? 'Morning' : '',
          mtx: 'on_time', folic: 'yes', steroid: 5, steroidUp: false, nsaidDays: bad ? 3 : 0 });
        st.stars += 2;
      }
    }
    function visit(date, tender, swollen, crp, gh, ems, rx) {
      return { date: date, tender: tender, swollen: swollen, tjc: tender.length, sjc: swollen.length, crp: crp, gh: gh, das: WR.das28crp(tender.length, swollen.length, crp, gh), ems: ems, rx: rx };
    }
    st.visits.push(visit(WR.addDays(start, 6), ['R_MCP2'], [], 3.2, 20, 10, 'none'));
    st.visits.push(visit(WR.addDays(start, 15), ['R_wrist', 'R_MCP2', 'R_MCP3', 'L_wrist', 'L_MCP2', 'L_MCP3'], ['R_wrist', 'R_MCP2', 'L_wrist'], 14.5, 55, 75, 'steroid'));
    st.visits.push(visit(WR.addDays(start, 20), ['R_MCP2', 'L_wrist'], ['R_wrist'], 5.1, 30, 20, 'none'));
    st.band = WR.packBand(acc);
    st.band.source = 'demo';
    return st;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = WR; else root.WR = WR;
})(typeof self !== 'undefined' ? self : this);
