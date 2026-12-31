/* WATCH-RA accounts and study server: the three ways into the app (participant, study team, stand-alone),
   sign-in, approval of admins by the owner, enrolment, and the copy of study data kept on the server.
   The phone stays the working copy for the participant: every entry is saved on the phone first and
   sent to the server when there is internet. */
(function () {
  'use strict';
  var APP = window.APP, el = APP.el, add = APP.add, go = APP.go, toast = APP.toast, ask = APP.ask;
  var C = APP.cloud = { state: 'loading', user: null, me: null, owner: false, patientOpen: false, users: null, pushing: false, timer: null, lastError: '' };
  function B() { return window.WRB; }
  function hot() { return C.state === 'ready'; }
  function withTimeout(p, ms) { return Promise.race([p, new Promise(function (r, j) { setTimeout(function () { j(new Error('The study server did not answer. Check the internet connection.')); }, ms || 20000); })]); }
  function nice(e) {
    var c = (e && e.code) || '', m = (e && e.message) || String(e);
    if (/permission-denied|insufficient permissions/i.test(c + m)) return 'The study server refused this. Your account may not have the right to do it.';
    if (/wrong-password|invalid-credential|user-not-found/.test(c)) return 'The email ID or the password is not correct.';
    if (/email-already-in-use/.test(c)) return 'This email ID already has an account. Use "Sign in".';
    if (/weak-password/.test(c)) return 'Choose a password of at least 6 characters.';
    if (/invalid-email/.test(c)) return 'This does not look like an email ID.';
    if (/popup-closed|cancelled-popup/.test(c)) return 'Sign-in was closed before it finished.';
    if (/unauthorized-domain/.test(c)) return 'This web address is not yet allowed in the Firebase project (Authentication, Settings, Authorised domains).';
    if (/operation-not-allowed/.test(c)) return 'This sign-in method is not switched on in the Firebase project.';
    if (/network|unavailable|offline/i.test(c + m)) return 'No connection to the study server.';
    return m;
  }
  function rerender() { if (!document.getElementById('stage') && !document.getElementById('modal')) APP.render(); }

  /* ------------------------------------------------------------ start-up of the server link */
  function onReady() {
    C.state = 'ready';
    B().onAuth(function (u) {
      C.user = u;
      var S = APP.S;
      if (u && !S && !APP.remote && ['welcome', 'standalone'].indexOf(APP.view) >= 0) { route(sessionIntent()); return; }   /* returning admin, or back from a Google redirect */
      if (u && S && S.cloud && S.cloud.uid === u.uid) { pullRoot().then(function () { schedulePush(200); rerender(); }, function () {}); return; }
      rerender();
    });
  }
  window.addEventListener('wrb-ready', onReady);
  window.addEventListener('wrb-failed', function () { C.state = 'failed'; rerender(); });
  if (window.WRB) onReady();
  setTimeout(function () { if (C.state === 'loading') { C.state = 'failed'; rerender(); } }, 20000);
  window.addEventListener('online', function () { schedulePush(500); });
  function sessionIntent() { try { return sessionStorage.getItem('wr.intent') || null; } catch (e) { return null; } }
  function setIntent(r) { try { if (r) sessionStorage.setItem('wr.intent', r); else sessionStorage.removeItem('wr.intent'); } catch (e) { /* optional */ } }

  /* ------------------------------------------------------------ who is this, and where do they go */
  function route(intended) {
    var u = C.user; if (!u) { go('welcome'); return Promise.resolve(); }
    var S = APP.S;
    if (S && S.cloud && S.cloud.uid && S.cloud.uid !== u.uid) {
      return B().signOut().then(function () { ask('Different account', 'This phone belongs to the account ' + S.cloud.email + '. Sign in with that email ID.'); });
    }
    return withTimeout(B().get('users/' + u.uid)).then(function (me) {
      /* Is this the study owner? Only the owner can read the probe document; the server decides, not this page. */
      return (u.emailVerified ? B().get('ownerProbe/check').then(function () { return true; }, function () { return false; }) : Promise.resolve(false)).then(function (own) { C.owner = own; return me; });
    }).then(function (me) {
      if (me) return me;
      var role = C.owner ? 'admin' : intended;
      if (!role) return null;
      me = { email: u.email, name: u.name || '', role: role, status: role === 'admin' ? 'pending' : 'registered', createdAt: Date.now() };
      return B().set('users/' + u.uid, me).then(function () { return me; });
    }).then(function (me) {
      if (!me) { go('welcome'); return; }
      C.me = me; setIntent(null);
      /* The owner always lands on the owner screen, whichever card was used to sign in. */
      if (C.owner) {
        if (me.role === 'admin' && me.status === 'approved') { go('admin'); return; }
        me.role = 'admin'; me.status = 'approved';
        return B().update('users/' + u.uid, { role: 'admin', status: 'approved' }).then(function () { go('admin'); });
      }
      if (intended && me.role !== intended) toast('This email ID is registered as ' + (me.role === 'admin' ? 'study team' : 'participant') + '.');
      if (me.role === 'participant') return me.status === 'enrolled' ? enterParticipant() : go('p-wait');
      go(me.status === 'approved' ? 'admin' : 'a-wait');
    }).catch(function (e) { C.lastError = nice(e); toast(C.lastError); rerender(); });
  }

  /* ------------------------------------------------------------ participant: copy to and from the server */
  function emptyState() { var S = APP.blank(); S.settings.pinHash = null; return S; }
  function loadAll(uid, asAdmin) {
    var p = 'participants/' + uid, d = { days: {}, weekly: {}, visits: {}, band: {} };
    function col(name) { return B().list(p + '/' + name).then(function (rows) { rows.forEach(function (r) { d[name][r.id] = r.data; }); }); }
    var jobs = [B().get(p).then(function (x) { d.root = x; }), B().get(p + '/own/state').then(function (x) { d.own = x; }), col('days'), col('weekly')];
    if (asAdmin) jobs.push(col('visits'), col('band'));
    return withTimeout(Promise.all(jobs), 45000).then(function () { return d; });
  }
  function ownHashes(docs) { var h = { 'own/state': WR.hash(docs.own) }, k; for (k in docs.days) h['days/' + k] = WR.hash(docs.days[k]); for (k in docs.weekly) h['weekly/' + k] = WR.hash(docs.weekly[k]); return h; }
  function adminHashes(docs) { var h = { '': WR.hash(docs.root) }, k; for (k in docs.visits) h['visits/' + k] = WR.hash(docs.visits[k]); for (k in docs.band) h['band/' + k] = WR.hash(docs.band[k]); return h; }
  function applyRoot(S, root) {
    var k; S.profile = root.profile || S.profile;
    for (k in (root.settings || {})) S.settings[k] = root.settings[k];
    S.cloud.kind = root.kind || 'volunteer'; S.cloud.studyId = root.studyId || '';
  }
  /* First sign-in on a phone (or after a re-install): bring everything back from the server. */
  function enterParticipant() {
    var u = C.user, S = APP.S;
    if (S && S.cloud && S.cloud.uid === u.uid) return pullRoot().then(function () { go(S.settings.pxPerMm ? 'home' : 'inv-calib', { first: true }); schedulePush(300); });
    return loadAll(u.uid, false).then(function (d) {
      if (!d.root || !d.root.profile) { go('p-wait'); return; }
      var N = WR.stateFromDocs(d, emptyState());
      N.cloud = { uid: u.uid, email: u.email, role: 'participant', kind: d.root.kind || 'volunteer', studyId: d.root.studyId || '', sync: ownHashes(WR.cloudDocs(N)), lastPush: Date.now(), photos: {} };
      photoIds(N).forEach(function (id) { N.cloud.photos[id] = 'sent from another phone'; });
      APP.S = N; APP.save();
      go(N.settings.pxPerMm ? 'home' : 'inv-calib', { first: true });
    });
  }
  /* The study team owns the profile and the study settings: the phone takes them from the server. */
  function pullRoot() {
    var S = APP.S; if (!hot() || !C.user || !S || !S.cloud || S.cloud.uid !== C.user.uid) return Promise.resolve(false);
    return withTimeout(B().get('participants/' + S.cloud.uid)).then(function (root) {
      if (!root) return false;
      var before = WR.hash([S.profile, S.settings, S.cloud.kind]); applyRoot(S, root);
      if (WR.hash([S.profile, S.settings, S.cloud.kind]) !== before) { C.quiet = true; APP.save(); C.quiet = false; }
      return true;
    });
  }
  function pending() {
    var S = APP.S; if (!S || !S.cloud || S.cloud.role !== 'participant' || S.demo) return [];
    var docs = WR.cloudDocs(S), now = ownHashes(docs), was = S.cloud.sync || {}, out = [];
    Object.keys(now).forEach(function (k) { if (was[k] !== now[k]) out.push({ key: k, hash: now[k], data: k === 'own/state' ? docs.own : k.slice(0, 5) === 'days/' ? docs.days[k.slice(5)] : docs.weekly[k.slice(7)] }); });
    return out;
  }
  /* Hand photographs. Each one is a document of its own (participants/{uid}/photos/{id}), sent once. */
  var PHOTO_MAX = 900000;   /* characters; a Firestore document holds 1 MiB */
  function photoIds(S) { var out = []; (S.weekly || []).forEach(function (w) { ['photoR', 'photoL', 'photoId'].forEach(function (k) { if (w[k] && out.indexOf(w[k]) < 0) out.push(w[k]); }); }); return out; }
  function pendingPhotos() {
    var S = APP.S; if (!S || !S.cloud || S.cloud.role !== 'participant' || S.demo) return [];
    var done = S.cloud.photos || {}; return photoIds(S).filter(function (id) { return !done[id]; });
  }
  function pendingCount() { return pending().length + pendingPhotos().length; }
  /* A photograph too large for one document is made smaller, in steps, for the server copy only. */
  function fitPhoto(dataUrl) {
    if (dataUrl.length <= PHOTO_MAX) return Promise.resolve(dataUrl);
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () {
        var steps = [[1600, 0.7], [1280, 0.7], [1024, 0.65], [800, 0.6]], i, out = null;
        for (i = 0; i < steps.length; i++) {
          var k = Math.min(1, steps[i][0] / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', steps[i][1]); if (out.length <= PHOTO_MAX) break;
        }
        if (out.length <= PHOTO_MAX) res(out); else rej(new Error('The photograph is too large for the study server.'));
      };
      img.onerror = function () { rej(new Error('The photograph could not be read.')); }; img.src = dataUrl;
    });
  }
  function pushPhotos() {
    var S = APP.S, ids = pendingPhotos(), base = 'participants/' + S.cloud.uid + '/photos/', sent = 0;
    if (!ids.length) return Promise.resolve(0);
    return APP.photoAll().then(function (all) {
      var p = Promise.resolve();
      ids.forEach(function (id) {
        p = p.then(function () {
          S.cloud.photos = S.cloud.photos || {};
          if (!all[id]) { S.cloud.photos[id] = 'not on this phone'; return null; }   /* nothing to send; do not wait for it for ever */
          return fitPhoto(all[id]).then(function (jpeg) {
            var m = /^hand_(?:([RL])_)?(\d{4}-\d{2}-\d{2})/.exec(id) || [];
            return withTimeout(B().set(base + id, { date: m[2] || '', hand: m[1] || 'both', jpeg: jpeg, reduced: jpeg !== all[id], sentAt: Date.now() }), 60000);
          }).then(function () { S.cloud.photos[id] = 1; sent++; C.quiet = true; APP.save(); C.quiet = false; });
        });
      });
      return p.then(function () { return sent; });
    });
  }
  function pushOwn() {
    var S = APP.S, todo = pending();
    if ((!todo.length && !pendingPhotos().length) || C.pushing || !hot() || !C.user || C.user.uid !== S.cloud.uid) return Promise.resolve(0);
    C.pushing = true;
    var base = 'participants/' + S.cloud.uid + '/';
    return (todo.length ? withTimeout(B().batch(todo.map(function (t) { return { path: base + t.key, data: t.data }; })), 30000) : Promise.resolve()).then(function () {
      S.cloud.sync = S.cloud.sync || {}; todo.forEach(function (t) { S.cloud.sync[t.key] = t.hash; });
      C.quiet = true; APP.save(); C.quiet = false;
      return pushPhotos();
    }).then(function (nPhotos) {
      S.cloud.lastPush = Date.now(); C.lastError = ''; C.pushing = false; C.quiet = true; APP.save(); C.quiet = false; rerender(); return todo.length + nPhotos;
    }, function (e) { C.pushing = false; C.lastError = nice(e); rerender(); return 0; });
  }
  function schedulePush(ms) { clearTimeout(C.timer); C.timer = setTimeout(function () { if (APP.remote) return; pushOwn(); }, ms == null ? 1500 : ms); }

  /* ------------------------------------------------------------ study team: a participant opened from the server */
  function openParticipant(uid, email) {
    return loadAll(uid, true).then(function (d) {
      var N = WR.stateFromDocs(d, emptyState());
      N.cloud = { uid: uid, email: email, role: 'remote', kind: (d.root || {}).kind || 'volunteer', sync: adminHashes(WR.cloudDocs(N)) };
      N.settings.clientId = deviceClientId();
      C.tab = 'data'; APP.remote = { uid: uid, email: email }; APP.S = N; go('inv');
    }).catch(function (e) { toast(nice(e)); });
  }
  function pushAdmin() {
    var S = APP.S, docs = WR.cloudDocs(S), now = adminHashes(docs), was = S.cloud.sync || {}, base = 'participants/' + S.cloud.uid, writes = [];
    Object.keys(now).forEach(function (k) { if (was[k] !== now[k]) writes.push({ key: k, path: k ? base + '/' + k : base, data: k === '' ? docs.root : k.slice(0, 7) === 'visits/' ? docs.visits[k.slice(7)] : docs.band[k.slice(5)] }); });
    if (!writes.length) return Promise.resolve(0);
    return withTimeout(B().batch(writes), 30000).then(function () { writes.forEach(function (w) { S.cloud.sync[w.key] = now[w.key]; }); return writes.length; });
  }
  /* The band sign-in client ID is a setting of the study team's own device, not of a participant. */
  function deviceClientId(v) { try { if (v === undefined) return localStorage.getItem('watchra.clientId') || ''; if (v) localStorage.setItem('watchra.clientId', v); } catch (e) { /* optional */ } return v || ''; }
  function serverPhotos(uid) { return withTimeout(B().list('participants/' + uid + '/photos'), 60000).then(function (rows) { var out = {}; rows.forEach(function (r) { out[r.id] = r.data.jpeg; }); return out; }); }
  APP.remotePhotos = function () { return serverPhotos(APP.remote.uid).catch(function (e) { toast(nice(e)); return {}; }); };
  function closeRemote() { APP.remote = null; APP.S = null; C.users = null; go('admin'); }
  /* Called by APP.save(): nothing of a server copy is written to this device's own storage. */
  APP.onSave = function () {
    if (C.quiet) return;
    if (APP.remote) { deviceClientId(APP.S.settings.clientId); pushAdmin().then(function (n) { if (n) toast('Saved on the study server'); }, function (e) { ask('Not saved on the server', nice(e) + ' The change is on this screen only. Try again when the connection is back.'); }); return; }
    if (APP.S && APP.S.cloud && APP.S.cloud.role === 'participant') schedulePush();
  };
  /* Profile saved by the study team: on first enrolment the account is also marked as enrolled. */
  APP.afterRemoteProfile = function (first) {
    var S = APP.S, uid = S.cloud.uid;
    return pushAdmin().then(function () {
      return first ? B().update('users/' + uid, { status: 'enrolled', studyId: S.profile.studyId, kind: S.cloud.kind, enrolledBy: C.user.email, enrolledAt: Date.now() }) : null;
    }).then(function () { toast(first ? 'Participant enrolled' : 'Saved on the study server'); C.users = null; C.tab = 'data'; go('inv'); }, function (e) { ask('Not saved', nice(e)); });
  };
  APP.closeRemote = closeRemote;

  /* ------------------------------------------------------------ screens */
  function serverNote() {
    if (C.state === 'loading') return el('div', { class: 'note', text: 'Connecting to the study server.' });
    if (C.state === 'failed') return el('div', { class: 'banner', text: 'The study server cannot be reached from here. Check the internet connection and open the app again.' });
    return null;
  }
  function vWelcome() {
    function card(id, title, text, btn, fn) { return el('div', { class: 'card' }, el('h2', { text: title }), el('p', { class: 'sub', text: text }), el('button', { class: 'btn' + (id === 'w-part' ? '' : ' ghost'), type: 'button', id: id, onclick: fn }, btn)); }
    return [APP.header('Wearable Assessment and Tracking for Clinical flare prediction at Home in Rheumatoid Arthritis'), serverNote(),
      card('w-part', 'Participant', 'You are taking part in the study. Register with your email ID, or sign in.', 'Register or sign in', function () { go('signin', { role: 'participant' }); }),
      card('w-admin', 'Study team', 'Doctors of the study team. A new account works after the study owner approves it.', 'Study team sign-in', function () { go('signin', { role: 'admin' }); }),
      card('w-demo', 'Demonstration', 'Try the app on this phone only, with a PIN you set. Nothing is sent to the study server.', 'Open the demonstration version', function () { go('standalone'); }),
      el('p', { class: 'sub', text: 'Version ' + WR.VERSION + '. Research prototype. Not a medical device. It gives no advice on treatment.' })];
  }
  function vSignin(arg) {
    var role = (arg && arg.role) || 'participant', busy = false;
    var email = el('input', { type: 'text', id: 'si-email', inputmode: 'email', autocomplete: 'username', autocapitalize: 'none', placeholder: 'name@example.com' });
    var pass = el('input', { type: 'password', id: 'si-pass', autocomplete: 'current-password', placeholder: 'At least 6 characters' });
    var agree = el('input', { type: 'checkbox', id: 'si-agree', style: 'width:24px;height:24px;flex:none' });
    function okToGo() { if (role === 'participant' && !agree.checked) { toast('Tick the box to agree first'); return false; } if (!hot()) { toast('The study server is not connected yet'); return false; } return !busy; }
    function run(p) { busy = true; setIntent(role); p.then(function (u) { busy = false; if (u) { C.user = u; return route(role); } }, function (e) { busy = false; toast(nice(e)); }); }
    function creds() { var e = email.value.trim().toLowerCase(), p = pass.value; if (!e || !p) { toast('Enter the email ID and the password'); return null; } return [e, p]; }
    return [APP.header(role === 'admin' ? 'Study team sign-in' : 'Participant', function () { go(APP.S && APP.S.cloud ? 'account' : 'welcome'); }), serverNote(),
      role === 'participant' ? el('label', { class: 'card', style: 'flex-direction:row;align-items:flex-start;gap:12px' }, agree,
        el('span', { text: 'I agree that my email ID, what I enter in this app and the photographs of my hands are stored on the study server and are seen by the study team.' })) : null,
      el('div', { class: 'card' }, el('h2', { text: 'With a Google account' }),
        el('button', { class: 'btn', type: 'button', id: 'si-google', onclick: function () { if (okToGo()) run(B().signInGoogle()); } }, 'Continue with Google')),
      el('div', { class: 'card' }, el('h2', { text: 'With an email ID and a password' }),
        el('label', { class: 'f' }, 'Email ID', email), el('label', { class: 'f' }, 'Password', pass),
        el('div', { class: 'rowgap' },
          el('button', { class: 'btn', type: 'button', id: 'si-in', onclick: function () { var c = creds(); if (c && okToGo()) run(B().signIn(c[0], c[1])); } }, 'Sign in'),
          el('button', { class: 'btn ghost', type: 'button', id: 'si-up', onclick: function () { var c = creds(); if (c && okToGo()) run(B().signUp(c[0], c[1])); } }, 'Create account')),
        el('button', { class: 'link', type: 'button', id: 'si-reset', onclick: function () {
          var e = email.value.trim().toLowerCase(); if (!e) { toast('Enter the email ID first'); return; } if (!hot()) return;
          B().resetPassword(e).then(function () { ask('Check your email', 'If ' + e + ' has an account, a link to set a new password has been sent to it.'); }, function (er) { toast(nice(er)); });
        } }, 'Forgot the password'))];
  }
  function signOutBtn() { return el('button', { class: 'btn ghost', type: 'button', id: 'btnSignOut', onclick: function () { B().signOut().then(function () { C.me = null; C.owner = false; C.users = null; go('welcome'); }); } }, 'Sign out'); }
  function vWaitP() {
    return [APP.header('Participant'), el('div', { class: 'card' }, el('h2', { text: 'You are registered' }),
      el('p', { text: 'Email ID: ' + ((C.user || {}).email || '') }),
      el('p', { class: 'sub', text: 'The study team will now enrol you. After that, tap the button below.' }),
      el('button', { class: 'btn', type: 'button', id: 'p-check', onclick: function () { route('participant'); } }, 'Check again'), signOutBtn())];
  }
  function vWaitA() {
    var me = C.me || {}, u = C.user || {};
    return [APP.header('Study team'), el('div', { class: 'card' }, el('h2', { text: me.status === 'rejected' ? 'This account was not approved' : 'Waiting for approval' }),
      el('p', { text: 'Email ID: ' + (u.email || '') }),
      el('p', { class: 'sub', text: me.status === 'rejected' ? 'Contact the study owner.' : 'The study owner has to approve this account. After that, tap the button below.' }),
      u.emailVerified ? null : el('div', { class: 'note', text: 'Open the link sent to your email ID to confirm it. Without this the account cannot be used.' }),
      u.emailVerified ? null : el('button', { class: 'link', type: 'button', onclick: function () { B().sendVerification().then(function () { toast('Email sent again'); }, function (e) { toast(nice(e)); }); } }, 'Send the email again'),
      el('button', { class: 'btn', type: 'button', id: 'a-check', onclick: function () { B().reloadUser().then(function (x) { if (x) C.user = x; return route('admin'); }, function (e) { toast(nice(e)); }); } }, 'Check again'), signOutBtn())];
  }

  /* ------------------------------------------------------------ study team dashboard */
  function loadUsers() {
    return withTimeout(Promise.all([B().list('users'), B().get('config/study')])).then(function (r) {
      C.users = r[0].map(function (x) { var d = x.data; d.uid = x.id; return d; }); C.patientOpen = !!(r[1] && r[1].patientEnrolment);
    });
  }
  function nextId(kind) {
    var pre = kind === 'patient' ? 'WR-' : 'V-', n = 0;
    (C.users || []).forEach(function (u) { var m = new RegExp('^' + pre + '(\\d+)$').exec(u.studyId || ''); if (m) n = Math.max(n, +m[1]); });
    return pre + ('00' + (n + 1)).slice(-3);
  }
  function vAdmin() {
    var u = C.user || {};
    if (!u.emailVerified) return vWaitA();
    if (!C.users) { loadUsers().then(rerender, function (e) { C.users = []; C.lastError = nice(e); rerender(); }); return [APP.header('Study team'), el('div', { class: 'note', text: 'Loading the list from the study server.' })]; }
    var admins = C.users.filter(function (x) { return x.role === 'admin'; }), parts = C.users.filter(function (x) { return x.role === 'participant'; });
    var waiting = admins.filter(function (x) { return x.status === 'pending'; }), reg = parts.filter(function (x) { return x.status !== 'enrolled'; }), enr = parts.filter(function (x) { return x.status === 'enrolled'; });
    function setAdmin(x, status) { B().update('users/' + x.uid, { status: status, decidedAt: Date.now() }).then(function () { x.status = status; toast(status === 'approved' ? 'Approved' : 'Not approved'); rerender(); }, function (e) { toast(nice(e)); }); }
    var out = [APP.header('Study team'), C.lastError ? el('div', { class: 'banner', text: C.lastError }) : null,
      el('div', { class: 'card' }, el('div', { class: 'row' }, el('h3', { text: u.email }), el('span', { class: 'pill ' + (C.owner ? 'warn' : 'good'), text: C.owner ? 'Study owner' : 'Admin' })),
        el('div', { class: 'rowgap' }, el('button', { class: 'btn ghost small', type: 'button', id: 'ad-refresh', onclick: function () { C.users = null; C.lastError = ''; rerender(); } }, 'Refresh'), signOutBtn()))];
    /* Two tabs for every member of the study team: accounts and enrolment, and the data of the participants. */
    var tab = C.tab === 'data' ? 'data' : 'accounts';
    function tabBtn(id, key, label) { return el('button', { class: 'btn' + (tab === key ? '' : ' ghost'), type: 'button', id: id, 'aria-pressed': tab === key ? 'true' : 'false', onclick: function () { C.tab = key; rerender(); } }, label); }
    out.push(el('div', { class: 'rowgap', id: 'ad-tabs' },
      tabBtn('tab-accounts', 'accounts', 'Accounts' + (reg.length + (C.owner ? waiting.length : 0) ? ' (' + (reg.length + (C.owner ? waiting.length : 0)) + ' waiting)' : '')),
      tabBtn('tab-data', 'data', 'Patient data' + (enr.length ? ' (' + enr.length + ')' : ''))));
    if (C.owner && tab === 'accounts') {
      out.push(el('div', { class: 'card', id: 'ad-owner' }, el('h2', { text: 'Admins waiting for your approval' }),
        waiting.length ? waiting.map(function (x) {
          return el('div', { class: 'stack', style: 'gap:6px;border-top:1px solid var(--line);padding-top:10px' }, el('div', { style: 'font-weight:700;word-break:break-all', text: x.email }),
            el('div', { class: 'rowgap' }, el('button', { class: 'btn small', type: 'button', 'data-approve': x.email, onclick: function () { setAdmin(x, 'approved'); } }, 'Approve'),
              el('button', { class: 'btn danger small', type: 'button', 'data-reject': x.email, onclick: function () { setAdmin(x, 'rejected'); } }, 'Do not approve')));
        }) : el('p', { class: 'sub', text: 'None.' }),
        el('p', { class: 'sub', text: 'Approved admins: ' + (admins.filter(function (x) { return x.status === 'approved'; }).map(function (x) { return x.email; }).join(', ') || 'none') })));
      out.push(el('div', { class: 'card' }, el('div', { class: 'row' }, el('h2', { text: 'Enrolment of patients' }), el('span', { class: 'pill ' + (C.patientOpen ? 'good' : 'warn'), id: 'ad-lock', text: C.patientOpen ? 'Open' : 'Locked' })),
        el('p', { class: 'sub', text: 'Keep this locked until the Institutional Ethics Committee has cleared the study. Volunteers can be enrolled while it is locked.' }),
        el('button', { class: 'btn ghost', type: 'button', id: 'ad-lockBtn', onclick: function () {
          var open = !C.patientOpen;
          ask(open ? 'Open enrolment of patients?' : 'Lock enrolment of patients?', open ? 'Do this only after written clearance by the Institutional Ethics Committee.' : 'Admins will again be able to enrol volunteers only.', [['Go back', false, 'ghost'], [open ? 'IEC clearance is in hand. Open' : 'Lock', true, '']]).then(function (y) {
            if (!y) return; B().set('config/study', { patientEnrolment: open, changedBy: u.email, changedAt: Date.now() }).then(function () { C.patientOpen = open; rerender(); }, function (e) { toast(nice(e)); });
          });
        } }, C.patientOpen ? 'Lock it' : 'Open it')));
    }
    if (tab === 'accounts') out.push(el('div', { class: 'card', id: 'ad-reg' }, el('h2', { text: 'Registered, not yet enrolled' }),
      reg.length ? reg.map(function (x) { return el('div', { class: 'row', style: 'border-top:1px solid var(--line);padding-top:10px' }, el('span', { style: 'word-break:break-all', text: x.email }), el('button', { class: 'btn small', type: 'button', 'data-enrol': x.email, onclick: function () { go('admin-enrol', x); } }, 'Enrol')); }) : el('p', { class: 'sub', text: 'None.' })));
    if (tab === 'data') {
      var XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      var readOne = function (x) { return loadAll(x.uid, true).then(function (d) { var N = WR.stateFromDocs(d, emptyState()); N.cloud = { kind: (d.root || {}).kind }; return N; }); };
      var busy = function (e, on) { e.target.disabled = on; };
      out.push(el('div', { class: 'card', id: 'ad-all' }, el('h2', { text: 'All participants' }),
        el('p', { class: 'sub', text: 'One Excel workbook with every enrolled participant: profile, daily and weekly entries, clinic visits, task sessions, band read-outs and the correlations. The file goes to the Downloads folder of this device.' }),
        enr.length ? el('button', { class: 'btn', type: 'button', id: 'ad-pool', onclick: function (e) {
          busy(e, true); toast('Reading all participants from the server');
          Promise.all(enr.map(readOne)).then(function (states) {
            states = states.filter(function (st) { return st.profile && st.profile.enrolDate; });
            APP.saveFile('WATCH-RA_all_participants_' + APP.today() + '.xlsx', APP._buildWorkbook(states, APP.today()), XLSX); busy(e, false);
          }, function (er) { busy(e, false); toast(nice(er)); });
        } }, 'Download the Excel workbook of all participants') : el('p', { class: 'sub', text: 'No participant is enrolled yet. Enrol one under "Accounts".' }),
        enr.length ? el('button', { class: 'btn ghost', type: 'button', id: 'ad-photos', onclick: function (e) {
          busy(e, true); toast('Reading the hand photographs from the server');
          var files = [], p = Promise.resolve();
          enr.forEach(function (x) { p = p.then(function () { return serverPhotos(x.uid); }).then(function (ph) { Object.keys(ph).sort().forEach(function (k) { files.push({ name: x.studyId + '_' + k + '.jpg', data: APP._dataUrlBytes(ph[k]) }); }); }); });
          p.then(function () {
            busy(e, false); if (!files.length) { toast('No hand photographs on the server yet'); return; }
            APP.saveFile('WATCH-RA_hand_photos_' + APP.today() + '.zip', WR.zipStore(files), 'application/zip');
          }, function (er) { busy(e, false); toast(nice(er)); });
        } }, 'Download the hand photographs of all participants') : null));
      out.push(el('div', { class: 'card', id: 'ad-enr' }, el('h2', { text: 'Each participant' }),
        el('p', { class: 'sub', text: '"Excel" downloads the workbook of that participant. "Open" shows the record: completeness, clinic visits, band data, charts and the hand photographs.' }),
        enr.length ? enr.slice().sort(function (a, b) { return (a.studyId || '') < (b.studyId || '') ? -1 : 1; }).map(function (x) {
          return el('div', { class: 'stack', style: 'gap:8px;border-top:1px solid var(--line);padding-top:10px' },
            el('div', null, el('div', { style: 'font-weight:700', text: x.studyId + (x.kind === 'volunteer' ? ' (volunteer)' : '') }), el('div', { class: 'sub', style: 'overflow-wrap:anywhere', text: x.email + (x.enrolledAt ? ' \u00B7 enrolled ' + APP.fmtDate(WR.ymd(new Date(x.enrolledAt))) : '') })),
            el('div', { class: 'rowgap' },
              el('button', { class: 'btn small', type: 'button', 'data-open': x.studyId, onclick: function (e) { busy(e, true); openParticipant(x.uid, x.email); } }, 'Open'),
              el('button', { class: 'btn ghost small', type: 'button', 'data-xlsx': x.studyId, onclick: function (e) {
                busy(e, true); readOne(x).then(function (st) { APP.saveFile('WATCH-RA_' + x.studyId + '_' + APP.today() + '.xlsx', APP._buildWorkbook([st], APP.today()), XLSX); busy(e, false); }, function (er) { busy(e, false); toast(nice(er)); });
              } }, 'Excel')));
        }) : el('p', { class: 'sub', text: 'None.' })));
    }
    return out;
  }
  function vEnrol(x) {
    var kind = 'volunteer', id = el('input', { type: 'text', id: 'en-id', value: nextId('volunteer'), autocomplete: 'off' });
    return [APP.header('Enrol', function () { go('admin'); }),
      el('div', { class: 'card' }, el('p', { text: 'Account: ' + x.email }),
        el('p', { class: 'q', text: 'Who is this?' }),
        APP.choice([['Volunteer (testing the app)', 'volunteer'], ['Patient' + (C.patientOpen ? '' : ' (locked until IEC clearance)'), 'patient']], kind, function (v) { kind = v; id.value = nextId(v); }, 'en-kind', true),
        el('label', { class: 'f' }, 'Study ID', el('small', { text: 'A code only. Volunteers V-001 onwards, patients WR-001 onwards.' }), id),
        el('button', { class: 'btn', type: 'button', id: 'en-go', onclick: function () {
          var sid = id.value.trim(); if (!sid) { toast('Enter the study ID'); return; }
          if (kind === 'patient' && !C.patientOpen) { ask('Locked', 'Patients cannot be enrolled until the study owner opens enrolment after IEC clearance.'); return; }
          if ((C.users || []).some(function (y) { return y.studyId === sid; })) { toast('This study ID is already in use'); return; }
          var N = emptyState(); N.profile = { studyId: sid }; N.settings.clientId = deviceClientId(); N.cloud = { uid: x.uid, email: x.email, role: 'remote', kind: kind, sync: {} };
          APP.remote = { uid: x.uid, email: x.email }; APP.S = N; go('inv-profile', { first: true });
        } }, 'Continue to the profile'))];
  }
  function vAccount() {
    var S = APP.S, c = S.cloud, n = pendingCount(), signedIn = hot() && C.user && C.user.uid === c.uid;
    return [APP.header('Account', function () { go('home'); }), serverNote(),
      el('div', { class: 'card' }, el('h3', { text: c.email }), el('p', { text: 'Study ID: ' + (c.studyId || (S.profile || {}).studyId || '') + (c.kind === 'volunteer' ? ' (volunteer)' : '') }),
        el('p', { id: 'ac-status', text: n ? n + ' item' + (n === 1 ? '' : 's') + ' not yet sent to the study server.' : 'Everything on this phone, hand photographs included, has been sent to the study server.' }),
        c.lastPush ? el('p', { class: 'sub', text: 'Last sent: ' + new Date(c.lastPush).toLocaleString() }) : null,
        C.lastError ? el('div', { class: 'banner', text: C.lastError }) : null,
        signedIn ? el('button', { class: 'btn', type: 'button', id: 'ac-send', disabled: !n, onclick: function () { pushOwn().then(function (k) { toast(k ? 'Sent' : (C.lastError || 'Nothing to send')); }); } }, 'Send now')
          : el('button', { class: 'btn', type: 'button', id: 'ac-signin', onclick: function () { go('signin', { role: 'participant' }); } }, 'Sign in again to send data'),
        el('button', { class: 'btn ghost', type: 'button', onclick: function () { go('inv-calib', { first: true }); } }, 'Set the screen size again'),
        el('button', { class: 'btn danger', type: 'button', id: 'ac-out', onclick: function () {
          if (pendingCount()) { ask('Not yet sent', 'Some entries or photographs on this phone have not reached the study server. Connect to the internet and tap "Send now" first.'); return; }
          ask('Sign out?', 'Your entries and hand photographs are safe on the study server. This phone will be cleared.', [['Go back', false, 'ghost'], ['Sign out and clear this phone', true, 'danger']]).then(function (y) {
            if (!y) return; (hot() ? B().signOut() : Promise.resolve()).then(function () { try { localStorage.removeItem('watchra.v1'); } catch (e) { /* nothing stored */ } return APP.photoClear(); }).then(function () { APP.S = null; C.me = null; go('welcome'); });
          });
        } }, 'Sign out'))];
  }
  /* A line for the participant's home screen. */
  APP.cloudHomeNote = function () {
    var S = APP.S; if (!S || !S.cloud || S.cloud.role !== 'participant') return null;
    var n = pendingCount(), signedIn = hot() && C.user && C.user.uid === S.cloud.uid;
    if (C.state === 'ready' && !signedIn) return el('div', { class: 'banner', id: 'syncNote', text: 'Signed out. Open "Account" and sign in again so that your entries reach the study team.' });
    return el('p', { class: 'sub', id: 'syncNote', text: n ? n + ' item' + (n === 1 ? '' : 's') + ' waiting to be sent to the study server.' : 'All entries are with the study server.' });
  };

  APP.views.standalone = APP.views.welcome; APP.views.welcome = vWelcome; APP.views.signin = vSignin; APP.views['p-wait'] = vWaitP; APP.views['a-wait'] = vWaitA;
  APP.views.admin = vAdmin; APP.views['admin-enrol'] = vEnrol; APP.views.account = vAccount;
  APP._cloud = { route: route, pushOwn: pushOwn, pending: pending, pendingPhotos: pendingPhotos, pendingCount: pendingCount, pullRoot: pullRoot };
})();
