'use strict';

const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const {
  getServerPaths,
  findFreePort,
  waitForHealth,
  buildNotificationPayload,
} = require('./helpers.cjs');

const isSmoke = process.env.NEXUS_SMOKE === '1';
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

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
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

function createTray() {
  let img = nativeImage.createFromPath(paths.icon192);
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('NEXUS 群智中枢');

  const showMain = () => {
    if (!mainWindow) createWindow();
    else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  };

  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示主窗口', click: showMain },
    { type: 'separator' },
    { label: '退出 NEXUS', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', showMain);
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
  }));

  backendPort = await findFreePort();
  startBackend();
  await waitForHealth('http://127.0.0.1:' + backendPort);

  const win = createWindow();
  createTray();
  connectNotificationsWs();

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
