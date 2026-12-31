const { app, BrowserWindow, dialog, session } = require('electron');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

let running;
let stopping = false;
let primaryWindow;
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (primaryWindow?.isMinimized()) primaryWindow.restore();
    primaryWindow?.focus();
  });
  app.whenReady().then(async () => {
    const module = await import(pathToFileURL(join(__dirname, '../server/index.mjs')).href);
    running = await module.start({ desktop: true, host: '127.0.0.1', port: 0, dataDir: join(app.getPath('userData'), 'household') });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    const window = new BrowserWindow({
      title: 'Home360', width: 1420, height: 920, minWidth: 420, minHeight: 540,
      autoHideMenuBar: true, show: false, backgroundColor: '#f6f7f3',
      icon: join(__dirname, '../dist/home360-512.png'),
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
    });
    primaryWindow = window;
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== running.address) event.preventDefault();
    });
    window.once('ready-to-show', () => window.show());
    await window.loadURL(running.address);
  }).catch(error => {
    dialog.showErrorBox('Home360 could not start', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (!running || stopping) return;
    event.preventDefault();
    stopping = true;
    running.close().finally(() => app.quit());
  });
}

