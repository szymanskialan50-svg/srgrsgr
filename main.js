const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, clipboard, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let win = null;
let db = { games: [], settings: {} };
let hiddenRuns = 0; // gry uruchomione skrótem bez okna launchera (liczymy ich czas gry)

const DEFAULTS = {
  theme: 'aurora',
  dynamicBg: true,
  glass: 100,
  autostart: true,
  startMenu: true,
  fullscreen: true,
  minimizeOnLaunch: true,
  sound: true,
  firstRun: true,
};

const dataDir = () => app.getPath('userData');
const dbFile = () => path.join(dataDir(), 'library.json');
const iconsDir = () => path.join(dataDir(), 'icons');
const iconPath = (id) => path.join(iconsDir(), id + '.png');
const selfExe = () => process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
const selfArgs = (extra) => (app.isPackaged ? extra : `"${app.getAppPath()}" ${extra}`);
const startMenuRoot = () =>
  path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const gamesMenuDir = () => path.join(startMenuRoot(), 'Glass Launcher Games');

/* ---------- baza ---------- */
function loadDB() {
  try {
    const j = JSON.parse(fs.readFileSync(dbFile(), 'utf8'));
    db = { games: j.games || [], settings: { ...DEFAULTS, ...(j.settings || {}) } };
  } catch {
    db = { games: [], settings: { ...DEFAULTS } };
  }
}
function saveDB() {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(dbFile(), JSON.stringify(db, null, 2));
}
function publicState() {
  return {
    settings: db.settings,
    games: db.games.map((g) => {
      let icon = null;
      try {
        const p = iconPath(g.id);
        const st = fs.statSync(p);
        icon = pathToFileURL(p).href + '?v=' + Math.floor(st.mtimeMs);
      } catch {}
      return { id: g.id, name: g.name, path: g.path, icon, colors: g.colors, lastPlayed: g.lastPlayed || 0, playTime: g.playTime || 0 };
    }),
  };
}

/* ---------- ikony i kolory ---------- */
function dominantColors(img) {
  const fallback = [[90, 140, 255], [160, 90, 255], [0, 200, 220], [255, 120, 160]];
  try {
    const s = img.resize({ width: 24, height: 24, quality: 'good' });
    const b = s.toBitmap();
    const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i + 3 < b.length; i += 4) {
      const B = b[i], G = b[i + 1], R = b[i + 2], A = b[i + 3];
      if (A < 128) continue;
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      const val = mx / 255;
      if (sat < 0.25 || val < 0.2) continue;
      const d = mx - mn;
      let h;
      if (mx === R) h = ((G - B) / d) % 6;
      else if (mx === G) h = (B - R) / d + 2;
      else h = (R - G) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
      const k = Math.floor(h / 30) % 12;
      const w = sat * val;
      buckets[k].w += w;
      buckets[k].r += R * w;
      buckets[k].g += G * w;
      buckets[k].b += B * w;
    }
    const top = buckets.filter((x) => x.w > 0).sort((a, b2) => b2.w - a.w).slice(0, 3)
      .map((x) => [Math.round(x.r / x.w), Math.round(x.g / x.w), Math.round(x.b / x.w)]);
    if (!top.length) return fallback;
    const out = [...top];
    while (out.length < 4) {
      const c = out[out.length % top.length];
      out.push([Math.min(255, c[0] + 50), Math.min(255, c[1] + 50), Math.min(255, c[2] + 50)]);
    }
    return out;
  } catch {
    return fallback;
  }
}

async function extractIcon(exe, id) {
  fs.mkdirSync(iconsDir(), { recursive: true });
  let img = null;
  try {
    img = await nativeImage.createThumbnailFromPath(exe, { width: 256, height: 256 });
  } catch {}
  if (!img || img.isEmpty()) {
    try {
      img = await app.getFileIcon(exe, { size: 'large' });
    } catch {}
  }
  if (!img || img.isEmpty()) img = nativeImage.createEmpty();
  if (!img.isEmpty()) fs.writeFileSync(iconPath(id), img.toPNG());
  return dominantColors(img);
}

