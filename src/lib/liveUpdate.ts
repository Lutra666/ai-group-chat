export interface BundleManifest {
  version: string;
  bundleId: string;
  checksum: string;
  size?: number;
  minShell?: string;
}

export interface LiveUpdateResult {
  status: 'up-to-date' | 'updated' | 'error';
  version?: string;
  bundleId?: string;
  message?: string;
}

export interface UpdateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LiveUpdateEnv {
  fetchFn?: typeof fetch;
  storage?: UpdateStorage | null;
  session?: UpdateStorage | null;
  reload?: () => void;
}

const BUNDLE_KEY = 'nexus_live_bundle_v1';
const NOTICE_KEY = 'nexus_live_notice_v1';
const RELOAD_GUARD_KEY = 'nexus_live_reload_guard_v1';

function defaultStorage(kind: 'local' | 'session'): UpdateStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export async function fetchBundleManifest(env: LiveUpdateEnv = {}): Promise<BundleManifest> {
  const fetchFn = env.fetchFn || globalThis.fetch;
  const res = await fetchFn('/api/app/bundle', { cache: 'no-store' });
  if (!res.ok) throw new Error(`主机返回 HTTP ${res.status}`);
  const manifest = (await res.json()) as BundleManifest;
  if (!manifest?.bundleId || !manifest?.checksum) throw new Error('主机返回的界面更新信息无效');
  return manifest;
}

export async function checkInterfaceUpdate(opts: { manual?: boolean; env?: LiveUpdateEnv } = {}): Promise<LiveUpdateResult> {
  const env = opts.env || {};
  const storage = 'storage' in env ? env.storage : defaultStorage('local');
  const session = 'session' in env ? env.session : defaultStorage('session');

  let manifest: BundleManifest;
  try {
    manifest = await fetchBundleManifest(env);
  } catch (e: any) {
    return { status: 'error', message: e?.message || '无法获取界面更新信息' };
  }

  const current = storage?.getItem(BUNDLE_KEY) || null;
  if (!current) {
    storage?.setItem(BUNDLE_KEY, manifest.bundleId);
    return { status: 'up-to-date', version: manifest.version, bundleId: manifest.bundleId };
  }
  if (current === manifest.bundleId) {
    return { status: 'up-to-date', version: manifest.version, bundleId: manifest.bundleId };
  }
  if (session?.getItem(RELOAD_GUARD_KEY) === manifest.bundleId) {
    return { status: 'up-to-date', version: manifest.version, bundleId: manifest.bundleId };
  }

  storage?.setItem(BUNDLE_KEY, manifest.bundleId);
  storage?.setItem(NOTICE_KEY, manifest.version);
  session?.setItem(RELOAD_GUARD_KEY, manifest.bundleId);
  const reload = env.reload || (() => {
    if (typeof window !== 'undefined') window.location.reload();
  });
  reload();
  return { status: 'updated', version: manifest.version, bundleId: manifest.bundleId };
}

export function takeUpdateNotice(env: LiveUpdateEnv = {}): string | null {
  const storage = 'storage' in env ? env.storage : defaultStorage('local');
  const version = storage?.getItem(NOTICE_KEY) || null;
  if (version) storage?.removeItem(NOTICE_KEY);
  return version;
}

let autoChecked = false;

export async function autoCheckInterfaceUpdate(): Promise<void> {
  if (autoChecked) return;
  autoChecked = true;
  try {
    await checkInterfaceUpdate({ manual: false });
  } catch {
    // 静默失败：不影响正常使用
  }
}
