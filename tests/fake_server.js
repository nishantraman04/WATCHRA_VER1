// Stand-in study server for tests/cloud_test.js: accounts, documents, and a JavaScript copy of firestore.rules.
// It is a test aid. It does not prove the real rules; those are checked on the real project (see README.md).
const OWNER = 'owner@example.com';
module.exports = function makeServer() {
  const accounts = {}, docs = {}, mail = [], log = []; let offline = false;
  const seg = p => p.split('/');
  function allowed(op, auth, path, next, prev) {
    const s = seg(path), signedIn = !!auth, verified = signedIn && auth.verified;
    const isSelf = uid => signedIn && auth.uid === uid, isOwner = verified && auth.email === OWNER;
    const mine = signedIn ? docs['users/' + auth.uid] : null;
    const isAdmin = isOwner || (verified && !!mine && mine.role === 'admin' && mine.status === 'approved');
    const patientsOpen = () => !!docs['config/study'] && docs['config/study'].patientEnrolment === true;
    const kindOk = d => d.kind === 'volunteer' || (d.kind === 'patient' && patientsOpen());
    const read = op === 'get' || op === 'list', hasOnly = (keys, ok) => keys.every(k => ok.includes(k));
    const changed = () => [...new Set([...Object.keys(next || {}), ...Object.keys(prev || {})])].filter(k => JSON.stringify((next || {})[k]) !== JSON.stringify((prev || {})[k]));
    if (s[0] === 'users' && s.length === 2) {
      const uid = s[1];
      if (op === 'list') return isAdmin;                       // a list is allowed only when every document would be
      if (read) return isSelf(uid) || isAdmin;
      if (op === 'create') return isSelf(uid) && hasOnly(Object.keys(next), ['email', 'name', 'role', 'status', 'createdAt']) && next.email === auth.email
        && ((next.role === 'participant' && next.status === 'registered') || (next.role === 'admin' && next.status === 'pending'));
      if (op === 'update') return isOwner || (isAdmin && prev.role === 'participant' && hasOnly(changed(), ['status', 'studyId', 'kind', 'enrolledBy', 'enrolledAt']) && next.status === 'enrolled' && kindOk(next));
      if (op === 'delete') return isOwner;
    }
    if (s[0] === 'config' && s.length === 2) return read ? signedIn : isOwner;
    if (s[0] === 'ownerProbe' && s.length === 2) return read ? isOwner : false;
    if (s[0] === 'participants') {
      const uid = s[1], enrolled = !!docs['participants/' + uid];
      if (s.length === 2) { if (op === 'list') return isAdmin; if (read) return isSelf(uid) || isAdmin; if (op === 'delete') return isOwner; if (op === 'update') return isAdmin && (next.kind === prev.kind || kindOk(next)); return isAdmin && kindOk(next); }
      if (s.length === 4 && ['own', 'days', 'weekly', 'photos'].includes(s[2])) return read ? (isSelf(uid) || isAdmin) : (isSelf(uid) && enrolled);
      if (s.length === 4 && ['visits', 'band'].includes(s[2])) return isAdmin;
    }
    return false;
  }
  function write(auth, path, data, mode) {
    const prev = docs[path], next = mode === 'set' ? data : Object.assign({}, prev || {}, data);
    if (mode === 'update' && !prev) return 'not-found';
    if (!allowed(prev ? 'update' : 'create', auth, path, next, prev)) return 'permission-denied';
    docs[path] = JSON.parse(JSON.stringify(next)); return null;
  }
  async function handle(op, b) {
    log.push(op + ' ' + (b.path || b.email || ''));
    if (offline && !['account'].includes(op)) { await new Promise(r => setTimeout(r, 50)); return { error: 'unavailable' }; }
    if (op === 'signUp') { if (accounts[b.email]) return { error: 'auth/email-already-in-use' }; accounts[b.email] = { uid: 'u_' + Object.keys(accounts).length + '_' + b.email.split('@')[0], email: b.email, password: b.password, emailVerified: false }; return { user: accounts[b.email] }; }
    if (op === 'signIn') { const a = accounts[b.email]; if (!a || a.password !== b.password) return { error: 'auth/invalid-credential' }; return { user: a }; }
    if (op === 'account') return accounts[b.email] || { emailVerified: true };
    if (op === 'mail') { mail.push(b); return {}; }
    if (op === 'get') { if (!allowed('get', b.auth, b.path)) return { error: 'permission-denied' }; return { exists: b.path in docs, data: docs[b.path] ? JSON.parse(JSON.stringify(docs[b.path])) : undefined }; }
    if (op === 'list') {
      const pre = b.path + '/', n = seg(b.path).length + 1, hits = Object.keys(docs).filter(k => k.startsWith(pre) && seg(k).length === n);
      const probe = b.path + '/__any__';
      if (!allowed('list', b.auth, probe) && !(seg(b.path).length === 3 && allowed('get', b.auth, probe))) return { error: 'permission-denied' };
      return { docs: hits.map(k => ({ id: seg(k).pop(), data: JSON.parse(JSON.stringify(docs[k])) })) };
    }
    if (op === 'set') { const e = write(b.auth, b.path, b.merge ? Object.assign({}, docs[b.path] || {}, b.data) : b.data, 'set'); return e ? { error: e } : {}; }
    if (op === 'update') { const e = write(b.auth, b.path, b.data, 'update'); return e ? { error: e } : {}; }
    if (op === 'delete') { if (!allowed('delete', b.auth, b.path, null, docs[b.path])) return { error: 'permission-denied' }; delete docs[b.path]; return {}; }
    if (op === 'batch') {  // all or nothing
      for (const w of b.writes) if (!allowed(docs[w.path] ? 'update' : 'create', b.auth, w.path, w.data, docs[w.path])) return { error: 'permission-denied' };
      b.writes.forEach(w => { docs[w.path] = JSON.parse(JSON.stringify(w.data)); }); return {};
    }
    return { error: 'unknown-op' };
  }
  return { handle, docs, accounts, mail, log, setOffline(v) { offline = v; }, verify(email) { accounts[email].emailVerified = true; } };
};
