// Sign-in, license codes and the protected app code (Firebase). Used by the app shell and the admin page.
import * as fb from './vendor/firebase.js';

const CHUNK = 300000;                       // characters per stored piece (Firestore limit is 1 MB per document)
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I: easy to read aloud and type
let app, auth, db;

export const configured = () => !!window.FIREBASE_CONFIG;

export function init() {
  if (app) return { auth, db };
  app = fb.initializeApp(window.FIREBASE_CONFIG);
  auth = fb.getAuth(app);
  db = fb.getFirestore(app);
  if (window.FIREBASE_EMULATOR) {           // local testing only
    fb.connectAuthEmulator(auth, `http://${window.FIREBASE_EMULATOR}:9099`, { disableWarnings: true });
    fb.connectFirestoreEmulator(db, window.FIREBASE_EMULATOR, 8080);
  }
  return { auth, db };
}

export const onUser = cb => fb.onAuthStateChanged(auth, cb);
export async function signIn() {
  const p = new fb.GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  try { return (await fb.signInWithPopup(auth, p)).user; }
  catch (e) {
    if (/popup-blocked|operation-not-supported/.test(e.code || '')) { await fb.signInWithRedirect(auth, p); return null; }
    throw e;
  }
}
export const signOut = () => fb.signOut(auth);
export const isOwner = u => !!(u && window.OWNER_EMAIL && u.email && u.email.toLowerCase() === window.OWNER_EMAIL.toLowerCase());

// ---------- codes ----------
export function normalizeCode(s) {
  const c = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c;
}
export function newCode() {
  const r = crypto.getRandomValues(new Uint32Array(8));
  const s = Array.from(r, x => ALPHA[x % ALPHA.length]).join('');
  return s.slice(0, 4) + '-' + s.slice(4);
}
const ms = t => (t && t.toMillis ? t.toMillis() : t || null);
const plain = (id, d) => d && ({ ...d, code: id, expires: ms(d.expires), createdAt: ms(d.createdAt), claimedAt: ms(d.claimedAt), approvedAt: ms(d.approvedAt) });

// The signed-in user's license, or null
// Throws when there is no connection, so the caller can fall back to the last confirmed license.
export async function myLicense(uid) {
  if (!navigator.onLine) throw new Error('offline');
  const denied = e => { if (e && e.code === 'permission-denied') return null; throw e; };
  const u = await fb.getDoc(fb.doc(db, 'users', uid)).catch(denied);
  const code = u && u.exists() ? u.data().code : null;
  if (!code) return null;
  const l = await fb.getDoc(fb.doc(db, 'licenses', code)).catch(denied);   // deleted by the owner -> denied
  if (!l || !l.exists() || l.data().uid !== uid) return null;              // freed by the owner
  return plain(l.id, l.data());
}
export function watchLicense(code, cb) {
  return fb.onSnapshot(fb.doc(db, 'licenses', code), s => cb(s.exists() ? plain(s.id, s.data()) : null), () => {});
}
// A user types a code: it becomes theirs and waits for the owner's approval
export async function claim(rawCode, user) {
  const code = normalizeCode(rawCode);
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new Error('format');
  const ref = fb.doc(db, 'licenses', code);
  let s;
  try { s = await fb.getDoc(ref); } catch (e) { throw new Error('notfound'); }   // unknown or someone else's
  if (!s.exists()) throw new Error('notfound');
  const l = s.data();
  if (l.uid === user.uid) { await fb.setDoc(fb.doc(db, 'users', user.uid), { code, at: fb.serverTimestamp() }); return plain(code, l); }
  if (l.status !== 'new') throw new Error('used');
  const b = fb.writeBatch(db);
  b.update(ref, { status: 'pending', uid: user.uid, email: user.email, name: user.displayName || '', claimedAt: fb.serverTimestamp(), termsAt: fb.serverTimestamp() });
  b.set(fb.doc(db, 'users', user.uid), { code, at: fb.serverTimestamp() });
  await b.commit();
  return { ...plain(code, l), status: 'pending', uid: user.uid, email: user.email };
}
export const licenseOk = l => !!(l && l.status === 'active' && (l.expires == null || l.expires > Date.now()));

// ---------- the app's versions ----------
export async function listVersions(n = 10) {
  const q = fb.query(fb.collection(db, 'versions'), fb.orderBy('v', 'desc'), fb.limit(n));
  return (await fb.getDocs(q)).docs.map(d => { const x = d.data(); return { v: x.v, date: x.date, notes: x.notes || '', hash: x.hash, chunks: x.chunks }; });
}
export async function downloadVersion(meta) {
  const snap = await fb.getDocs(fb.collection(db, 'versions', String(meta.v), 'chunks'));
  const parts = snap.docs.map(d => [Number(d.id), d.data().d]).sort((a, b) => a[0] - b[0]);
  if (parts.length !== meta.chunks) throw new Error('incomplete');
  const html = parts.map(p => p[1]).join('');
  if (meta.hash && (await sha(html)) !== meta.hash) throw new Error('corrupt');
  return html;
}
export async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

