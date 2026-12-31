/* WATCH-RA app, patient side: storage, home screen, the timed phone task, the weekly report.
   Investigator screens are in inv.js. Calculations are in core.js. */
(function () {
  'use strict';
  var KEY = 'watchra.v1';
  var APP = window.APP = { S: null, view: 'welcome', arg: null };
  var mem = { store: {}, photos: {}, noStore: false };

  /* ------------------------------------------------------------ small helpers */
  function add(e, c) { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(function (x) { add(e, x); }); else e.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); }
  function make(ns, tag, attrs, kids) {
    var e = ns ? document.createElementNS(ns, tag) : document.createElement(tag), k;
    if (attrs) for (k in attrs) {
      var v = attrs[k]; if (v == null || v === false) continue;
      if (k === 'text') e.textContent = v; else if (k === 'class') e.setAttribute('class', v);
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 0; i < kids.length; i++) add(e, kids[i]);
    return e;
  }
  function el(tag, attrs) { return make(null, tag, attrs, [].slice.call(arguments, 2)); }
  function svg(tag, attrs) { return make('http://www.w3.org/2000/svg', tag, attrs, [].slice.call(arguments, 2)); }
  function today() { return WR.ymd(new Date()); }
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function clock() { return WR.hhmm(nowMin()); }
  function fmtDate(s) { var d = WR.parseYmd(s); return WR.WEEKDAYS[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]; }
  function toast(msg) {
    var t = document.getElementById('toast'); if (t) t.remove();
    t = el('div', { id: 'toast', role: 'status', text: msg }); document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, 3200);
  }
  /* A dialog built into the page. buttons = [[label, value, cssClass]] */
  function ask(title, body, buttons) {
    return new Promise(function (res) {
      var m = el('div', { id: 'modal', role: 'dialog', 'aria-modal': 'true' });
      var box = el('div', { class: 'box' }, el('h2', { text: title }), typeof body === 'string' ? el('p', { text: body }) : body,
        el('div', { class: 'stack' }, (buttons || [['OK', true]]).map(function (b) {
          return el('button', { class: 'btn ' + (b[2] || ''), type: 'button', onclick: function () { m.remove(); res(b[1]); } }, b[0]);
        })));
      m.appendChild(box); document.body.appendChild(m);
    });
  }
  function fnv(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return 'f' + (h >>> 0).toString(16); }
  function hashPin(pin) {
    var salt = 'watch-ra:' + pin;
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt)).then(function (b) {
        return 's' + [].map.call(new Uint8Array(b), function (x) { return WR.pad2(x.toString(16)).slice(-2); }).join('');
      }).catch(function () { return fnv(salt); });
    }
    return Promise.resolve(fnv(salt));
  }
  /* On-screen number pad for the investigator PIN (4 digits). Resolves with the digits, or null if cancelled. */
  function pinPad(title) {
    return new Promise(function (res) {
      var val = '', dots = el('div', { class: 'pindots', 'aria-live': 'polite' });
      function draw() { dots.textContent = '\u25CF'.repeat(val.length) + '\u25CB'.repeat(4 - val.length); }
      function press(k) { if (k === 'x') { m.remove(); res(null); return; } if (k === 'b') val = val.slice(0, -1); else if (val.length < 4) val += k; draw(); if (val.length === 4) setTimeout(function () { m.remove(); res(val); }, 120); }
      var pad = el('div', { class: 'pinpad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'x', '0', 'b'].map(function (k) {
        return el('button', { class: 'opt', type: 'button', 'data-k': k, onclick: function () { press(k); } }, k === 'x' ? 'Cancel' : k === 'b' ? '\u232B' : k);
      }));
      var m = el('div', { id: 'modal', role: 'dialog', 'aria-modal': 'true' }, el('div', { class: 'box' }, el('h2', { text: title }), dots, pad));
      draw(); document.body.appendChild(m);
    });
  }

  /* ------------------------------------------------------------ storage (stays on this phone) */
  function load() { try { var t = localStorage.getItem(KEY); return t ? JSON.parse(t) : null; } catch (e) { mem.noStore = true; return null; } }
  function save() {
    if (APP.remote) { if (APP.onSave) APP.onSave(); return; }   /* a server copy opened by the study team is never written to this device */
    try { localStorage.setItem(KEY, JSON.stringify(APP.S)); mem.noStore = false; } catch (e) { mem.noStore = true; }
    if (APP.onSave) APP.onSave();
    try { if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(function () { return { S: APP.S }; }); } catch (e2) { /* preview only */ }
  }
  function blank() {
    return { v: 1, demo: false, settings: { wmtThreshold: 10, askStiffness: true, askWake: true, anyTime: false, pxPerMm: null, holidays: [], clientId: '', amFrom: 240, amTo: 720, pmFrom: 780, pmTo: 900 },
      profile: null, sessions: [], daily: {}, weekly: [], medlog: {}, visits: [], band: { days: {} }, stars: 0 };
  }
  var idb = null;
  function openDb() {
    return new Promise(function (res) {
      try {
        var rq = indexedDB.open('watchra', 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore('photos'); };
        rq.onsuccess = function () { idb = rq.result; res(); }; rq.onerror = function () { res(); };
      } catch (e) { res(); }
    });
  }
  function photoPut(id, dataUrl) {
    mem.photos[id] = dataUrl;
    return new Promise(function (res) { if (!idb) return res(); try { var tx = idb.transaction('photos', 'readwrite'); tx.objectStore('photos').put(dataUrl, id); tx.oncomplete = res; tx.onerror = res; } catch (e) { res(); } });
  }
  function photoAll() {
    return new Promise(function (res) {
      if (APP.remote) return res(APP.remotePhotos());   /* a participant opened by the study team: the photographs come from the server */
      var out = {}, k; for (k in mem.photos) out[k] = mem.photos[k];
      if (!idb) return res(out);
      try {
        var rq = idb.transaction('photos').objectStore('photos').openCursor();
        rq.onsuccess = function () { var c = rq.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); }; rq.onerror = function () { res(out); };
      } catch (e) { res(out); }
    });
  }
  function photoClear() { mem.photos = {}; return new Promise(function (res) { if (!idb) return res(); try { var tx = idb.transaction('photos', 'readwrite'); tx.objectStore('photos').clear(); tx.oncomplete = res; tx.onerror = res; } catch (e) { res(); } }); }

  /* Hand a generated file to the user. Inside a Claude preview the page may not start downloads itself. */
  function saveFile(name, data, mime) {
    var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
    function direct() {
      var a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 5000); toast('Saved ' + name);
    }
    if (window.claude && typeof window.claude.use === 'function') {
      return Promise.race([window.claude.use('downloads'), new Promise(function (r) { setTimeout(function () { r(null); }, 5000); })]).then(function (d) {
        if (!d) { toast('Files cannot be saved in this preview. Use the installed app.'); return; }
        return d.save({ filename: name, data: blob }).then(function () { toast('Saved ' + name); }, function (e) { if (!e || e.code !== 'declined') toast('The file could not be saved here.'); });
      });
    }
    direct(); return Promise.resolve();
  }

  /* ------------------------------------------------------------ navigation */
  function go(view, arg) { APP.view = view; APP.arg = arg; render(); window.scrollTo(0, 0); }
  function render() {
    var root = document.getElementById('app'), v = APP.views[APP.view] || APP.views.welcome;
    var node = v(APP.arg); root.textContent = ''; add(root, node);
  }
  function header(sub, back) {
    return el('div', { class: 'top' },
      el('div', null, el('div', { class: 'brand', text: 'WATCH-RA' }), sub ? el('div', { class: 'sub', text: sub }) : null),
      back ? el('button', { class: 'btn ghost small', type: 'button', onclick: back }, 'Back') : (APP.S && APP.S.profile ? el('div', { class: 'stars', title: 'Stars earned', text: '\u2605 ' + (APP.S.stars || 0) }) : null));
  }
  function demoBanner() { return APP.S && APP.S.demo ? el('div', { class: 'banner', text: 'DEMONSTRATION DATA. Not a patient. Made by the app to show its screens.' }) : null; }

  /* ------------------------------------------------------------ welcome */
  function vWelcome() {
    return [header(APP.cloud ? 'Demonstration version' : 'Wearable Assessment and Tracking for Clinical flare prediction at Home in Rheumatoid Arthritis', APP.cloud ? function () { go('welcome'); } : null),
      el('div', { class: 'card' }, el('h2', { text: 'This phone has no patient yet' }),
        el('p', { text: 'The investigator enrols the patient on this phone with a PIN. Data stay on this phone until the investigator exports them. Nothing is sent to the study server.' }),
        el('button', { class: 'btn', type: 'button', id: 'btnEnrol', onclick: function () { APP.startEnrol(); } }, 'Enrol a patient'),
        el('button', { class: 'btn ghost', type: 'button', id: 'btnDemo', onclick: function () { APP.S = WR.makeDemo(today()); var b = blank().settings, k; for (k in b) if (APP.S.settings[k] == null) APP.S.settings[k] = b[k]; APP.S.medlog = {}; save(); go('home'); } }, 'Open the demonstration'),
        el('button', { class: 'btn ghost', type: 'button', onclick: function () { APP.restore(); } }, 'Restore from a backup file')),
      el('p', { class: 'sub', text: 'Version ' + WR.VERSION + '. Research prototype. Not a medical device. It gives no advice on treatment.' })];
  }

  /* ------------------------------------------------------------ home (patient) */
  function sessionOf(date, slot) { return (APP.S.sessions || []).filter(function (s) { return s.date === date && s.slot === slot && s.valid !== false; }).pop(); }
  function slotNow() {
    var st = APP.S.settings, m = nowMin();
    if (m >= st.amFrom && m < st.amTo) return 'am';
    if (m >= st.pmFrom && m <= st.pmTo) return 'pm';
    return null;
  }
  function lastWeekly() { var w = APP.S.weekly || []; return w.length ? w[w.length - 1].date : null; }
  function weeklyDue() {
    var p = APP.S.profile, t = today(), last = lastWeekly();
    var since = WR.daysBetween(last || p.enrolDate, t);
    if (last && since < 4) return false;
    return since >= 7 || WR.weekday(t) === +p.weeklyDay;
  }
  function streak() {
    var n = 0, d = today();
    if (!(sessionOf(d, 'am') && sessionOf(d, 'pm'))) d = WR.addDays(d, -1);
    while (sessionOf(d, 'am') && sessionOf(d, 'pm') && n < 400) { n++; d = WR.addDays(d, -1); }
    return n;
  }
  function vHome() {
    var S = APP.S, p = S.profile, t = today(), st = S.settings, now = slotNow(), cards = [];
    function taskCard(slot, title, from, to) {
      var done = sessionOf(t, slot), open = st.anyTime || now === slot, m = nowMin();
      var c = el('div', { class: 'card' + (done ? ' done' : ''), id: 'card-' + slot });
      c.appendChild(el('div', { class: 'row' }, el('h2', { text: title }), done ? el('span', { class: 'pill good', text: 'Done ' + done.clock }) : el('span', { class: 'pill' + (open ? '' : ' mute'), text: WR.hhmm(from) + ' to ' + WR.hhmm(to) })));
      if (!done) {
        c.appendChild(el('p', { class: 'sub', text: open ? 'About 20 seconds. Sit down and keep the phone flat on a table.' : (m < from ? 'Opens at ' + WR.hhmm(from) + '.' : 'Closed for today.') }));
        c.appendChild(el('button', { class: 'btn', type: 'button', id: 'start-' + slot, disabled: !open, onclick: function () { APP.runTask(slot); } }, 'Start'));
      }
      return c;
    }
    cards.push(taskCard('am', 'Morning task', st.amFrom, st.amTo));
    cards.push(taskCard('pm', 'Afternoon task', st.pmFrom, st.pmTo));
    var dl = S.daily[t] || {};
    if (st.askStiffness && dl.ems == null && (nowMin() >= st.pmFrom || st.anyTime)) {
      cards.push(el('div', { class: 'card', id: 'card-ems' }, el('h2', { text: 'Morning stiffness today' }),
        el('button', { class: 'btn ghost', type: 'button', onclick: function () { askStiffness().then(function () { render(); }); } }, 'Answer one question')));
    }
    if (weeklyDue()) {
      cards.push(el('div', { class: 'card', id: 'card-weekly' }, el('div', { class: 'row' }, el('h2', { text: 'Weekly report' }), el('span', { class: 'pill warn', text: 'Due' })),
        el('p', { class: 'sub', text: 'About 3 minutes, once a week.' }),
        el('button', { class: 'btn', type: 'button', id: 'start-weekly', onclick: function () { go('weekly', { flare: null }); } }, 'Start')));
    }
    var wd = WR.weekday(t), ml = S.medlog[t] || {};
    if (p.mtxDose && +p.mtxDay === wd) {
      cards.push(el('div', { class: 'card' + (ml.mtx ? ' done' : ''), id: 'card-mtx' }, el('div', { class: 'row' }, el('h2', { text: 'Methotrexate day' }), ml.mtx ? el('span', { class: 'pill good', text: ml.mtx === 'taken' ? 'Taken ' + ml.mtxAt : 'Not taken' }) : null),
        ml.mtx ? null : el('div', { class: 'opts' },
          el('button', { class: 'opt', type: 'button', id: 'mtx-taken', onclick: function () { S.medlog[t] = Object.assign(ml, { mtx: 'taken', mtxAt: clock() }); S.stars++; save(); render(); } }, 'I have taken it'),
          el('button', { class: 'opt', type: 'button', onclick: function () { mtxSkip(t); } }, 'I will not take it today'))));
    }
    if ((p.folicDays || []).map(Number).indexOf(wd) >= 0) {
      cards.push(el('div', { class: 'card' + (ml.folic ? ' done' : '') }, el('div', { class: 'row' }, el('h2', { text: 'Folic acid today' }), ml.folic ? el('span', { class: 'pill good', text: 'Taken' }) : null),
        ml.folic ? null : el('button', { class: 'btn ghost', type: 'button', onclick: function () { S.medlog[t] = Object.assign(ml, { folic: 'taken' }); save(); render(); } }, 'I have taken it')));
    }
    var sk = streak();
    return [header((p.studyId || '') + '  \u00B7  ' + fmtDate(t)), demoBanner(),
      S.cloud && S.cloud.kind === 'volunteer' ? el('div', { class: 'note', text: 'Volunteer account, for testing the app.' }) : null,
      S.cloud && !st.pxPerMm ? el('div', { class: 'card', id: 'card-calib' }, el('h2', { text: 'Set the screen size first' }), el('p', { class: 'sub', text: 'Needed once. Keep a bank card ready.' }), el('button', { class: 'btn', type: 'button', onclick: function () { go('inv-calib', { first: true }); } }, 'Set the screen size')) : null,
      mem.noStore ? el('div', { class: 'banner', text: 'This browser is not saving data. Open the installed app, or allow site storage.' }) : null,
      sk >= 3 ? el('div', { class: 'note', text: '\u2605 ' + sk + ' days in a row with both tasks done.' }) : null,
      cards,
      el('div', { class: 'card' }, el('h3', { text: 'Other' }),
        el('button', { class: 'btn ghost', type: 'button', id: 'btnPractice', onclick: function () { APP.runTask('practice'); } }, 'Practise the task'),
        weeklyDue() ? null : el('button', { class: 'btn ghost', type: 'button', id: 'btnFlare', onclick: function () { go('weekly', { flare: 1 }); } }, 'I think I am having a flare')),
      S.cloud ? [APP.cloudHomeNote ? APP.cloudHomeNote() : null, el('button', { class: 'link', type: 'button', id: 'btnAccount', onclick: function () { go('account'); } }, 'Account')]
        : el('button', { class: 'link', type: 'button', id: 'btnInv', onclick: function () { APP.openInv(); } }, 'For the investigator'),
      /* Demonstration data is made by the app, so it can be left with one tap. A real record on this phone is removed only behind the PIN. */
      S.demo && !S.cloud ? el('button', { class: 'btn ghost', type: 'button', id: 'btnLeaveDemo', onclick: function () {
        ask('Leave the demonstration?', 'The demonstration data on this phone will be removed and the first screen will open.', [['Stay', false, 'ghost'], ['Leave', true, '']]).then(function (y) {
          if (!y) return; try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ }
          photoClear().then(function () { APP.S = null; go('welcome'); });
        });
      } }, 'Leave the demonstration (back to the first screen)') : null];
  }
  function mtxSkip(t) {
    var reasons = ['Forgot', 'Felt unwell', 'Side effects', 'Tablets finished', 'Doctor advised', 'Other'];
    ask('Reason', 'Why not today?', reasons.map(function (r) { return [r, r, 'ghost']; }).concat([['Go back', null, 'ghost']])).then(function (r) {
      if (!r) return; APP.S.medlog[t] = Object.assign(APP.S.medlog[t] || {}, { mtx: 'skipped', mtxReason: r, mtxAt: clock() }); save(); render();
    });
  }
  function askStiffness() {
    return ask('How long did your joints stay stiff after waking today?', el('p', { class: 'sub', text: 'Choose one.' }),
      WR.EMS.map(function (e) { return [e.label, e.code, 'ghost']; })).then(function (code) {
      var t = today(); APP.S.daily[t] = Object.assign(APP.S.daily[t] || {}, { ems: code, emsAt: clock() }); save();
    });
  }

  /* ------------------------------------------------------------ the timed task */
  function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function runTask(slot) {
    var S = APP.S, P = S.settings.pxPerMm || 6.3, T = WR.TASK, aborted = false, hiddenDuring = false;
    var stage = el('div', { id: 'stage' }), title = el('span', { text: 'Task' });
    var field = el('div', { class: 'field' }), timer = el('div', { class: 'timer' }, el('i'));
    stage.appendChild(el('div', { class: 'bar' }, title, el('button', { class: 'btn ghost small', type: 'button', id: 'taskStop', onclick: function () { aborted = true; finish(null); render(); } }, 'Stop')));
    stage.appendChild(timer); stage.appendChild(field);
    stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    function onVis() { if (document.hidden) hiddenDuring = true; }
    document.addEventListener('visibilitychange', onVis);
    document.body.appendChild(stage);
    var endResolve, ended = new Promise(function (r) { endResolve = r; });
    function finish(result) { document.removeEventListener('visibilitychange', onVis); stage.remove(); endResolve(result); }
    function clear() { field.textContent = ''; timer.firstChild.style.width = '0'; }
    function msg(t) { var m = el('div', { class: 'msg', text: t }); field.appendChild(m); return m; }
    function countdown(label) {
      title.textContent = label;
      var c = el('div', { class: 'count', id: 'countdown' }); field.appendChild(c);
      var n = T.countdown;
      return (function tick() { if (aborted) return Promise.reject('stop'); c.textContent = n; if (n === 0) { c.remove(); return Promise.resolve(); } n--; return sleepMs(APP.fast ? 30 : 1000).then(tick); })();
    }
    function place(node, cxPx, cyPx, dMm) { var d = dMm * P; node.style.width = d + 'px'; node.style.height = d + 'px'; node.style.left = (cxPx - d / 2) + 'px'; node.style.top = (cyPx - d / 2) + 'px'; }

    function intro() {
      clear(); title.textContent = slot === 'practice' ? 'Practice' : (slot === 'am' ? 'Morning task' : 'Afternoon task');
      var box = el('div', { class: 'stack', style: 'padding:18px' },
        el('p', { class: 'q', text: 'Before you start' }),
        el('ul', { class: 'stack', style: 'margin:0;padding-left:20px' },
          el('li', { text: 'Sit down. Put the phone flat on a table.' }),
          el('li', { text: 'Use the index finger of your ' + ((S.profile && S.profile.hand) || 'usual').toLowerCase() + ' hand. Use the same finger every time.' }),
          el('li', { text: 'There are 3 parts: tap, drag, type a number.' })),
        S.settings.pxPerMm ? null : el('div', { class: 'banner', text: 'Screen size not set. The investigator must set it before study sessions.' }));
      field.appendChild(box);
      var wake = null;
      if (slot === 'am' && S.settings.askWake) {
        wake = el('input', { type: 'time', id: 'wakeTime', value: (S.profile && S.profile.usualWake) || '06:00' });
        box.appendChild(el('label', { class: 'f' }, 'What time did you wake up today?', wake));
      }
      return new Promise(function (res) {
        box.appendChild(el('button', { class: 'btn', type: 'button', id: 'taskGo', onclick: function () { res(wake ? wake.value : null); } }, 'I am ready'));
      });
    }

    function tapTask() {
      clear(); msg('Tap the two circles in turn, as fast as you can');
      var r = field.getBoundingClientRect(), cx = r.width / 2, cy = Math.min(r.height / 2, 34 * P);
      var A = el('div', { class: 'tgt' }), B = el('div', { class: 'tgt' });
      place(A, cx - T.tapSeparation / 2 * P, cy, T.tapDiameter); place(B, cx + T.tapSeparation / 2 * P, cy, T.tapDiameter);
      field.appendChild(A); field.appendChild(B);
      return countdown('Part 1 of 3: tap').then(function () {
        return new Promise(function (res) {
          var taps = [], t0 = performance.now(), dur = (APP.fast ? 1.2 : T.tapSeconds) * 1000, raf;
          function down(e) {
            var fr = field.getBoundingClientRect(), x = (e.clientX - fr.left - cx) / P, y = (e.clientY - fr.top - cy) / P;
            taps.push({ t: Math.round((performance.now() - t0) * 10) / 10, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
            var hit = Math.hypot(x + T.tapSeparation / 2, y) <= T.tapDiameter / 2 ? A : Math.hypot(x - T.tapSeparation / 2, y) <= T.tapDiameter / 2 ? B : null;
            if (hit) { hit.classList.add('hit'); setTimeout(function () { hit.classList.remove('hit'); }, 70); }
          }
          field.addEventListener('pointerdown', down);
          (function frame() {
            var f = (performance.now() - t0) / dur; timer.firstChild.style.width = Math.min(100, f * 100) + '%';
            if (f >= 1 || aborted) { field.removeEventListener('pointerdown', down); cancelAnimationFrame(raf); res(taps); } else raf = requestAnimationFrame(frame);
          })();
        });
      });
    }

    function dragTask() {
      clear(); var m0 = msg('Drag the disc up into the ring. 3 times.');
      var r = field.getBoundingClientRect(), cx = r.width / 2, ringY = 22 * P, startY = ringY + T.dragTrack * P;
      var track = el('div', { class: 'track' }); track.style.left = (cx - 1) + 'px'; track.style.top = ringY + 'px'; track.style.height = (T.dragTrack * P) + 'px';
      var ring = el('div', { class: 'ring' }), disc = el('div', { class: 'disc' });
      place(ring, cx, ringY, T.dragRing); field.appendChild(track); field.appendChild(ring); field.appendChild(disc);
      var strokes = [], pos, cur, drag = null;
      function put(x, y) { pos = { x: x, y: y }; place(disc, x, y, T.dragDisc); }
      function reset() { put(cx, startY); cur = { t0: null, dev: 0, lifts: 0 }; m0.textContent = 'Drag the disc up into the ring. ' + (T.dragStrokes - strokes.length) + ' to go.'; }
      return countdown('Part 2 of 3: drag').then(function () {
        reset();
        return new Promise(function (res) {
          function pt(e) { var fr = field.getBoundingClientRect(); return { x: e.clientX - fr.left, y: e.clientY - fr.top }; }
          function down(e) {
            var p = pt(e); if (Math.hypot(p.x - pos.x, p.y - pos.y) > (T.dragDisc / 2 + 3) * P) return;
            if (cur.t0 == null) cur.t0 = performance.now();
            drag = { id: e.pointerId, dx: pos.x - p.x, dy: pos.y - p.y };
          }
          function move(e) {
            if (!drag || e.pointerId !== drag.id) return;
            var p = pt(e); put(p.x + drag.dx, p.y + drag.dy);
            cur.dev = Math.max(cur.dev, Math.abs(pos.x - cx) / P);
            if (Math.hypot(pos.x - cx, pos.y - ringY) <= T.dragSnap * P) {
              strokes.push({ ms: Math.round(performance.now() - cur.t0), dev: Math.round(cur.dev * 100) / 100, lifts: cur.lifts });
              drag = null; put(cx, ringY); timer.firstChild.style.width = (100 * strokes.length / T.dragStrokes) + '%';
              if (strokes.length >= T.dragStrokes) { off(); res(strokes); } else setTimeout(reset, APP.fast ? 20 : 450);
            }
          }
          function up(e) { if (drag && e.pointerId === drag.id) { drag = null; cur.lifts++; } }
          function off() { field.removeEventListener('pointerdown', down); field.removeEventListener('pointermove', move); field.removeEventListener('pointerup', up); field.removeEventListener('pointercancel', up); clearInterval(iv); }
          var iv = setInterval(function () { if (aborted) { off(); res(strokes); } }, 200);
          field.addEventListener('pointerdown', down); field.addEventListener('pointermove', move); field.addEventListener('pointerup', up); field.addEventListener('pointercancel', up);
        });
      });
    }

    function typeTask() {
      clear(); msg('Type this number');
      var target = APP.fixedDigits || WR.randomDigits(T.typeDigits), typed = '', keys = [], t0 = null;
      var r = field.getBoundingClientRect(), kw = 15 * P, kh = 11.5 * P, gap = 2 * P;
      var show = el('div', { class: 'digits', id: 'typeTarget', style: 'position:absolute;left:0;right:0;top:' + (9 * P) + 'px', text: target.slice(0, 5) + ' ' + target.slice(5) });
      var out = el('div', { class: 'digits', id: 'typeOut', style: 'position:absolute;left:0;right:0;top:' + (18 * P) + 'px' });
      var pad = el('div', { class: 'pad', id: 'typePad', style: 'left:0;right:0;top:' + (29 * P) + 'px;gap:' + gap + 'px' });
      function draw() {
        out.textContent = '';
        for (var i = 0; i < T.typeDigits; i++) {
          var ch = typed.charAt(i); if (i === 5) out.appendChild(document.createTextNode(' '));
          out.appendChild(el('span', { class: ch ? (ch === target.charAt(i) ? '' : 'bad') : 'dim', text: ch || '\u2022' }));
        }
      }
      field.appendChild(show); field.appendChild(out); field.appendChild(pad); draw();
      return countdown('Part 3 of 3: type').then(function () {
        return new Promise(function (res) {
          function press(k, node) {
            var now = performance.now(); if (t0 == null) t0 = now;
            keys.push({ t: Math.round((now - t0) * 10) / 10, k: k });
            if (k === 'B') typed = typed.slice(0, -1); else if (typed.length < T.typeDigits) typed += k;
            node.classList.add('dn'); setTimeout(function () { node.classList.remove('dn'); }, 80);
            draw(); timer.firstChild.style.width = (100 * typed.length / T.typeDigits) + '%';
            if (typed === target) { clearInterval(iv); setTimeout(function () { res({ keys: keys, target: target }); }, 150); }
          }
          ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'B', '0'].forEach(function (k) {
            var b = el('div', { class: 'key', role: 'button', 'data-k': k, 'aria-label': k === 'B' ? 'Delete' : k, style: 'width:' + kw + 'px;height:' + kh + 'px', text: k === 'B' ? '\u232B' : k });
            b.addEventListener('pointerdown', function (e) { e.preventDefault(); press(k, b); });
            pad.appendChild(b);
          });
          var iv = setInterval(function () { if (aborted) { clearInterval(iv); res({ keys: keys, target: target }); } }, 200);
        });
      });
    }

    var fits = window.innerWidth >= (T.tapSeparation + T.tapDiameter + 4) * P && window.innerHeight >= (T.dragTrack + 40) * P;
    var flow = !fits ? ask('Screen too small', 'This screen cannot show the task at its fixed size. Hold the phone upright, or ask the investigator to check the screen size setting.').then(function () { finish(null); })
      : intro().then(function (wake) {
        var out = { wake: wake };
        hiddenDuring = false;
        return tapTask().then(function (t) { out.taps = t; return dragTask(); }).then(function (s) { out.strokes = s; return typeTask(); }).then(function (k) { out.type = k; return out; });
      }).then(function (out) {
        if (aborted) return;
        if (hiddenDuring) { finish(null); return ask('Task interrupted', 'The app went out of view during the task. Please do it again.'); }
        var m = Object.assign({}, WR.tapMetrics(out.taps), WR.dragMetrics(out.strokes), WR.typeMetrics(out.type.keys, out.type.target));
        var t = today(), st = S.settings, mins = nowMin();
        var rec = { id: t + '-' + slot + '-' + Date.now().toString(36), date: t, slot: slot, clock: clock(), at: new Date().toISOString(), valid: true,
          calibrated: st.pxPerMm ? 1 : 0, pxPerMm: Math.round(P * 1000) / 1000, screen: window.innerWidth + 'x' + window.innerHeight,
          in_window: slot === 'am' ? (mins >= st.amFrom && mins < st.amTo ? 1 : 0) : slot === 'pm' ? (mins >= st.pmFrom && mins <= st.pmTo ? 1 : 0) : null,
          m: m, raw: { taps: out.taps.map(function (p) { return [p.t, p.x, p.y]; }), strokes: out.strokes, keys: out.type.keys.map(function (k) { return [k.t, k.k]; }), target: out.type.target } };
        if (slot !== 'practice') {
          S.sessions.push(rec); S.stars = (S.stars || 0) + 1;
          if (out.wake) S.daily[t] = Object.assign(S.daily[t] || {}, { wake: out.wake });
          save();
        }
        clear(); title.textContent = 'Done';
        field.appendChild(el('div', { class: 'stack', style: 'padding:18px' },
          el('p', { class: 'q', text: slot === 'practice' ? 'Practice finished. Nothing was saved.' : 'Saved. You earned a star \u2605' }),
          el('table', { class: 't', id: 'taskResult' },
            el('tr', null, el('th', { text: 'Part' }), el('th', { text: 'Result' })),
            el('tr', null, el('td', { text: 'Tap' }), el('td', { text: m.tap_n_correct + ' taps in ' + T.tapSeconds + ' s' })),
            el('tr', null, el('td', { text: 'Drag' }), el('td', { text: m.drag_time_mean_ms == null ? '' : (m.drag_time_mean_ms / 1000).toFixed(2) + ' s each' })),
            el('tr', null, el('td', { text: 'Type' }), el('td', { text: m.type_time_s == null ? 'not finished' : m.type_time_s.toFixed(1) + ' s' }))),
          el('button', { class: 'btn', type: 'button', id: 'taskDone', onclick: function () { finish(rec); } }, 'Finish')));
        return ended.then(function () {
          if (slot === 'pm' && S.settings.askStiffness && (S.daily[t] || {}).ems == null) return askStiffness();
        });
      }).catch(function () { /* stopped by the user */ });
    return flow.then(function () { if (!aborted) render(); });
  }

  /* ------------------------------------------------------------ joint map (28 joints), one side at a time */
  var JPOS = { shoulder: [70, 40], elbow: [70, 104], knee: [250, 72], wrist: [150, 426], MCP5: [58, 318], MCP4: [108, 300], MCP3: [160, 292], MCP2: [212, 302], MCP1: [262, 372], PIP5: [50, 250], PIP4: [104, 222], PIP3: [160, 210], PIP2: [216, 226], IP1: [290, 306] };
  var JTIP = { 5: [46, 204], 4: [102, 168], 3: [160, 154], 2: [220, 172], 1: [302, 262] };
  var JNAME = { shoulder: 'Shoulder', elbow: 'Elbow', knee: 'Knee', wrist: 'Wrist' };
  function jointMap(sel, onChange, idPrefix) {
    var side = 'R', wrap = el('div', { class: 'stack' }), holder = el('div'), count = el('p', { class: 'sub', style: 'text-align:center' });
    var tabs = el('div', { class: 'opts' });
    function drawTabs() {
      tabs.textContent = '';
      [['L', 'Left side'], ['R', 'Right side']].forEach(function (s) {
        var n = sel.filter(function (j) { return j.charAt(0) === s[0]; }).length;
        tabs.appendChild(el('button', { class: 'opt' + (side === s[0] ? ' on' : ''), type: 'button', id: idPrefix + '-side-' + s[0], onclick: function () { side = s[0]; draw(); } }, s[1] + (n ? ' (' + n + ')' : '')));
      });
      count.textContent = sel.length + ' joint' + (sel.length === 1 ? '' : 's') + ' marked in all';
    }
    function draw() {
      drawTabs(); holder.textContent = '';
      var mir = side === 'R', g = svg('svg', { class: 'jm', viewBox: '0 0 340 470', role: 'group', 'aria-label': (mir ? 'Right' : 'Left') + ' side joints' });
      function X(x) { return mir ? 340 - x : x; }
      function pts(list) { return list.map(function (q, i) { return (i ? 'L' : 'M') + X(q[0]) + ' ' + q[1]; }).join(' '); }
      g.appendChild(svg('path', { class: 'bone', d: pts([JPOS.shoulder, JPOS.elbow]) }));
      g.appendChild(svg('path', { class: 'palm', d: pts([[52, 322], [216, 300], [262, 372], [196, 432], [104, 432]]) + ' Z' }));
      [5, 4, 3, 2].forEach(function (n) { g.appendChild(svg('path', { class: 'finger', d: pts([JPOS['MCP' + n], JPOS['PIP' + n], JTIP[n]]) })); });
      g.appendChild(svg('path', { class: 'finger', d: pts([JPOS.MCP1, JPOS.IP1, JTIP[1]]) }));
      g.appendChild(svg('text', { x: 170, y: 464, 'text-anchor': 'middle' }, (mir ? 'RIGHT' : 'LEFT') + ' hand, seen from the back'));
      Object.keys(JPOS).forEach(function (k) {
        var id = side + '_' + k, on = sel.indexOf(id) >= 0;
        var node = svg('g', { class: 'jt' + (on ? ' on' : ''), role: 'button', tabindex: 0, 'aria-pressed': on ? 'true' : 'false', 'aria-label': (mir ? 'Right ' : 'Left ') + (JNAME[k] || k), id: idPrefix + '-' + id },
          svg('circle', { cx: X(JPOS[k][0]), cy: JPOS[k][1], r: 21 }));
        if (JNAME[k]) node.appendChild(svg('text', { x: X(JPOS[k][0]) + (k === 'knee' || k === 'wrist' ? 0 : (mir ? -30 : 30)), y: JPOS[k][1] + (k === 'knee' ? 40 : k === 'wrist' ? -28 : 4), 'text-anchor': k === 'knee' || k === 'wrist' ? 'middle' : (mir ? 'end' : 'start') }, JNAME[k]));
        node.addEventListener('click', function () { var i = sel.indexOf(id); if (i >= 0) sel.splice(i, 1); else sel.push(id); onChange && onChange(sel); draw(); });
        g.appendChild(node);
      });
      holder.appendChild(g);
    }
    draw(); add(wrap, [tabs, holder, count]); return wrap;
  }

  /* ------------------------------------------------------------ weekly report */
  function scale(val, onPick, id, lo, hi) {
    var box = el('div', { class: 'scale', role: 'group' });
    function draw() {
      box.textContent = '';
      for (var i = 0; i <= 10; i++) (function (n) { box.appendChild(el('button', { class: 'opt' + (val === n ? ' on' : ''), type: 'button', id: id + '-' + n, onclick: function () { val = n; onPick(n); draw(); } }, String(n))); })(i);
    }
    draw();
    return el('div', { class: 'stack', style: 'gap:6px' }, box, el('div', { class: 'ends' }, el('span', { text: '0 = ' + (lo || 'none') }), el('span', { text: '10 = ' + (hi || 'worst possible') })));
  }
  function choice(options, val, onPick, id, one) {
    var box = el('div', { class: 'opts' + (one ? ' one' : '') });
    function draw() {
      box.textContent = '';
      options.forEach(function (o, i) { var v = Array.isArray(o) ? o[1] : o, lab = Array.isArray(o) ? o[0] : o; box.appendChild(el('button', { class: 'opt' + (val === v ? ' on' : ''), type: 'button', id: id + '-' + i, onclick: function () { val = v; onPick(v); draw(); } }, lab)); });
    }
    draw(); return box;
  }
  function vWeekly(arg) {
    var S = APP.S, t = today(), w = mem.weekly && mem.weekly.date === t ? mem.weekly : (mem.weekly = { date: t, flare: arg && arg.flare != null ? arg.flare : null, tender: [], swollen: [], worstDays: [], noWorstDay: false, steroid: S.profile.pred != null && S.profile.pred !== '' ? +S.profile.pred : null, step: 0 });
    var ml = null, d; for (d = 0; d < 7; d++) { var x = S.medlog[WR.addDays(t, -d)]; if (x && x.mtx) { ml = x; break; } }
    if (w.mtx == null && ml) { w.mtx = ml.mtx === 'taken' ? 'on_time' : 'skipped'; w.mtxReason = ml.mtxReason || ''; }
    var steps = [
      function () {
        return [el('p', { class: 'q', text: 'Are you having a flare of your arthritis now?' }),
          el('p', { class: 'sub', text: 'A flare means your arthritis is clearly worse than usual.' }),
          choice([['Yes', 1], ['No', 0]], w.flare, function (v) { w.flare = v; redraw(); }, 'w-flare'),
          w.flare === 1 ? [el('label', { class: 'f' }, 'When did it start?', el('input', { type: 'date', id: 'w-flareSince', value: w.flareSince || t, max: t, onchange: function (e) { w.flareSince = e.target.value; } })),
            el('p', { class: 'q', text: 'How bad is the flare?' }), scale(w.flareSev, function (v) { w.flareSev = v; }, 'w-flareSev', 'very mild')] : null];
      },
      function () {
        function r(key, q) { return [el('p', { class: 'q', text: q }), scale(w[key], function (v) { w[key] = v; }, 'w-' + key)]; }
        return [el('p', { class: 'sub', text: 'Think of the past 7 days.' }), r('pain', 'Joint pain'), r('stiff', 'Joint stiffness'), r('fatigue', 'Tiredness')];
      },
      function () {
        return [el('p', { class: 'sub', text: 'Think of the past 7 days.' }),
          el('p', { class: 'q', text: 'Difficulty with daily tasks such as dressing, bathing and cooking' }), scale(w.func, function (v) { w.func = v; }, 'w-func', 'no difficulty', 'cannot do'),
          el('p', { class: 'q', text: 'Difficulty in taking part in work, family and social life' }), scale(w.part, function (v) { w.part = v; }, 'w-part', 'no difficulty', 'cannot do')];
      },
      function () { return [el('p', { class: 'q', text: 'Touch every joint that is painful today' }), el('p', { class: 'sub', text: 'Check both sides. Leave it empty if none.' }), jointMap(w.tender, null, 'w-tender')]; },
      function () { return [el('p', { class: 'q', text: 'Touch every joint that is swollen today' }), el('p', { class: 'sub', text: 'Check both sides. Leave it empty if none.' }), jointMap(w.swollen, null, 'w-swollen')]; },
      function () {
        var strip = el('div', { class: 'opts' });
        for (var i = 6; i >= 0; i--) (function (ds) {
          var on = w.worstDays.indexOf(ds) >= 0;
          strip.appendChild(el('button', { class: 'opt' + (on ? ' on' : ''), type: 'button', id: 'w-day-' + ds, onclick: function () { var k = w.worstDays.indexOf(ds); if (k >= 0) w.worstDays.splice(k, 1); else w.worstDays.push(ds); w.noWorstDay = false; redraw(); } }, fmtDate(ds)));
        })(WR.addDays(t, -i));
        strip.appendChild(el('button', { class: 'opt' + (w.noWorstDay ? ' on' : ''), type: 'button', id: 'w-day-none', onclick: function () { w.noWorstDay = true; w.worstDays = []; redraw(); } }, 'No particular day'));
        return [el('p', { class: 'q', text: 'Which day was your pain the worst?' }), el('p', { class: 'sub', text: 'You may choose more than one day.' }), strip,
          w.worstDays.length ? [el('p', { class: 'q', text: 'Pain on the worst day' }), scale(w.worstPain, function (v) { w.worstPain = v; }, 'w-worstPain', 'no pain'),
            el('p', { class: 'q', text: 'When was it worst?' }), choice(['Morning', 'Afternoon or evening', 'Night', 'All day'], w.worstWhen, function (v) { w.worstWhen = v; }, 'w-when')] : null];
      },
      function () {
        var out = [];
        if (S.profile.mtxDose) {
          out.push(el('p', { class: 'q', text: 'Methotrexate this week' }), choice([['Taken on the day', 'on_time'], ['Taken late', 'late'], ['Missed', 'skipped'], ['Not due this week', 'not_due']], w.mtx, function (v) { w.mtx = v; redraw(); }, 'w-mtx'));
          if (w.mtx === 'skipped') out.push(el('p', { class: 'q', text: 'Reason' }), choice(['Forgot', 'Felt unwell', 'Side effects', 'Tablets finished', 'Doctor advised', 'Other'], w.mtxReason, function (v) { w.mtxReason = v; }, 'w-mtxReason'));
          out.push(el('p', { class: 'q', text: 'Folic acid this week' }), choice([['Taken', 'yes'], ['Missed some', 'some'], ['Not taken', 'no']], w.folic, function (v) { w.folic = v; }, 'w-folic'));
        }
        out.push(el('label', { class: 'f' }, 'Steroid tablet (prednisolone) dose now, mg per day', el('small', { text: 'Write 0 if you take none.' }),
          el('input', { type: 'number', id: 'w-steroid', min: 0, max: 100, step: 0.5, inputmode: 'decimal', value: w.steroid == null ? '' : w.steroid, onchange: function (e) { w.steroid = e.target.value === '' ? null : +e.target.value; } })));
        out.push(el('p', { class: 'q', text: 'Did you increase the steroid dose yourself this week?' }), choice([['Yes', true], ['No', false]], w.steroidUp, function (v) { w.steroidUp = v; }, 'w-steroidUp'));
        out.push(el('p', { class: 'q', text: 'On how many days did you take a pain-killer tablet?' }), choice([0, 1, 2, 3, 4, 5, 6, 7].map(function (n) { return [String(n), n]; }), w.nsaidDays, function (v) { w.nsaidDays = v; }, 'w-nsaid'));
        return out;
      },
      function () {
        w.photos = w.photos || {};
        function hand(side, label, other) {
          var prev = el('div'), low = label.toLowerCase();
          if (w.photos[side]) prev.appendChild(el('img', { class: 'ph', alt: label + ' hand photograph taken now', src: w.photos[side] }));
          var input = el('input', { type: 'file', accept: 'image/*', capture: 'environment', id: 'w-photo-' + side, style: 'display:none', onchange: function (e) {
            var f = e.target.files && e.target.files[0]; if (!f) return;
            shrinkImage(f).then(function (data) { w.photos[side] = data; redraw(); }, function () { toast('The photo could not be read. Try again.'); });
          } });
          return el('div', { class: 'stack', style: 'gap:8px', id: 'w-hand-' + side }, el('p', { class: 'q', text: label + ' hand' }),
            el('p', { class: 'sub', text: 'Hold the phone in your ' + other + ' hand.' }), prev, input,
            el('button', { class: 'btn ghost', type: 'button', onclick: function () { input.click(); } }, w.photos[side] ? 'Take the ' + low + ' hand again' : 'Photograph the ' + low + ' hand'));
        }
        return [el('p', { class: 'q', text: 'Photograph of each hand, one at a time' }),
          handGuide(),
          el('ul', { class: 'stack', style: 'margin:0;padding-left:20px;gap:4px' }, el('li', { text: 'One hand flat on a plain table, palm down, fingers spread.' }), el('li', { text: 'Hold the phone in the other hand, straight above. The whole hand and the wrist must be inside the picture.' }), el('li', { text: 'Remove rings and watch if you can. Good light, no flash.' })),
          hand('R', 'Right', 'left'), hand('L', 'Left', 'right'),
          el('button', { class: 'link', type: 'button', id: 'w-skipPhoto', onclick: function () { w.photoSkipped = true; next(); } }, 'Skip the photos this week')];
      }
    ];
    var body = el('div', { class: 'card', id: 'weeklyCard' }), nav = el('div', { class: 'rowgap' }), stepLabel = el('div', { class: 'steps' });
    function valid() {
      var s = w.step;
      if (s === 0) return w.flare != null && (w.flare === 0 || w.flareSev != null);
      if (s === 1) return w.pain != null && w.stiff != null && w.fatigue != null;
      if (s === 2) return w.func != null && w.part != null;
      if (s === 5) return w.noWorstDay || (w.worstDays.length && w.worstPain != null && w.worstWhen);
      if (s === 6) return (!S.profile.mtxDose || (w.mtx && w.folic && (w.mtx !== 'skipped' || w.mtxReason))) && w.steroidUp != null && w.nsaidDays != null;
      return true;
    }
    function next() {
      if (!valid()) { toast('Please answer every question on this page.'); return; }
      if (w.step < steps.length - 1) { w.step++; redraw(); window.scrollTo(0, 0); return; }
      var rec = { date: t, at: new Date().toISOString(), flare: w.flare, flareSince: w.flare ? (w.flareSince || t) : '', flareSev: w.flare ? w.flareSev : null, pain: w.pain, stiff: w.stiff, fatigue: w.fatigue, func: w.func, part: w.part,
        tender: w.tender.slice(), swollen: w.swollen.slice(), worstDays: w.worstDays.slice().sort(), noWorstDay: !!w.noWorstDay, worstPain: w.noWorstDay ? null : w.worstPain, worstWhen: w.noWorstDay ? '' : w.worstWhen,
        mtx: S.profile.mtxDose ? w.mtx : '', mtxReason: w.mtx === 'skipped' ? w.mtxReason : '', folic: S.profile.mtxDose ? w.folic : '', steroid: w.steroid, steroidUp: !!w.steroidUp, nsaidDays: w.nsaidDays };
      var p = Promise.resolve();
      ['R', 'L'].forEach(function (side) {
        if (!w.photos || !w.photos[side] || w.photoSkipped) return;
        var id = 'hand_' + side + '_' + t, data = w.photos[side]; rec['photo' + side] = id;
        p = p.then(function () { return photoPut(id, data); });
      });
      p.then(function () {
        S.weekly.push(rec); S.stars = (S.stars || 0) + 2; mem.weekly = null; save();
        ask('Thank you', rec.flare ? 'Your report is saved. Please tell your doctor about the flare. The study team will arrange a visit within a week.' : 'Your weekly report is saved. You earned 2 stars \u2605\u2605', [['Finish', true]]).then(function () { go('home'); });
      });
    }
    function redraw() {
      body.textContent = ''; add(body, steps[w.step]());
      stepLabel.textContent = 'Page ' + (w.step + 1) + ' of ' + steps.length;
      nav.textContent = '';
      nav.appendChild(el('button', { class: 'btn ghost', type: 'button', id: 'w-back', onclick: function () { if (w.step === 0) go('home'); else { w.step--; redraw(); } } }, w.step === 0 ? 'Cancel' : 'Back'));
      nav.appendChild(el('button', { class: 'btn', type: 'button', id: 'w-next', onclick: next }, w.step === steps.length - 1 ? 'Save the report' : 'Next'));
    }
    redraw();
    return [header('Weekly report'), demoBanner(), stepLabel, body, nav];
  }
  function handGuide() {
    var g = svg('svg', { viewBox: '0 0 320 190', role: 'img', 'aria-label': 'One hand flat, fingers spread, inside the frame', style: 'width:100%;max-width:340px;display:block;margin:0 auto' });
    g.appendChild(svg('rect', { x: 70, y: 6, width: 180, height: 178, rx: 10, fill: '#f4f7f8', stroke: '#0b4f5c', 'stroke-width': 2, 'stroke-dasharray': '8 6' }));
    var cx = 156, d = '';
    [[-36, 66], [-15, 40], [9, 33], [31, 48]].forEach(function (f) { d += 'M' + (cx + f[0]) + ' 118 L' + (cx + f[0] * 1.3) + ' ' + f[1] + ' '; });
    d += 'M' + (cx + 42) + ' 140 L' + (cx + 70) + ' 102';
    g.appendChild(svg('rect', { x: cx - 26, y: 150, width: 52, height: 34, fill: '#d9e3e6' }));
    g.appendChild(svg('ellipse', { cx: cx, cy: 136, rx: 40, ry: 30, fill: '#d9e3e6' }));
    g.appendChild(svg('path', { d: d, stroke: '#d9e3e6', 'stroke-width': 17, 'stroke-linecap': 'round', fill: 'none' }));
    return g;
  }
  function shrinkImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1600, k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        try { res(c.toDataURL('image/jpeg', 0.82)); } catch (e) { rej(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('image')); };
      img.src = url;
    });
  }

  /* ------------------------------------------------------------ exports for inv.js and start-up */
  APP.el = el; APP.svg = svg; APP.add = add; APP.go = go; APP.render = render; APP.save = save; APP.blank = blank; APP.today = today; APP.clock = clock; APP.fmtDate = fmtDate;
  APP.toast = toast; APP.ask = ask; APP.pinPad = pinPad; APP.hashPin = hashPin; APP.header = header; APP.demoBanner = demoBanner; APP.saveFile = saveFile;
  APP.photoAll = photoAll; APP.photoPut = photoPut; APP.photoClear = photoClear; APP.jointMap = jointMap; APP.choice = choice; APP.runTask = runTask; APP.mem = mem;
  APP.views = { welcome: vWelcome, home: vHome, weekly: vWeekly };

  /* New releases arrive by themselves. The site is asked for a newer version at every opening and every hour.
     When one has taken over, the page reloads itself, but only on a resting screen: never during a task,
     an open question or a form, so nothing being entered is lost. */
  var RESTING = ['welcome', 'standalone', 'home', 'admin', 'p-wait', 'a-wait'];
  function autoUpdate() {
    var sw = navigator.serviceWorker, had = !!sw.controller, due = false;
    function tryReload() {
      if (!due || APP.remote || document.getElementById('stage') || document.getElementById('modal') || RESTING.indexOf(APP.view) < 0) return;
      due = false; location.reload();
    }
    sw.addEventListener('controllerchange', function () { if (!had) { had = true; return; } due = true; tryReload(); });   /* the first install is not an update */
    setInterval(tryReload, 3000);
    sw.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      reg.update().catch(function () {});
      setInterval(function () { reg.update().catch(function () {}); }, 3600000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
    }).catch(function () {});
  }
  function start(hot) {
    APP.S = load() || (hot && hot.S) || null;
    if (APP.S) { var b = blank(), k; for (k in b) if (APP.S[k] == null) APP.S[k] = b[k]; for (k in b.settings) if (APP.S.settings[k] === undefined) APP.S.settings[k] = b.settings[k]; }
    openDb().then(function () {
      go(APP.S && APP.S.profile ? 'home' : 'welcome');
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* optional */ }
      try { if ('serviceWorker' in navigator && location.protocol === 'https:' && !(window.claude && window.claude.use)) autoUpdate(); } catch (e2) { /* optional */ }
    });
    setInterval(function () { if (APP.view === 'home' && !document.getElementById('stage') && !document.getElementById('modal')) render(); }, 60000);
  }
  window.addEventListener('DOMContentLoaded', function () {
    if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start(window.claude && window.claude.hot && window.claude.hot.data || {});
  });
})();
