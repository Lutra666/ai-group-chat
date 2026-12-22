export type ParsedInvite =
  | { ok: true; code: string; origin: string | null }
  | { ok: false; error: string };

const CODE_RE = /^[A-Za-z0-9-]{4,32}$/;
const INVALID_MSG = '邀请码格式不正确（示例：NX-888888 或邀请链接）';

function normalizeCode(raw: string): string {
  const compact = raw.replace(/\s+/g, '');
  if (/^nx-/i.test(compact)) return 'NX-' + compact.slice(3).toUpperCase();
  return compact.toUpperCase();
}

export function parseInviteInput(input: string): ParsedInvite {
  const trimmed = (input || '').trim();
  if (!trimmed) return { ok: false, error: '请输入邀请码或邀请链接' };

  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return { ok: false, error: '邀请链接格式不正确，请检查链接是否完整' };
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const fromQuery = url.searchParams.get('invite');
    const lastSeg = segments.length ? segments[segments.length - 1] : '';
    const raw = (fromQuery || (lastSeg.toLowerCase() === 'join' ? '' : lastSeg) || '').trim();
    if (!raw || !CODE_RE.test(raw)) {
      return { ok: false, error: INVALID_MSG };
    }
    return { ok: true, code: normalizeCode(raw), origin: url.origin };
  }

  const code = normalizeCode(trimmed);
  if (!CODE_RE.test(code)) return { ok: false, error: INVALID_MSG };
  return { ok: true, code, origin: null };
}
