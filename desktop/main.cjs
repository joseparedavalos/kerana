'use strict';
// Kerana para escritorio (Steam): abre el build de Vite (`dist/`, copiado a `desktop/game/`) en una ventana de Electron.
// El juego no sabe que está en Electron: se sirve con un protocolo propio (app://kerana/), igual que desde un servidor.
const { app, BrowserWindow, Menu, protocol, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const SCHEME = 'app';
const HOST = 'kerana';
const ORIGIN = `${SCHEME}://${HOST}`;
const GAME_DIR = path.join(__dirname, 'game');
const DEV = !app.isPackaged;
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'desktop-settings.json');

// Un origen fijo y seguro: localStorage (la partida), fetch, workers y <audio> funcionan como en la web.
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
// La música arranca sin esperar un gesto del navegador (el juego igual espera su primer toque o tecla).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// El juego necesita WebGL (sus filtros no existen en Canvas). Con drivers en la lista negra de Chromium,
// o sin GPU, se usa igual la GPU o el WebGL por software: solo carga contenido propio (app://kerana).
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function notFound() {
  return new Response('Not found', { status: 404 });
}

// Sirve un archivo de game/. Respeta Range: la música suena en streaming con <audio> y salta al inicio del bucle.
async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== HOST) return notFound();
  let rel = decodeURIComponent(url.pathname);
  if (rel === '' || rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(GAME_DIR, rel));
  if (!file.startsWith(GAME_DIR + path.sep)) return notFound();
  let stat;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return notFound();
  }
  if (!stat.isFile()) return notFound();
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = stat.size;
  const range = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get('range') || '').trim());
  if (range && (range[1] !== '' || range[2] !== '')) {
    let start;
    let end;
    if (range[1] === '') {
      start = Math.max(0, size - Number(range[2]));
      end = size - 1;
    } else {
      start = Number(range[1]);
      end = range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' },
  });
}

// Pantalla completa por defecto (Steam Deck y TV); F11 o Alt+Enter la cambian y se recuerda.
// `--windowed` en las opciones de lanzamiento de Steam arranca en ventana.
function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'));
  } catch {
    return {};
  }
}

function writeSettings(settings) {
  try {
    fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings));
  } catch {
    // Sin guardar la preferencia, el juego sigue igual.
  }
}

function startFullscreen() {
  if (process.argv.includes('--windowed')) return false;
  if (process.argv.includes('--fullscreen')) return true;
  const saved = readSettings().fullscreen;
  return typeof saved === 'boolean' ? saved : true;
}

// En desarrollo, `npm start -- --query=debug=1&level=1` abre con los parámetros de depuración del README.
function startQuery() {
  if (!DEV) return '';
  const arg = process.argv.find((a) => a.startsWith('--query='));
  return arg ? `?${arg.slice('--query='.length)}` : '';
}

function toggleFullscreen(win) {
  const next = !win.isFullScreen();
  win.setFullScreen(next);
  writeSettings({ ...readSettings(), fullscreen: next });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    useContentSize: true,
    fullscreen: startFullscreen(),
    backgroundColor: '#1B1A2E',
    title: 'Kerana · Pokõi ñemoñare',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: DEV,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  // Nada sale del juego: ni enlaces ni ventanas nuevas.
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) {
      event.preventDefault();
      toggleFullscreen(win);
    } else if (DEV && input.key === 'F12') {
      win.webContents.toggleDevTools();
    }
  });
  win.loadURL(`${ORIGIN}/index.html${startQuery()}`);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle(SCHEME, serve);
    // Lo que el juego puede pedirle a la ventana (preload.cjs): salir y pantalla completa.
    ipcMain.on('kerana:quit', () => app.quit());
    ipcMain.on('kerana:toggle-fullscreen', (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) toggleFullscreen(win);
    });
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
