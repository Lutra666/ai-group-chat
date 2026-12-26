'use strict';

const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, ipcMain, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const {
  getServerPaths,
  findFreePort,
  waitForHealth,
  buildNotificationPayload,
  isPortableEnv,
  getUpdateDelayMs,
  canUseAutoUpdater,
} = require('./helpers.cjs');

const isSmoke = process.env.NEXUS_SMOKE === '1';
const isPortable = isPortableEnv(process.env);
const paths = getServerPaths(path.resolve(__dirname, '..'));

// 冒烟测试使用独立 userData 目录，避免与正在运行的 NEXUS 实例争用单实例锁
if (isSmoke) {
  const smokeDir = process.env.NEXUS_SMOKE_USERDATA || fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-electron-userdata-'));
  fs.mkdirSync(smokeDir, { recursive: true });
  app.setPath('userData', smokeDir);
}

let backendProcess = null;
let backendPort = 0;
let mainWindow = null;
let tray = null;
let isQuitting = false;
let wsClient = null;
let wsReconnectTimer = null;
let lastNotifyAt = 0;
let smokeTimer = null;
let autoUpdater = null;
let pendingUpdateVersion = '';
let updateState = 'idle';
let manualUpdateCheck = false;
const updateTimers = [];

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  if (isSmoke) {
    smokeTimer = setTimeout(() => {
      console.error('NEXUS_SMOKE_TIMEOUT');
      process.exit(2);
    }, 25000);
    smokeTimer.unref?.();
  }

  app.whenReady().then(boot).catch((err) => {
    console.error('[nexus] 启动失败:', err);
    isQuitting = true;
    app.quit();
    if (isSmoke) process.exit(1);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#F3F1EC',
    autoHideMenuBar: true,
    icon: paths.icon192,
    title: 'NEXUS 群智中枢',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL('http://127.0.0.1:' + backendPort);
  return mainWindow;
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function createTray() {
  let img = nativeImage.createFromPath(paths.icon192);
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('NEXUS 群智中枢');

  refreshTrayMenu();
  tray.on('click', () => showMainWindow());
}

function refreshTrayMenu() {
  if (!tray) return;
  const updateLabel = pendingUpdateVersion ? `重启并安装 v${pendingUpdateVersion}` : '检查更新';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => showMainWindow() },
    { type: 'separator' },
    { label: updateLabel, click: () => { if (pendingUpdateVersion) void promptInstallUpdate(); else void checkForUpdates(true); } },
    { label: `当前版本 v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: '退出 NEXUS', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

function showInfoDialog(title, detail) {
  try {
    const opts = { type: 'info', title, message: title, detail };
    if (mainWindow && mainWindow.isVisible()) void dialog.showMessageBox(mainWindow, opts);
    else void dialog.showMessageBox(opts);
  } catch {
    // ignore
  }
}

function setupAutoUpdater() {
  if (!canUseAutoUpdater({ isPackaged: app.isPackaged, isSmoke, env: process.env })) {
    if (app.isPackaged && !isSmoke && isPortable) {
      console.log('[nexus] 便携版不启用自动更新（请使用安装版或手动下载新版安装包）');
    }
    return;
  }
  try {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      updateState = 'checking';
    });

    autoUpdater.on('update-available', (info) => {
      updateState = 'downloading';
      console.log(`[nexus] update available: v${info.version}`);
      if (tray) tray.setToolTip(`NEXUS 群智中枢 · 正在下载更新 v${info.version}`);
    });

    autoUpdater.on('update-not-available', (info) => {
      updateState = 'idle';
      if (tray) tray.setToolTip('NEXUS 群智中枢');
      if (manualUpdateCheck) {
        manualUpdateCheck = false;
        showInfoDialog('已是最新版本', `当前版本 v${app.getVersion()} 已是最新${info?.version ? `（最新 v${info.version}）` : ''}。`);
      }
    });

    autoUpdater.on('download-progress', (p) => {
      updateState = 'downloading';
      if (tray) tray.setToolTip(`NEXUS 群智中枢 · 正在下载更新 ${Math.round(p.percent || 0)}%`);
    });

    autoUpdater.on('update-downloaded', (info) => {
      updateState = 'downloaded';
      pendingUpdateVersion = info.version;
      console.log(`[nexus] update downloaded: v${info.version}`);
      if (tray) tray.setToolTip(`NEXUS 群智中枢 · 新版本 v${info.version} 已就绪`);
      refreshTrayMenu();
      void promptInstallUpdate();
    });

    autoUpdater.on('error', (err) => {
      updateState = 'idle';
      console.error('[nexus] auto-updater error:', err?.message || err);
      if (tray) tray.setToolTip('NEXUS 群智中枢');
      if (manualUpdateCheck) {
        manualUpdateCheck = false;
        showInfoDialog('检查更新失败', '无法连接更新服务（GitHub Releases），请检查网络后重试。');
      }
    });

    const autoTimer = setTimeout(() => { void checkForUpdates(false); }, getUpdateDelayMs(process.env));
    autoTimer.unref?.();
    const periodicTimer = setInterval(() => { void checkForUpdates(false); }, 6 * 60 * 60 * 1000);
    periodicTimer.unref?.();
    updateTimers.push(autoTimer, periodicTimer);
  } catch (e) {
    console.error('[nexus] auto-updater init failed:', e?.message || e);
  }
}

async function promptInstallUpdate() {
  if (!pendingUpdateVersion) return;
  const opts = {
    type: 'info',
    title: '发现新版本',
    message: `新版本 v${pendingUpdateVersion} 已下载完成`,
    detail: '是否立即重启并安装？选择「稍后」会在退出 NEXUS 时自动安装（也可从托盘菜单重启安装）。',
    buttons: ['立即重启安装', '稍后'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  try {
    const r = mainWindow ? await dialog.showMessageBox(mainWindow, opts) : await dialog.showMessageBox(opts);
    if (r.response === 0) installUpdateNow();
  } catch {
    // ignore
  }
}

function installUpdateNow() {
  if (!autoUpdater) return;
  isQuitting = true;
  setTimeout(() => {
    try {
      autoUpdater.quitAndInstall();
    } catch (e) {
      console.error('[nexus] quitAndInstall failed:', e);
      isQuitting = false;
    }
  }, 200);
}

async function checkForUpdates(manual) {
  if (!app.isPackaged) {
    if (manual) showInfoDialog('检查更新', '开发模式不支持在线更新，请在安装版中生效。');
    return;
  }
  if (isPortable) {
    if (manual) {
      showInfoDialog('便携版更新', '便携版不支持自动覆盖更新。请前往 GitHub Releases 下载最新版安装包或便携版；安装版支持自动更新。');
    }
    return;
  }
  if (!autoUpdater) return;
  if (updateState === 'downloaded' && pendingUpdateVersion) {
    void promptInstallUpdate();
    return;
  }
  if (updateState === 'downloading' || updateState === 'checking') {
    if (manual) showInfoDialog('正在检查更新', '新版本正在检查或后台下载，请稍候…');
    return;
  }
  manualUpdateCheck = manual;
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    console.error('[nexus] checkForUpdates failed:', e?.message || e);
    if (manual) {
      manualUpdateCheck = false;
      showInfoDialog('检查更新失败', '无法连接更新服务（GitHub Releases），请检查网络后重试。');
    }
  }
}

function startBackend() {
  backendProcess = spawn(process.execPath, [paths.serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(backendPort),
      HOST: '127.0.0.1',
      NEXUS_DB: process.env.NEXUS_SMOKE_DB || path.join(app.getPath('userData'), 'nexus.db'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  });

  backendProcess.stdout?.on('data', (chunk) => {
    process.stdout.write('[server] ' + chunk.toString());
  });
  backendProcess.stderr?.on('data', (chunk) => {
    process.stdout.write('[server] ' + chunk.toString());
  });
  backendProcess.on('exit', (code) => {
    console.log(`[nexus] 后端进程退出，code=${code}`);
  });
}

function connectNotificationsWs() {
  if (isQuitting || !backendPort) return;
  try {
    const WebSocket = require('ws');
    wsClient = new WebSocket(`ws://127.0.0.1:${backendPort}/ws/client`);

    wsClient.on('message', (raw) => {
      try {
        const data = JSON.parse(raw.toString());
        if (data && data.type === 'message.created' && data.message) {
          const payload = buildNotificationPayload(data.message, {
            windowFocused: mainWindow ? mainWindow.isFocused() : false,
          });
          const now = Date.now();
          if (payload && Notification.isSupported() && now - lastNotifyAt > 1500) {
            lastNotifyAt = now;
            const n = new Notification({
              title: payload.title,
              body: payload.body,
              icon: paths.icon192,
            });
            n.on('click', () => {
              if (!mainWindow) createWindow();
              else { mainWindow.show(); mainWindow.focus(); }
            });
            n.show();
          }
        }
      } catch {
        // 忽略非 JSON 或格式异常消息
      }
    });

    wsClient.on('error', () => {});

    wsClient.on('close', () => {
      wsClient = null;
      if (!isQuitting) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = setTimeout(connectNotificationsWs, 3000);
      }
    });
  } catch (err) {
    console.error('[nexus] 通知 WebSocket 连接失败:', err?.message || err);
  }
}

