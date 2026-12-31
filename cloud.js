/* WATCH-RA study server link (Google Firebase: sign-in and Firestore database).
   This file is the only place that talks to Firebase. It offers a small set of calls as window.WRB,
   which sync.js uses. The app still opens and works on the phone when this file cannot load. */
/* Not 12.17.x: in those releases sign-in with the Google window fails on a phone with "Database is closing/hidden"
   (firebase-js-sdk issue 10264). */
const VERSION = '12.19.0';
const BASE = 'https://www.gstatic.com/firebasejs/' + VERSION + '/';
/* Public identifiers of the Firebase project. They are not secrets: access is decided by the server rules. */
const firebaseConfig = {
  apiKey: 'AIzaSyCEBuq2NYvh6xLBwHZ2Fex_7sZDKh0wLWk',
  authDomain: 'watch-ra.firebaseapp.com',
  projectId: 'watch-ra',
  storageBucket: 'watch-ra.firebasestorage.app',
  messagingSenderId: '180604453930',
  appId: '1:180604453930:web:e5ec0b6f1ded85f608ef53'
};

function fail(e) { window.WRB_ERROR = (e && e.message) || String(e); window.dispatchEvent(new Event('wrb-failed')); }

async function load() {
  const [appM, authM, fsM] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js')]);
  const app = appM.initializeApp(firebaseConfig), auth = authM.getAuth(app), db = fsM.getFirestore(app);
  const plain = u => u ? { uid: u.uid, email: u.email || '', emailVerified: !!u.emailVerified, name: u.displayName || '' } : null;
  const ref = path => fsM.doc(db, path);
  let listeners = [], known = false, current = null;
  authM.onAuthStateChanged(auth, u => { known = true; current = plain(u); listeners.forEach(f => { try { f(current); } catch (e) { /* one listener must not stop the others */ } }); });

  window.WRB = {
    /* cb(user or null) is called now if the sign-in state is known, and on every later change */
    onAuth(cb) { listeners.push(cb); if (known) cb(current); },
    user() { return current; },
    async signInGoogle() {
      const provider = new authM.GoogleAuthProvider();
      try { return plain((await authM.signInWithPopup(auth, provider)).user); }
      catch (e) {
        if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) { await authM.signInWithRedirect(auth, provider); return null; }
        throw e;
      }
    },
    async signUp(email, password) { const c = await authM.createUserWithEmailAndPassword(auth, email, password); try { await authM.sendEmailVerification(c.user); } catch (e) { /* can be sent again */ } return plain(c.user); },
    async signIn(email, password) { return plain((await authM.signInWithEmailAndPassword(auth, email, password)).user); },
    resetPassword(email) { return authM.sendPasswordResetEmail(auth, email); },
    async sendVerification() { if (auth.currentUser) await authM.sendEmailVerification(auth.currentUser); },
    /* after the person has opened the verification link: fetch the new state and a fresh token */
    async reloadUser() { if (!auth.currentUser) return null; await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); current = plain(auth.currentUser); return current; },
    signOut() { return authM.signOut(auth); },

    async get(path) { const s = await fsM.getDoc(ref(path)); return s.exists() ? s.data() : null; },
    set(path, data, merge) { return fsM.setDoc(ref(path), data, merge ? { merge: true } : {}); },
    update(path, data) { return fsM.updateDoc(ref(path), data); },
    del(path) { return fsM.deleteDoc(ref(path)); },
    async list(collectionPath) { const q = await fsM.getDocs(fsM.collection(db, collectionPath)); const out = []; q.forEach(d => out.push({ id: d.id, data: d.data() })); return out; },
    /* writes = [{path, data}]; sent in groups, each group all or nothing. The groups are small because the
       server rules look up one or more documents for every write, and Firestore allows about 20 such look-ups in one group. */
    async batch(writes) {
      for (let i = 0; i < writes.length; i += 5) {
        const b = fsM.writeBatch(db);
        writes.slice(i, i + 5).forEach(w => b.set(ref(w.path), w.data));
        await b.commit();
      }
    }
  };
  window.dispatchEvent(new Event('wrb-ready'));
}
load().catch(fail);
