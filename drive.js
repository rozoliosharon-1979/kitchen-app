// Google Drive adapter. The user signs in with their own Google account; the app keeps one file
// in that user's Drive ("תכנון מטבח - נתונים.json"). Scope drive.file: the app can only see files it created.
const FILE_NAME = 'תכנון מטבח - נתונים.json';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';

let gisLoading = null;
export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return gisLoading ||= new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = ok; s.onerror = () => { gisLoading = null; bad(new Error('network')); };
    document.head.append(s);
  });
}

// saved: {token, expires} kept by the shell so a reopen within the hour needs no Google window
export function createDrive(clientId, hint, saved, onToken) {
  let token = saved?.token || null, expires = saved?.expires || 0, fileId = null, client = null, pending = null;

  async function getToken(interactive) {
    if (token && Date.now() < expires - 60000) return token;
    await loadGis();
    client ||= google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: SCOPE, callback: () => {} });
    return new Promise((ok, bad) => {
      client.callback = r => {
        if (r.error) return bad(new Error(r.error));
        token = r.access_token; expires = Date.now() + (r.expires_in || 3600) * 1000; onToken?.({ token, expires }); ok(token);
      };
      client.error_callback = e => bad(new Error(e?.type || 'popup'));
      // silent renew when possible; a window opens only the first time or when Google asks again
      client.requestAccessToken({ prompt: interactive ? 'consent' : '', login_hint: hint || undefined });
    });
  }

  async function call(url, opt = {}, interactive = false) {
    const t = await getToken(interactive);
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401) { token = null; onToken?.(null); throw new Error('auth'); }
    if (!r.ok) throw new Error('http ' + r.status);
    return r;
  }

  async function findFile() {
    if (fileId) return fileId;
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const j = await (await call(`${API}/files?q=${q}&spaces=drive&orderBy=modifiedTime desc&fields=files(id)`)).json();
    return fileId = j.files?.[0]?.id || null;
  }

  return {
    // interactive=true only from a button press (opens Google's window)
    async connect(interactive) {
      await getToken(interactive);
      const j = await (await call(`${API}/about?fields=user(emailAddress)`)).json();
      hint = j.user?.emailAddress || hint;
      return { email: hint };
    },
    disconnect() {
      if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
      token = null; fileId = null; onToken?.(null);
    },
    async get() {
      const id = await findFile();
      if (!id) return null;
      return (await call(`${API}/files/${id}?alt=media`)).json();
    },
    async put(obj) {
      // one write at a time
      const run = async () => {
        const body = JSON.stringify(obj);
        const id = await findFile();
        if (id) {
          await call(`${UP}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
        } else {
          const b = 'kitchenapp' + Math.random().toString(36).slice(2);
          const meta = JSON.stringify({ name: FILE_NAME, mimeType: 'application/json' });
          const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
          const j = await (await call(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: multi })).json();
          fileId = j.id;
        }
      };
      pending = (pending || Promise.resolve()).catch(() => {}).then(run);
      return pending;
    },
  };
}
