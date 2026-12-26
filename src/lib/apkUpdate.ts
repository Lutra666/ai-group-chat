import { compareVersions } from './liveUpdate';

export interface ApkInfo {
  available: boolean;
  version: string;
  size?: number;
  sha256?: string;
  filename?: string;
}

export interface ApkUpdateCheck {
  status: 'unsupported' | 'up-to-date' | 'available' | 'unavailable' | 'error';
  version?: string;
  shellVersion?: string;
  size?: number;
  sha256?: string;
  filename?: string;
  message?: string;
}

export interface PendingApkUpdate {
  version: string;
  path: string;
  size?: number;
  downloadedAt: number;
}

interface AndroidBridge {
  getAppVersion?: () => string;
  downloadApkUpdate?: (url: string, fileName: string, sha256?: string) => void;
  installApk?: (path: string) => string;
}

const PENDING_KEY = 'nexus_apk_pending_v1';

function getBridge(): AndroidBridge | null {
  try {
    if (typeof window === 'undefined') return null;
    const bridge = (window as unknown as { AndroidBridge?: AndroidBridge }).AndroidBridge;
    return bridge && typeof bridge === 'object' ? bridge : null;
  } catch {
    return null;
  }
}

export function isNativeAndroidApp(): boolean {
  return !!getBridge();
}

export function isNativeApkUpdateSupported(): boolean {
  const bridge = getBridge();
  return !!(bridge
    && typeof bridge.getAppVersion === 'function'
    && typeof bridge.downloadApkUpdate === 'function'
    && typeof bridge.installApk === 'function');
}

export function getNativeShellVersion(): string {
  try {
    const bridge = getBridge();
    if (bridge?.getAppVersion) return String(bridge.getAppVersion() || '').trim();
  } catch {
    // ignore
  }
  return '';
}

export function loadPendingApk(): PendingApkUpdate | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingApkUpdate;
    if (!parsed || typeof parsed.path !== 'string' || !parsed.path || typeof parsed.version !== 'string' || !parsed.version) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePendingApk(pending: PendingApkUpdate): void {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // ignore
  }
}

export function clearPendingApk(): void {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

export function pendingApkSizeMb(size?: number): string {
  if (!size || size <= 0) return '';
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

export async function checkApkUpdate(opts: { baseUrl?: string } = {}): Promise<ApkUpdateCheck> {
  if (!isNativeApkUpdateSupported()) {
    return { status: 'unsupported', shellVersion: getNativeShellVersion() };
  }
  const shellVersion = getNativeShellVersion();
  let info: ApkInfo;
  try {
    const res = await fetch(`${opts.baseUrl || ''}/api/app/apk/info`, { cache: 'no-store' });
    if (!res.ok) return { status: 'error', message: `主机返回 ${res.status}`, shellVersion };
    info = (await res.json()) as ApkInfo;
  } catch (e: any) {
    return { status: 'error', message: e?.message || '无法连接电脑主机', shellVersion };
  }
  if (!info?.available) {
    return { status: 'unavailable', version: info?.version, shellVersion, message: '电脑主机未内置安装包' };
  }
  if (shellVersion && compareVersions(info.version, shellVersion) <= 0) {
    const pending = loadPendingApk();
    if (pending && compareVersions(pending.version, shellVersion) <= 0) clearPendingApk();
    return { status: 'up-to-date', version: info.version, shellVersion };
  }
  return {
    status: 'available',
    version: info.version,
    shellVersion,
    size: info.size,
    sha256: info.sha256,
    filename: info.filename,
  };
}

export function downloadApkUpdate(
  info: { version: string; filename?: string; sha256?: string; url?: string },
  timeoutMs = 5 * 60 * 1000,
): Promise<{ ok: boolean; pending?: PendingApkUpdate; message?: string }> {
  if (!isNativeApkUpdateSupported()) {
    return Promise.resolve({ ok: false, message: '当前 App 版本不支持应用内更新，请手动安装新版 APK' });
  }
  const bridge = getBridge()!;
  const fileName = info.filename || `NEXUS-Android-v${info.version}.apk`;
  const url = info.url || '/api/app/apk';
  return new Promise((resolve) => {
    let settled = false;
    const win = window as unknown as { __nexusApkUpdate?: (raw: unknown) => void };
    const timer = window.setTimeout(() => {
      finish({ ok: false, message: '下载超时，请检查与电脑主机的连接' });
    }, timeoutMs);
    const finish = (result: { ok: boolean; pending?: PendingApkUpdate; message?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try { delete win.__nexusApkUpdate; } catch { win.__nexusApkUpdate = undefined; }
      resolve(result);
    };
    win.__nexusApkUpdate = (raw: unknown) => {
      try {
        const data = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { ok?: boolean; path?: string; size?: number; error?: string };
        if (!data?.ok || !data.path) {
          finish({ ok: false, message: data?.error || '下载安装包失败' });
          return;
        }
        const pending: PendingApkUpdate = {
          version: info.version,
          path: data.path,
          size: data.size,
          downloadedAt: Date.now(),
        };
        savePendingApk(pending);
        finish({ ok: true, pending });
      } catch {
        finish({ ok: false, message: '安装包下载回调解析失败' });
      }
    };
    try {
      bridge.downloadApkUpdate!(url, fileName, info.sha256 || '');
    } catch (e: any) {
      finish({ ok: false, message: e?.message || '下载安装包失败' });
    }
  });
}

export function installApkUpdate(pending?: PendingApkUpdate | null): { ok: boolean; needPermission?: boolean; message?: string } {
  if (!isNativeApkUpdateSupported()) return { ok: false, message: '当前 App 版本不支持应用内更新，请手动安装新版 APK' };
  const item = pending || loadPendingApk();
  if (!item?.path) return { ok: false, message: '没有已下载的安装包' };
  try {
    const raw = String(getBridge()!.installApk!(item.path) || '');
    if (raw === 'started') return { ok: true, needPermission: false };
    if (raw === 'need_permission') return { ok: true, needPermission: true };
    if (raw.startsWith('missing')) {
      clearPendingApk();
      return { ok: false, message: '安装包文件已失效，请重新下载' };
    }
    return { ok: false, message: raw.replace(/^error:/, '') || '无法启动安装' };
  } catch (e: any) {
    clearPendingApk();
    return { ok: false, message: e?.message || '无法启动安装' };
  }
}
