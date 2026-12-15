// Windows desktop app: the same web app in its own window.
const { app, BrowserWindow, shell, Menu, ipcMain, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

app.setName('Project Impossible');
if (!app.requestSingleInstanceLock()) app.quit();

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 360, minHeight: 600,
    title: 'Project Impossible', backgroundColor: '#f4f6f5',
    icon: path.join(__dirname, '..', 'dist', 'icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // Links to other sites open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (url.startsWith('https://')) shell.openExternal(url); } });
}
// Updater: download the new Setup from this app's GitHub releases, run it quietly, and close.
const SETUP = /^https:\/\/github\.com\/Gemo-PM\/project-impossible\/releases\/download\/v[\d.]+\/Project-Impossible-Setup-[\d.]+\.exe$/;
ipcMain.handle('install-update', async (e, url) => {
  if (!SETUP.test(String(url))) throw new Error('That is not a Project Impossible update.');
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const file = path.join(app.getPath('temp'), path.basename(url));
  const out = fs.createWriteStream(file);
  const reader = res.body.getReader();
  let got = 0, last = -2;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
    const pct = total ? Math.floor((got * 100) / total) : -1;
    if (pct !== last) { last = pct; e.sender.send('update-progress', pct); }
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  if (total && got !== total) throw new Error('Download was cut off. Try again.');
  spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 800);
  return true;
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