/* ---------- dodawanie ---------- */
function normalizePath(p) {
  if (!p) return null;
  p = String(p).trim().replace(/^"|"$/g, '');
  if (/\.lnk$/i.test(p)) {
    try {
      p = shell.readShortcutLink(p).target;
    } catch {
      return null;
    }
  }
  if (!/\.exe$/i.test(p) || !fs.existsSync(p)) return null;
  return p;
}
async function addExe(raw) {
  const p = normalizePath(raw);
  if (!p) return null;
  const id = crypto.createHash('sha1').update(p.toLowerCase()).digest('hex').slice(0, 10);
  if (db.games.find((g) => g.id === id)) return { dup: true, id };
  const colors = await extractIcon(p, id);
  db.games.push({
    id,
    name: path.basename(p, path.extname(p)),
    path: p,
    colors,
    added: Date.now(),
    lastPlayed: 0,
  });
  return { id };
}
async function addMany(paths) {
  let added = 0, dup = 0, sel = null;
  for (const p of paths) {
    const r = await addExe(p);
    if (!r) continue;
    if (r.dup) dup++;
    else {
      added++;
      sel = r.id;
    }
  }
  if (added) {
    saveDB();
    applySideEffects();
  }
  return { added, dup, sel, state: publicState() };
}
function readClipboardPaths() {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }'],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        const out = (stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        try {
          const t = clipboard.readText().trim().replace(/^"|"$/g, '');
          if (t && /\.(exe|lnk)$/i.test(t)) out.push(t);
        } catch {}
        resolve([...new Set(out)]);
      }
    );
  });
}

/* ---------- skróty (menu Start / wyszukiwarka Windows / Jump List) ---------- */
const safeName = (n) => n.replace(/[<>:"/\\|?*]/g, '').trim() || 'Gra';

function syncShortcuts() {
  if (process.platform !== 'win32') return;
  try {
    if (app.isPackaged) {
      const main = path.join(startMenuRoot(), 'Glass Launcher.lnk');
      if (!fs.existsSync(main)) {
        shell.writeShortcutLink(main, 'create', {
          target: selfExe(),
          cwd: path.dirname(selfExe()),
          description: 'Glass Launcher',
          icon: selfExe(),
          iconIndex: 0,
        });
      }
    }
    const dir = gamesMenuDir();
    if (!db.settings.startMenu) {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    const wanted = new Set();
    for (const g of db.games) {
      const file = safeName(g.name) + '.lnk';
      wanted.add(file.toLowerCase());
      shell.writeShortcutLink(path.join(dir, file), 'create', {
        target: selfExe(),
        args: selfArgs(`--launch=${g.id}`),
        cwd: path.dirname(g.path),
        description: 'Uruchom ' + g.name + ' przez Glass Launcher',
        icon: g.path,
        iconIndex: 0,
      });
    }
    for (const f of fs.readdirSync(dir)) {
      if (!wanted.has(f.toLowerCase())) fs.rmSync(path.join(dir, f), { force: true });
    }
  } catch (e) {
    console.error('syncShortcuts', e);
  }
}
function updateJumpList() {
  if (process.platform !== 'win32') return;
  try {
    const tasks = db.games.slice(0, 12).map((g) => ({
      program: selfExe(),
      arguments: selfArgs(`--launch=${g.id}`),
      iconPath: g.path,
      iconIndex: 0,
      title: g.name,
      description: 'Uruchom ' + g.name,
    }));
    app.setUserTasks(tasks);
  } catch {}
}
function applyAutostart() {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!db.settings.autostart, path: selfExe(), args: [] });
  } catch {}
}
function applySideEffects() {
  syncShortcuts();
  updateJumpList();
}

