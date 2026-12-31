// Stand-in for the Firebase sign-in module, used only by tests/cloud_test.js.
// The signed-in account is kept in this browser's localStorage; accounts live in the test's server (window.__fb).
const KEY = '__fakeAuth';
const state = { listeners: [], user: null };
function wrap(u) {
  if (!u) return null;
  return { uid: u.uid, email: u.email, emailVerified: !!u.emailVerified, displayName: u.displayName || '',
    async reload() { const n = await window.__fb('account', { email: this.email }); this.emailVerified = !!n.emailVerified; save(this); },
    async getIdToken() { return 'fake-token'; } };
}
function save(u) { if (u) localStorage.setItem(KEY, JSON.stringify({ uid: u.uid, email: u.email, emailVerified: u.emailVerified, displayName: u.displayName })); else localStorage.removeItem(KEY); }
function set(u) { state.user = wrap(u); save(state.user); window.__fakeUser = state.user; state.listeners.forEach(f => setTimeout(() => f(state.user), 0)); return state.user; }
function err(code) { const e = new Error('Firebase: Error (' + code + ').'); e.code = code; return e; }
export function getAuth() {
  const a = { get currentUser() { return state.user; } };
  try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); state.user = wrap(j); window.__fakeUser = state.user; } catch (e) { state.user = null; }
  return a;
}
export function onAuthStateChanged(auth, cb) { state.listeners.push(cb); setTimeout(() => cb(state.user), 0); }
export class GoogleAuthProvider {}
export async function signInWithPopup() {
  const email = window.__googleAs; if (!email) throw err('auth/popup-closed-by-user');
  return { user: set({ uid: 'g_' + email.replace(/[^a-z0-9]/gi, '_'), email, emailVerified: true, displayName: email.split('@')[0] }) };
}
export async function signInWithRedirect() { throw err('auth/operation-not-supported-in-this-environment'); }
export async function createUserWithEmailAndPassword(auth, email, password) {
  if (password.length < 6) throw err('auth/weak-password');
  const r = await window.__fb('signUp', { email, password }); if (r.error) throw err(r.error);
  return { user: set(r.user) };
}
export async function signInWithEmailAndPassword(auth, email, password) {
  const r = await window.__fb('signIn', { email, password }); if (r.error) throw err(r.error);
  return { user: set(r.user) };
}
export async function sendEmailVerification(user) { await window.__fb('mail', { email: user.email, kind: 'verify' }); }
export async function sendPasswordResetEmail(auth, email) { await window.__fb('mail', { email, kind: 'reset' }); }
export async function signOut() { set(null); }
