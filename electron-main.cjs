const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const rcutDir = path.join(app.getPath('documents'), 'Redline Canyon', 'RCUT');

function ensureRcutFolder() {
  if (!fs.existsSync(rcutDir)) {
    fs.mkdirSync(rcutDir, { recursive: true });
  }
}

ipcMain.handle('get-rcut-tracks', () => {
  ensureRcutFolder();
  return fs
    .readdirSync(rcutDir)
    .filter((f) => f.toLowerCase().endsWith('.mp3'))
    .map((f) => ({
      name: f.replace(/\.mp3$/i, ''),
      url: 'file://' + path.join(rcutDir, f).replace(/\\/g, '/'),
    }));
});

function createWindow() {
  ensureRcutFolder();
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    icon: path.join(__dirname, 'assets/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      webSecurity: false,
    },
  });
  win.loadFile(path.join(__dirname, 'dist/index.html'));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