/* ---------- uruchamianie gry ---------- */
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
function launchGame(id, opts = {}) {
  const g = db.games.find((x) => x.id === id);
  if (!g) return { ok: false, error: 'Nie znaleziono gry w bibliotece' };
  if (!fs.existsSync(g.path)) return { ok: false, error: 'Plik .exe nie istnieje: ' + g.path };
  const cwd = path.dirname(g.path); // gra startuje we własnym folderze (dll, dane itd.)
  const startedAt = Date.now();
  if (opts.ui === false) hiddenRuns++;
  const onExit = () => {
    g.playTime = (g.playTime || 0) + (Date.now() - startedAt); // czas gry
    saveDB();
    if (opts.ui === false) {
      hiddenRuns--;
      if (hiddenRuns <= 0 && !win) app.quit();
      return;
    }
    if (win && !win.isDestroyed()) {
      const longRun = Date.now() - startedAt > 8000;
      if (opts.ui !== false && db.settings.minimizeOnLaunch && longRun) {
        win.restore();
        win.show();
        win.focus();
      }
      win.webContents.send('evt', { type: 'game-exit', id, state: publicState() });
    }
  };
  const viaPowerShell = () => {
    const c = spawn(
      'powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
        `Start-Process -FilePath ${psQuote(g.path)} -WorkingDirectory ${psQuote(cwd)}`],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    c.unref();
  };
  try {
    const child = spawn(g.path, [], { cwd, detached: true, stdio: 'ignore' });
    child.on('error', () => {
      try { viaPowerShell(); } catch {}
      if (opts.ui === false) {
        setTimeout(() => {
          hiddenRuns--;
          if (hiddenRuns <= 0 && !win) app.quit();
        }, 2500);
      }
    });
    child.on('exit', onExit);
    child.unref();
  } catch {
    try { viaPowerShell(); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  }
  g.lastPlayed = Date.now();
  saveDB();
  if (win && !win.isDestroyed() && opts.ui !== false && db.settings.minimizeOnLaunch) {
    setTimeout(() => win && !win.isDestroyed() && win.minimize(), 1400);
  }
  return { ok: true, state: publicState() };
}

/* ---------- okno ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 900,
    minHeight: 560,
    frame: false,
    fullscreen: !!db.settings.fullscreen,
    backgroundColor: '#05070d',
    show: false,
    title: 'x3lanix launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => (win = null));
}
function argLaunch(argv) {
  const a = (argv || []).find((x) => x.startsWith('--launch='));
  return a ? a.slice(9) : null;
}

app.on('second-instance', (e, argv) => {
  const id = argLaunch(argv);
  if (id) {
    launchGame(id, { ui: !!win });
    return;
  }
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } else {
    createWindow();
  }
});

app.whenReady().then(() => {
  loadDB();
  if (db.settings.firstRun) {
    db.settings.firstRun = false;
    db.settings.autostart = true;
    saveDB();
  }
  applyAutostart();
  applySideEffects();

  const id = argLaunch(process.argv);
  if (id) {
    const r = launchGame(id, { ui: false });
    if (!r.ok) app.quit();
    return;
  }
  createWindow();
});

app.on('window-all-closed', () => app.quit());

/* ---------- IPC ---------- */
ipcMain.handle('state', () => publicState());

ipcMain.handle('add-dialog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Wybierz grę / aplikację (.exe)',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Aplikacje i skróty', extensions: ['exe', 'lnk'] }],
  });
  if (r.canceled || !r.filePaths.length) return { added: 0, dup: 0, state: publicState() };
  return addMany(r.filePaths);
});
ipcMain.handle('add-paths', (e, paths) => addMany(paths || []));
ipcMain.handle('paste-exe', async () => addMany(await readClipboardPaths()));

ipcMain.handle('launch', (e, id) => launchGame(id));

ipcMain.handle('remove', (e, id) => {
  db.games = db.games.filter((g) => g.id !== id);
  try { fs.rmSync(iconPath(id), { force: true }); } catch {}
  saveDB();
  applySideEffects();
  return publicState();
});
ipcMain.handle('rename', (e, id, name) => {
  const g = db.games.find((x) => x.id === id);
  if (g && name && name.trim()) g.name = name.trim().slice(0, 80);
  saveDB();
  applySideEffects();
  return publicState();
});
ipcMain.handle('open-folder', (e, id) => {
  const g = db.games.find((x) => x.id === id);
  if (g) shell.showItemInFolder(g.path);
});
ipcMain.handle('refresh-icons', async () => {
  for (const g of db.games) {
    if (fs.existsSync(g.path)) g.colors = await extractIcon(g.path, g.id);
  }
  saveDB();
  applySideEffects();
  return publicState();
});
ipcMain.handle('set-setting', (e, key, value) => {
  if (!(key in DEFAULTS) || key === 'firstRun') return publicState();
  db.settings[key] = value;
  saveDB();
  if (key === 'autostart') applyAutostart();
  if (key === 'startMenu') syncShortcuts();
  if (key === 'fullscreen' && win) win.setFullScreen(!!value);
  return publicState();
});
ipcMain.handle('win', (e, cmd) => {
  if (!win) return;
  if (cmd === 'min') win.minimize();
  else if (cmd === 'close') app.quit();
  else if (cmd === 'fs') {
    const v = !win.isFullScreen();
    win.setFullScreen(v);
    db.settings.fullscreen = v;
    saveDB();
    return publicState();
  }
});
