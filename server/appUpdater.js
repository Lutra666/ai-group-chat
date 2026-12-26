import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createZipBuffer } from './zip.js';

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function listFilesRecursive(dir, rel = '') {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    const full = path.join(dir, item.name);
    const relPath = rel ? `${rel}/${item.name}` : item.name;
    if (item.isDirectory()) out.push(...listFilesRecursive(full, relPath));
    else if (item.isFile()) out.push(relPath);
  }
  return out;
}

export function readApkManifestVersion(manifestPath) {
  try {
    const xml = fs.readFileSync(manifestPath, 'utf8');
    const nameMatch = xml.match(/android:versionName="([^"]+)"/);
    const codeMatch = xml.match(/android:versionCode="(\d+)"/);
    return {
      versionName: nameMatch ? nameMatch[1] : '',
      versionCode: codeMatch ? Number(codeMatch[1]) : 0,
    };
  } catch {
    return { versionName: '', versionCode: 0 };
  }
}

export function createAppUpdater(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const version = options.version || '0.0.0';
  const minShell = options.minShell || '1.0.0';
  const logger = options.logger || console;
  const distDir = options.distDir || path.join(rootDir, 'dist');
  const androidDistDir = options.androidDistDir || path.join(rootDir, 'android', 'dist');

  let bundleCache = null;
  let apkCache = null;

  function getBundle() {
    if (!bundleCache) {
      bundleCache = (async () => {
        if (!fs.existsSync(path.join(distDir, 'index.html'))) {
          throw new Error('renderer_missing');
        }
        const entries = listFilesRecursive(distDir).map((name) => ({
          name,
          data: fs.readFileSync(path.join(distDir, name)),
        }));
        const zip = createZipBuffer(entries);
        const checksum = sha256Hex(zip);
        return {
          version,
          bundleId: `${version}-${checksum.slice(0, 10)}`,
          checksum,
          size: zip.length,
          minShell,
          zip,
        };
      })();
      bundleCache.catch(() => {
        bundleCache = null;
      });
    }
    return bundleCache;
  }

  async function getBundleManifest() {
    const b = await getBundle();
    return {
      version: b.version,
      bundleId: b.bundleId,
      checksum: b.checksum,
      size: b.size,
      minShell: b.minShell,
    };
  }

  function resolveApkFile() {
    let meta = null;
    const metaPath = path.join(androidDistDir, 'nexus-android.json');
    try {
      if (fs.existsSync(metaPath)) meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      meta = null;
    }

    let filePath = null;
    if (meta?.filename) {
      const candidate = path.join(androidDistDir, path.basename(String(meta.filename)));
      if (fs.existsSync(candidate)) filePath = candidate;
    }
    if (!filePath && fs.existsSync(androidDistDir)) {
      const apks = fs.readdirSync(androidDistDir)
        .filter((f) => /^NEXUS-Android-v.+\.apk$/i.test(f))
        .map((f) => path.join(androidDistDir, f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (apks.length > 0) filePath = apks[0];
    }
    if (!filePath) return null;

    let apkVersion = meta?.version || '';
    if (!apkVersion) {
      const m = path.basename(filePath).match(/^NEXUS-Android-v(.+)\.apk$/i);
      apkVersion = m ? m[1] : '';
    }
    if (!apkVersion) {
      apkVersion = readApkManifestVersion(path.join(rootDir, 'android', 'AndroidManifest.xml')).versionName || version;
    }
    return {
      filePath,
      version: String(apkVersion),
      filename: path.basename(filePath),
      versionCode: Number(meta?.versionCode || 0),
    };
  }

  async function getApkInfo() {
    const resolved = resolveApkFile();
    if (!resolved) return { available: false };
    try {
      const st = fs.statSync(resolved.filePath);
      const cacheKey = `${resolved.filePath}:${st.size}:${st.mtimeMs}:${resolved.version}`;
      if (!apkCache || apkCache.key !== cacheKey) {
        const sha256 = sha256Hex(fs.readFileSync(resolved.filePath));
        apkCache = {
          key: cacheKey,
          sha256,
          size: st.size,
          version: resolved.version,
          filename: resolved.filename,
          filePath: resolved.filePath,
        };
      }
      return {
        available: true,
        version: apkCache.version,
        size: apkCache.size,
        sha256: apkCache.sha256,
        filename: apkCache.filename,
        filePath: apkCache.filePath,
      };
    } catch (e) {
      logger.warn?.('[nexus] apk info failed:', e?.message || e);
      return { available: false };
    }
  }

  function registerRoutes(app) {
    app.get('/api/app/bundle', async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const manifest = await getBundleManifest();
        res.json(manifest);
      } catch {
        res.status(503).json({ error: 'bundle_unavailable', message: '主机未找到前端构建产物，无法提供界面热更新' });
      }
    });

    app.get('/api/app/bundle.zip', async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const b = await getBundle();
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Length', String(b.zip.length));
        res.setHeader('Content-Disposition', `attachment; filename="nexus-bundle-${b.bundleId}.zip"`);
        res.end(b.zip);
      } catch {
        res.status(503).json({ error: 'bundle_unavailable', message: '主机未找到前端构建产物，无法提供界面热更新' });
      }
    });

    app.get('/api/app/apk/info', async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const info = await getApkInfo();
      if (!info.available) return res.json({ available: false });
      res.json({
        available: true,
        version: info.version,
        size: info.size,
        sha256: info.sha256,
        filename: info.filename,
      });
    });

    app.get('/api/app/apk', async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const info = await getApkInfo();
      if (!info.available) {
        return res.status(404).json({ error: 'apk_unavailable', message: '电脑主机未内置安卓安装包，请从 GitHub Release 手动下载新版 APK' });
      }
      try {
        const st = fs.statSync(info.filePath);
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Length', String(st.size));
        res.setHeader('Content-Disposition', `attachment; filename="${info.filename}"`);
        const stream = fs.createReadStream(info.filePath);
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).json({ error: 'apk_read_failed' });
          else res.end();
        });
        stream.pipe(res);
      } catch {
        res.status(500).json({ error: 'apk_read_failed' });
      }
    });
  }

  return { getBundle, getBundleManifest, getApkInfo, registerRoutes };
}
