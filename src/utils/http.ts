export function getAdminToken(): string {
  try { return sessionStorage.getItem('nexus:adminToken') || ''; } catch { return ''; }
}

export function setAdminToken(token: string) {
  try { if (token) sessionStorage.setItem('nexus:adminToken', token); } catch {}
}

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getAdminToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('X-Admin-Token')) headers.set('X-Admin-Token', token);
  return fetch(url, { ...init, headers });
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
