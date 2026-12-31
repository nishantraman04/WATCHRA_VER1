// Stand-in for the Firestore module, used only by tests/cloud_test.js. Every call goes to the test's server
// (window.__fb), which applies a JavaScript copy of firestore.rules. Like the real database, it refuses
// undefined values and lists inside lists.
function check(v, inArray, where) {
  if (v === undefined) throw new Error('Function setDoc() called with invalid data. Unsupported field value: undefined (' + where + ')');
  if (Array.isArray(v)) { if (inArray) throw new Error('Function setDoc() called with invalid data. Nested arrays are not supported (' + where + ')'); v.forEach((x, i) => check(x, true, where + '[' + i + ']')); }
  else if (v && typeof v === 'object') Object.keys(v).forEach(k => check(v[k], false, where + '.' + k));
}
function auth() { const u = window.__fakeUser; return u ? { uid: u.uid, email: u.email, verified: !!u.emailVerified } : null; }
async function call(op, body) {
  const r = await window.__fb(op, Object.assign({ auth: auth() }, body));
  if (r && r.error) { const e = new Error(r.error === 'permission-denied' ? 'Missing or insufficient permissions.' : r.error); e.code = r.error; throw e; }
  return r;
}
export function getFirestore() { return {}; }
export function doc(db, path) { if (path.split('/').length % 2) throw new Error('Invalid document reference: ' + path); return { path }; }
export function collection(db, path) { if (!(path.split('/').length % 2)) throw new Error('Invalid collection reference: ' + path); return { path }; }
export async function getDoc(ref) { const r = await call('get', { path: ref.path }); return { exists: () => r.exists, data: () => r.data }; }
export async function setDoc(ref, data, opts) { check(data, false, ref.path); await call('set', { path: ref.path, data, merge: !!(opts && opts.merge) }); }
export async function updateDoc(ref, data) { check(data, false, ref.path); await call('update', { path: ref.path, data }); }
export async function deleteDoc(ref) { await call('delete', { path: ref.path }); }
export async function getDocs(col) { const r = await call('list', { path: col.path }); return { forEach(f) { r.docs.forEach(d => f({ id: d.id, data: () => d.data })); } }; }
export function writeBatch() { const w = []; return { set(ref, data) { check(data, false, ref.path); w.push({ path: ref.path, data }); }, async commit() { await call('batch', { writes: w }); } }; }