async function boot() {
  ipcMain.handle('nexus:get-app-info', () => ({
    version: app.getVersion(),
    backendPort,
    isPackaged: app.isPackaged,
    isPortable,
    pendingUpdateVersion,
  }));
  ipcMain.handle('nexus:check-updates', () => {
    void checkForUpdates(true);
    return { ok: true };
  });

  backendPort = await findFreePort();
  startBackend();
  await waitForHealth('http://127.0.0.1:' + backendPort);

  const win = createWindow();
  createTray();
  connectNotificationsWs();
  setupAutoUpdater();

  if (isSmoke) {
    let smokeReported = false;
    const reportSmoke = () => {
      if (smokeReported) return;
      smokeReported = true;
      console.log('NEXUS_ELECTRON_SMOKE_OK');
      setTimeout(() => {
        isQuitting = true;
        app.quit();
      }, 500);
    };
    win.webContents.once('did-finish-load', () => setTimeout(reportSmoke, 800));
    setTimeout(() => {
      if (!win.webContents.isLoading()) reportSmoke();
    }, 3000);
  }
}

app.on('activate', () => {
  if (!mainWindow && !isQuitting) createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform === 'darwin' || isQuitting) app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (smokeTimer) clearTimeout(smokeTimer);
  for (const timer of updateTimers) {
    clearTimeout(timer);
    clearInterval(timer);
  }
  updateTimers.length = 0;
  clearTimeout(wsReconnectTimer);
  try { wsClient?.terminate(); } catch {}
  if (backendProcess && !backendProcess.killed) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/pid', String(backendProcess.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } catch {}
    } else {
      try { backendProcess.kill('SIGKILL'); } catch {}
    }
  }
});