// ---------- owner (admin page) ----------
export async function allLicenses() {
  const s = await fb.getDocs(fb.collection(db, 'licenses'));
  return s.docs.map(d => plain(d.id, d.data()));
}
export async function createCodes(n, note) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const code = newCode();
    await fb.setDoc(fb.doc(db, 'licenses', code), { status: 'new', note: note || '', createdAt: fb.serverTimestamp(), expires: null });
    out.push(code);
  }
  return out;
}
export const setLicense = (code, fields) => {
  const f = { ...fields };
  if ('expires' in f) f.expires = f.expires == null ? null : fb.Timestamp.fromMillis(f.expires);
  if (f.status === 'active' && !('approvedAt' in f)) f.approvedAt = fb.serverTimestamp();
  return fb.updateDoc(fb.doc(db, 'licenses', code), f);
};
export async function resetLicense(code, uid) {
  // Free the code so it can be given to someone else
  const b = fb.writeBatch(db);
  b.update(fb.doc(db, 'licenses', code), { status: 'new', uid: fb.deleteField(), email: fb.deleteField(), name: fb.deleteField(), claimedAt: fb.deleteField(), termsAt: fb.deleteField(), approvedAt: fb.deleteField(), expires: null });
  if (uid) b.delete(fb.doc(db, 'users', uid));
  await b.commit();
}
export async function deleteLicense(code, uid) {
  const b = fb.writeBatch(db);
  b.delete(fb.doc(db, 'licenses', code));
  if (uid) b.delete(fb.doc(db, 'users', uid));
  await b.commit();
}
export async function uploadVersion(v, html, notes, onProgress) {
  const n = Math.ceil(html.length / CHUNK);
  const old = await fb.getDocs(fb.collection(db, 'versions', String(v), 'chunks'));   // re-upload: drop leftover pieces
  for (const d of old.docs) if (Number(d.id) >= n) await fb.deleteDoc(d.ref);
  for (let i = 0; i < n; i++) {
    await fb.setDoc(fb.doc(db, 'versions', String(v), 'chunks', String(i)), { d: html.slice(i * CHUNK, (i + 1) * CHUNK) });
    onProgress && onProgress(i + 1, n);
  }
  // The version appears to users only after all its pieces are in
  await fb.setDoc(fb.doc(db, 'versions', String(v)), { v, date: new Date().toISOString().slice(0, 10), notes: notes || '', chunks: n, size: html.length, hash: await sha(html), at: fb.serverTimestamp() });
}
export async function deleteVersion(v, chunks) {
  const b = fb.writeBatch(db);
  b.delete(fb.doc(db, 'versions', String(v)));
  for (let i = 0; i < (chunks || 0) + 2; i++) b.delete(fb.doc(db, 'versions', String(v), 'chunks', String(i)));
  await b.commit();
}

// ---------- the user's own plans in the cloud (Firestore, readable only by that user) ----------
// Same shape as the Drive adapter in drive.js: connect / get / put / disconnect.
export function createCloud() {
  return {
    async connect(interactive) {
      if (!auth.currentUser) { if (!interactive) throw new Error('auth'); await signIn(); }
      if (!auth.currentUser) throw new Error('auth');
      return { email: auth.currentUser.email };
    },
    async get() {
      const uid = auth.currentUser?.uid; if (!uid) throw new Error('auth');
      const m = await fb.getDoc(fb.doc(db, 'userdata', uid));
      if (!m.exists()) return null;
      const meta = m.data();
      const snap = await fb.getDocs(fb.collection(db, 'userdata', uid, 'chunks'));
      const parts = snap.docs.map(d => [Number(d.id), d.data()]).filter(p => p[1].at === meta.at).sort((a, b) => a[0] - b[0]);
      if (parts.length !== meta.chunks) return { ...meta, data: null };   // being written right now; next sync gets it
      return { app: 'kitchen-app', v: 1, at: meta.at, device: meta.device, data: parts.map(p => p[1].d).join('') };
    },
    async put(obj) {
      const uid = auth.currentUser?.uid; if (!uid) throw new Error('auth');
      const n = Math.max(1, Math.ceil(obj.data.length / CHUNK));
      for (let i = 0; i < n; i++) await fb.setDoc(fb.doc(db, 'userdata', uid, 'chunks', String(i)), { d: obj.data.slice(i * CHUNK, (i + 1) * CHUNK), at: obj.at });
      await fb.setDoc(fb.doc(db, 'userdata', uid), { at: obj.at, device: obj.device, chunks: n, size: obj.data.length });
    },
    disconnect() {},
  };
}
