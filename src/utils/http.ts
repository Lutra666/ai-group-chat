export function getAdminToken(): string {
  try { return sessionStorage.getItem('nexus:adminToken') || ''; } catch { return ''; }
}

export function setAdminToken(token: string) {
  try { if (token) sessionStorage.setItem('nexus:adminToken', token); } catch {}
}

let unlockHandler: (() => Promise<string | null>) | null = null;

export function setAdminUnlockHandler(fn: (() => Promise<string | null>) | null) {
  unlockHandler = fn;
}

export function hasAdminUnlockHandler(): boolean {
  return unlockHandler !== null;
}

async function doFetch(url: string, init: RequestInit, retried: boolean): Promise<Response> {
  const token = getAdminToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('X-Admin-Token')) headers.set('X-Admin-Token', token);
  const res = await fetch(url, { ...init, headers });

  if (res.status === 403 && !retried && unlockHandler) {
    const data = await res.clone().json().catch(() => null);
    if (String(data?.error || '').includes('管理权限')) {
      const newToken = await unlockHandler();
      if (newToken && typeof newToken === 'string') {
        setAdminToken(newToken);
        const retryHeaders = new Headers(init.headers || {});
        retryHeaders.set('X-Admin-Token', newToken);
        return doFetch(url, { ...init, headers: retryHeaders }, true);
      }
    }
  }
  return res;
}

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return doFetch(url, init, false);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
