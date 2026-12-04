// Prueba de humo: sirve dist/, abre el juego en Chromium headless, espera __KERANA_READY__
// y falla si hay errores en consola. Guarda capturas en tmp/screenshots/.
// Navegador: variable CHROME_PATH o rutas habituales (Chrome, Chromium, Playwright).
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';
import { installPilot } from './lib/pilot.mjs';
import { L1_CHIPAS, L1_HIGH, L2_CHIPAS, L2_COPA, L2_HIGH, L3_CHIPAS, L3_SECRET, L4_CHIPAS, L4_SECRET, L5_CHIPAS, L5_SECRET, L6_CHIPAS, L6_FEATHER_A, L6_FEATHER_C, L6_SECRET, L7_CHIPAS, L7_FEATHER_B, L7_FEATHER_C, L7_SECRET, YVAGA_MAIN } from './lib/pilot-plans.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'tmp', 'screenshots');
const TILE = 16;
// Piezas de l5 (S30, cabecera de tools/levels/l5.txt).
const L5_COUNTS = { movers: 20, vertical: 11, normal: 8, once: 3, sleep: 3, crumbles: 7, rocks: 2, brittle: 8, kuati: 5, kai: 2, mboi: 4, yaguarete: 1 };
// Piezas de l6 (S31, cabecera de tools/levels/l6.txt).
const L6_COUNTS = { movers: 24, vertical: 4, normal: 1, once: 1, sleep: 1, crumbles: 3, rocks: 2, brittle: 5, taitetu: 9, karakara: 6, cria: 2, chasePindos: 2, jaguaru: 3 };
// Piezas de l7 (S32, cabecera de tools/levels/l7.txt).
const L7_COUNTS = { movers: 21, vertical: 12, lanterns: 25, triggers: 12, timed: 5, gates: 3, normal: 1, once: 1, sleep: 1, crumbles: 1, rocks: 4, brittle: 7, mbopi: 8, pora: 6, jagua: 6 };

function findBrowser() {
  const candidates = [process.env.CHROME_PATH];
  const pw = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  if (existsSync(pw)) {
    for (const d of readdirSync(pw).filter((n) => n.startsWith('chromium-'))) candidates.push(join(pw, d, 'chrome-linux', 'chrome'));
  }
  candidates.push(
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  );
  return candidates.find((p) => p && existsSync(p));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Audio (S37): qué pista pidió la escena, cuál suena y si hubo errores.
const audioState = (page) => page.evaluate(() => window.__KERANA_AUDIO__?.state() ?? null);
async function waitMusic(page, key, maxMs = 8000) {
  let s = await audioState(page);
  for (let t = 0; t < maxMs && s?.playing !== key; t += 100) {
    await sleep(100);
    s = await audioState(page);
  }
  return s;
}
// Pulsaciones (cada 300 ms) para pasar la liberación hasta "Nivel completado": el bucle corta apenas llega.
// Con 60 (≈ 18 s) a veces no alcanzaba cuando el headless iba lento (falló una vez en l7, S18).
const PRESS_MAX = 150;
// Espacio solo con el diálogo abierto (S27, como en l1): Espacio también pasa "Nivel completado" y, con el juego lento,
// un toque de más entraba al nivel siguiente (en l7, a la llegada de Tau) antes de que el chequeo lo viera (S36).
const dialogueOpen = (page) => page.evaluate(() => window.__KERANA_DEBUG__?.scene.dialogueBox?.active ?? false);
// Dónde cayó el piloto: cada caída con el paso anterior (S36: una caída sola en l4, sin rastro en el registro).
const printFalls = async (page) => {
  const log = await page.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída)/.test(l)));
  console.log(log.filter((l, i) => l.startsWith('caída') || log[i + 1]?.startsWith('caída')).join('\n'));
  // S131: los cuadros antes de la primera caída (paso, x, pies, vx,vy, piso/aire, estado, teclas ←→ salto dash, doble/dash).
  const frames = await page.evaluate(() => window.__KERANA_PILOT__.firstFallFrames ?? window.__KERANA_PILOT__.fallFrames);
  if (frames) console.log(`  cuadros antes de la caída:\n    ${frames.join('\n    ')}`);
};

async function main() {
  const executablePath = findBrowser();
  if (!executablePath) {
    console.warn('smoke: no encontré Chrome/Chromium (definí CHROME_PATH). Se omite la prueba.');
    return;
  }
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('Falta dist/: corré "npm run build" antes.');

  const server = await preview({ root: ROOT, preview: { port: 4173, strictPort: false, open: false }, logLevel: 'warn' });
  const base = server.resolvedUrls.local[0];
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720'],
  });
  const errors = [];
  const warnings = [];
  mkdirSync(SHOTS, { recursive: true });

  async function open(path) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`[${path}] ${m.text()}`);
      else if (m.type() === 'warn' || m.type() === 'warning') warnings.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(`[${path}] ${e.message}`));
    // S119: la música en archivo suena en streaming: el elemento <audio> corta sus propias descargas por rangos (y al
    // soltarlo, la que tenía en curso). Eso no es una falla.
    page.on('requestfailed', (r) => {
      if (/\/audio\/music\/[^/]+\.mp3$/.test(r.url()) && r.failure()?.errorText === 'net::ERR_ABORTED') return;
      errors.push(`[${path}] request failed: ${r.url()}`);
    });
    // S119: solo se piden las pistas que tienen archivo (la tabla de src/data/musicFiles.ts): ningún 404 de música.
    page.on('response', (r) => {
      if (r.status() === 404 && r.url().includes('/audio/music/')) errors.push(`[${path}] música pedida sin archivo: ${r.url()}`);
    });
    await page.goto(base + path.replace(/^\//, ''), { waitUntil: 'load' });
    return page;
  }

  const check = (cond, msg) => {
    if (!cond) errors.push(`check: ${msg}`);
    else console.log(`✓ ${msg}`);
  };

  // Camina a la derecha hasta que se cierre la arena (o hasta `maxMs`): con tiempo fijo fallaba en máquinas lentas.
  // `jump`: salta cada tanto (en N7 hay que subir al techo del mausoleo de la entrada).
  async function walkIntoArena(page, maxMs = 15000, jump = false) {
    await page.keyboard.down('ArrowRight');
    for (let t = 0, i = 0; t < maxMs && !(await page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true)); t += 100, i++) {
      if (jump && i % 6 === 0) {
        await page.keyboard.down('Space');
        await sleep(300);
        await page.keyboard.up('Space');
        t += 300;
      }
      await sleep(100);
    }
    await page.keyboard.up('ArrowRight');
  }

  // S91: con la arena de Mbói Tu'i trabada, Kerana camina al primer camalote (x 405-407) y se queda hasta que se hunde.
  // Solo teclas; lee el estado para comprobar adónde volvió.
  // S131: espera a que Kerana apoye y la cámara quede quieta (`frames` cuadros seguidos sin moverse medio píxel), o
  // `maxMs`. El seguimiento de la cámara es un lerp por cuadro: con el juego lento tarda más en llegar, y una espera
  // fija no alcanzaba (la boca de x 230 de l1 se miraba con la cámara todavía en camino). Devuelve los cuadros que tardó.
  async function waitSettled(page, maxMs = 8000, frames = 10) {
    return page.evaluate(
      (max, need) =>
        new Promise((resolve) => {
          const d = window.__KERANA_DEBUG__;
          const s = d.scene;
          const cam = s.cameras.main;
          let px = cam.scrollX;
          let py = cam.scrollY;
          let still = 0;
          let n = 0;
          const t0 = performance.now();
          const onPost = () => {
            n++;
            const quiet = Math.abs(cam.scrollX - px) < 0.5 && Math.abs(cam.scrollY - py) < 0.5 && d.player.body.blocked.down;
            px = cam.scrollX;
            py = cam.scrollY;
            still = quiet ? still + 1 : 0;
            if (still >= need || performance.now() - t0 > max) {
              s.events.off('postupdate', onPost);
              resolve({ settled: still >= need, frames: n });
            }
          };
          s.events.on('postupdate', onPost);
        }),
      maxMs,
      frames,
    );
  }

  async function camaloteFall(page) {
    const T = 16;
    const st = () =>
      page.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        const b = d.player.body;
        const view = d.scene.cameras.main.worldView;
        const arena = d.scene.arena.rect;
        return {
          x: b.center.x,
          bottom: b.bottom,
          down: b.blocked.down,
          fighting: d.scene.fighting === true,
          visible: view.contains(b.center.x, b.center.y),
          inside: b.center.x > arena.left + 16 && b.center.x < arena.right && b.bottom <= arena.bottom,
        };
      });
    const start = await st();
    await page.keyboard.down('ArrowRight');
    for (let t = 0; t < 10000 && (await st()).x < 406.3 * T; t += 50) await sleep(50);
    await page.keyboard.up('ArrowRight');
    // Quieta sobre el camalote: se hunde y cae al agua; la vuelta la saca de ahí (fuera de x 404-409 o arriba).
    let fell = false;
    for (let t = 0; t < 10000 && !fell; t += 50) {
      const s = await st();
      fell = s.x < 404 * T || s.x > 409 * T;
      if (!fell) await sleep(50);
    }
    // S131: espera a que vuelva a la orilla y apoye (antes, 800 ms fijos).
    const ashore = (s) => s.down && (s.x < 404 * T || s.x > 409 * T);
    for (let t = 0; t < 5000 && !ashore(await st()); t += 50) await sleep(50);
    const back = await st();
    // ¿Se mueve? Medio segundo alejándose del agua. S131: hasta S130 iba a la derecha, hacia el medio de la arena, pero
    // vuelve a x 403,4, al lado del camalote todavía hundido: caminaba de nuevo al agua y volvía al mismo lugar, y según
    // en qué cuadro se miraba daba `moved: false` (5 de 15 sueltas, con Kerana corriendo a 150 px/s en todas).
    const away = back.x < 404 * T ? -1 : 1;
    const key = away < 0 ? 'ArrowLeft' : 'ArrowRight';
    await page.keyboard.down(key);
    await sleep(500);
    await page.keyboard.up(key);
    await sleep(200);
    const moved = await st();
    return {
      fighting: start.fighting && back.fighting,
      fell,
      inside: back.inside,
      visible: back.visible,
      moved: (moved.x - back.x) * away > 4,
      backTile: [Math.round((back.x / T) * 10) / 10, Math.round((back.bottom / T) * 10) / 10],
    };
  }

  // S36: el nivel como la primera vez: sin sus chipas y con su hijo sin liberar (la puerta de la ofrenda, cerrada). Si
  // el hijo ya estaba libre y su don es un corazón, ese corazón también se devuelve (la liberación lo vuelve a dar).
  async function freshLevel(page, levelId, bossId, heartUp = false) {
    await page.evaluate(
      (id, boss, heart) => {
        const save = JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}');
        if (heart && (save.freed ?? []).includes(boss)) save.maxHearts -= 1;
        save.freed = (save.freed ?? []).filter((b) => b !== boss);
        save.feathers = { ...(save.feathers ?? {}), [id]: [false, false, false] };
        localStorage.setItem('kerana.save.v1', JSON.stringify(save));
        window.__KERANA_READY__ = false;
      },
      levelId,
      bossId,
      heartUp,
    );
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 20000 });
    await sleep(500);
  }
  // S36: el recorrido principal ya guardó las tres chipas: las pruebas sueltas de una chipa empiezan sin las del nivel.
  async function clearChipas(page, levelId) {
    await page.evaluate((id) => {
      const save = JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}');
      save.feathers = { ...(save.feathers ?? {}), [id]: [false, false, false] };
      localStorage.setItem('kerana.save.v1', JSON.stringify(save));
      window.__KERANA_READY__ = false;
    }, levelId);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 20000 });
    await sleep(500);
  }
  // S36: el recorrido principal junta las tres chipas y la puerta de la ofrenda queda abierta.
  async function chipasState(page) {
    return page.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      return { hud: s.feathers, door: s.offering?.motor.state ?? 'sin puerta' };
    });
  }


  // S38: clic de verdad (page.mouse) sobre un objeto interactivo de la escena. `pick`: { text } (regex del texto, con o
  // sin el "> " del elegido; en inglés o español), { node } (punto del mapa) o { center: true } (zona de toda la
  // pantalla). Devuelve false si no encontró el objeto.
  async function clickOn(page, sceneKey, pick) {
    const point = await page.evaluate(
      (key, p) => {
        const game = window.__KERANA_GAME__;
        const scene = game.scene.getScene(key);
        if (!scene || !game.scene.isActive(key)) return null;
        const cam = scene.cameras.main;
        let wx;
        let wy;
        if (p.center) {
          wx = cam.worldView.centerX;
          wy = cam.worldView.centerY;
        } else {
          const re = p.text ? new RegExp(`^(> )?(${p.text})`) : null;
          const obj = re
            ? scene.children.list.find((o) => o.input?.enabled && typeof o.text === 'string' && re.test(o.text))
            : scene.nodes?.[p.node]?.dot;
          if (!obj) return null;
          const b = obj.getBounds();
          wx = b.centerX;
          wy = b.centerY;
        }
        const sx = (wx - cam.worldView.x) * cam.zoom + cam.x;
        const sy = (wy - cam.worldView.y) * cam.zoom + cam.y;
        const r = game.canvas.getBoundingClientRect();
        return { x: r.left + (sx * r.width) / game.canvas.width, y: r.top + (sy * r.height) / game.canvas.height };
      },
      sceneKey,
      pick,
    );
    if (!point) return false;
    await page.mouse.click(point.x, point.y);
    return true;
  }
  // Espera hasta que la escena esté activa (y no en pausa) o se cumpla `maxMs`.
  async function waitScene(page, key, maxMs = 8000) {
    for (let t = 0; t < maxMs; t += 100) {
      if (await page.evaluate((k) => { const s = window.__KERANA_GAME__?.scene; return !!s && s.isActive(k) && !s.isPaused(k); }, key)) return true;
      await sleep(100);
    }
    return false;
  }

  // S38: todas las pantallas con botones, con el ratón y en la misma partida (cada una al menos dos veces: Phaser
  // reusa la instancia de la escena y una bandera que no se reinicia deja los botones muertos la segunda vez; así
  // quedó trabada "Nivel completado" desde 01eec5e). El smoke de siempre pasa estas pantallas con el teclado.
  async function mouseTour() {
    const page = await open('/');
    await page.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Title') ?? false, { timeout: 20000 });
    // S105: la portada entra desde negro (1,5 s) y el primer toque solo la saltea; se espera al menú, como a «Saltar» (S39).
    // Si la entrada sigue, un toque la saltea, deja el menú listo y no empieza la partida.
    if (!(await page.evaluate(() => window.__KERANA_GAME__.scene.getScene('Title').menuReady))) {
      await clickOn(page, 'Title', { center: true });
      await sleep(300);
      const st = await page.evaluate(() => ({ ready: window.__KERANA_GAME__.scene.getScene('Title').menuReady, title: window.__KERANA_GAME__.scene.isActive('Title') }));
      check(st.ready && st.title, `portada: un toque saltea la entrada y deja el menú listo, sin empezar (${JSON.stringify(st)})`);
    }
    await page.waitForFunction(() => window.__KERANA_GAME__.scene.getScene('Title')?.menuReady === true, { timeout: 10000 });
    await sleep(500);
    // `click`: clic y espera la escena; `to` puede ser una función (estado más fino que la escena activa).
    const click = async (from, pick, to, msg) => {
      const found = await clickOn(page, from, pick);
      const ok = found && (typeof to === 'function' ? await to() : await waitScene(page, to));
      check(ok, `ratón: ${msg}${found ? '' : ' (no encontré el botón)'}`);
      await sleep(300);
      return ok;
    };
    const finishLevel = async () => {
      await page.evaluate(() => window.__KERANA_GAME__.scene.getScene('Level').debugDefeatBoss());
      for (let i = 0; i < PRESS_MAX && !(await waitScene(page, 'LevelComplete', 100)); i++) {
        if (await page.evaluate(() => window.__KERANA_GAME__.scene.getScene('Level')?.dialogueBox?.active ?? false)) await page.keyboard.press('Space');
        await sleep(300);
      }
      await sleep(500);
    };
    const levelId = () => page.evaluate(() => window.__KERANA_GAME__.scene.getScene('Level').def.id);
    // Un clic elige el punto y otro entra (si ya estaba elegido, entra con el primero).
    const enterNode = async (i) => {
      const found = await clickOn(page, 'Map', { node: i });
      if (found && !(await waitScene(page, 'Level', 600))) await clickOn(page, 'Map', { node: i });
      check(found && (await waitScene(page, 'Level')), `ratón: mapa → punto ${i + 1} → nivel${found ? '' : ' (no encontré el punto)'}`);
      await sleep(300);
    };

    await click('Title', { center: true }, 'Story', 'título sin partida → prólogo');
    // S39: «Saltar» responde a los 600 ms de juego; con el contenedor lento, 700 ms de reloj no alcanzaban y el clic se
    // perdía (y con él todo el recorrido). Se espera a que esté listo.
    await page.waitForFunction(() => window.__KERANA_GAME__.scene.getScene('Story')?.skipReady === true, { timeout: 10000 });
    await click('Story', { text: 'Skip|Saltar' }, 'Map', 'prólogo → Saltar → mapa');
    await enterNode(0);
    await sleep(1000);
    // Pausa dos veces, Opciones desde la pausa.
    await page.keyboard.press('Escape');
    await waitScene(page, 'Pause');
    await click('Pause', { text: 'Continue|Continuar' }, 'Level', 'pausa → Continuar');
    await page.keyboard.press('Escape');
    await waitScene(page, 'Pause');
    await click('Pause', { text: 'Options|Opciones' }, 'Options', 'pausa → Opciones');
    await click('Options', { text: 'Back|Volver' }, 'Pause', 'Opciones → Volver → pausa');
    await click('Pause', { text: 'Continue|Continuar' }, 'Level', 'pausa (otra vez) → Continuar');
    // Nivel completado tres veces: mapa, siguiente, siguiente (el caso de Jose: la segunda no respondía).
    await finishLevel();
    await click('LevelComplete', { text: 'Back to the map|Volver al mapa' }, 'Map', 'nivel 1 completado → Volver al mapa');
    await enterNode(1);
    await sleep(1000);
    await finishLevel();
    await click('LevelComplete', { text: 'Next|Siguiente' }, async () => (await waitScene(page, 'Level')) && (await levelId()) === 'l3', 'nivel 2 completado → Siguiente → nivel 3');
    await sleep(1000);
    await finishLevel();
    await click('LevelComplete', { text: 'Next|Siguiente' }, async () => (await waitScene(page, 'Level')) && (await levelId()) === 'l4', 'nivel 3 completado → Siguiente → nivel 4');
    await sleep(1000);
    await page.keyboard.press('Escape');
    await waitScene(page, 'Pause');
    await click('Pause', { text: 'Back to the map|Salir al mapa' }, 'Map', 'pausa → Salir al mapa');
    // Título con partida: Créditos, Opciones y Continuar, dos veces el título.
    await page.keyboard.press('Escape');
    await waitScene(page, 'Title');
    await click('Title', { text: 'Credits|Créditos' }, 'Credits', 'título → Créditos');
    await click('Credits', { center: true }, 'Title', 'créditos → clic → título');
    await click('Title', { text: 'Options|Opciones' }, 'Options', 'título → Opciones');
    await click('Options', { text: 'Back|Volver' }, 'Title', 'Opciones → Volver → título');
    await click('Title', { text: 'Continue|Continuar' }, 'Map', 'título → Continuar → mapa');
    // Borrar la partida desde Opciones (dos clics) y empezar otra vez (borrar deja una partida nueva guardada).
    await page.keyboard.press('Escape');
    await waitScene(page, 'Title');
    await click('Title', { text: 'Options|Opciones' }, 'Options', 'título → Opciones (otra vez)');
    await clickOn(page, 'Options', { text: 'Delete save|Borrar partida' });
    await sleep(300);
    await click('Options', { text: 'Delete save|Borrar partida' }, 'Title', 'Opciones → Borrar partida (dos clics) → título');
    await click('Title', { text: 'New game|Nueva partida' }, 'Story', 'título → Nueva partida → prólogo');
    await page.evaluate(() => localStorage.clear());
    await page.close();
  }

  try {
    await mouseTour();

    // 1) Título → Nueva partida → Prólogo (salteado) → Mapa → nivel 1 → LevelExit → Nivel completado → Mapa.
    // (?debug=1, sin `level`, para poder teletransportar a Kerana sin cambiar el flujo Título → Mapa.)
    const title = await open('/?debug=1');
    // Por estado: con 1500 ms fijos, si la carga iba lenta el Enter se perdía (falló una vez en S18).
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Title') ?? false, { timeout: 20000 });
    await sleep(500);
    await title.screenshot({ path: join(SHOTS, 'title.png') });
    // S37: antes del primer gesto el navegador no deja sonar: la pista queda pedida y nada se rompe.
    const preGesture = await audioState(title);
    check(preGesture?.wanted === 'title' && preGesture.playing === null && !preGesture.gestured, `música: el título pide su pista y espera el primer gesto (${JSON.stringify(preGesture)})`);
    // Las diez pistas y sus peleas se generan, parejas, sin recortar y por debajo de los efectos.
    const rendered = await title.evaluate(() => window.__KERANA_AUDIO__.renderAll());
    const levels = rendered.tracks.map((tr) => tr.rms);
    const spreadDb = 20 * Math.log10(Math.max(...levels) / Math.min(...levels));
    check(
      rendered.tracks.length === 21 && rendered.tracks.every((tr) => tr.seconds > 8 && tr.peak <= 1 && Number.isFinite(tr.rms)) && spreadDb < 1.5,
      `música: 14 pistas (S61: Tau, liberación y sellado; después, los créditos) y 7 variantes de jefe generadas, parejas (${spreadDb.toFixed(2)} dB entre la más fuerte y la más suave)`,
    );
    const sfxLevels = await title.evaluate(() => window.__KERANA_AUDIO__.sfxRms(['jump', 'slash', 'hit', 'hurt', 'bossWarn']));
    const quietestSfx = Math.min(...sfxLevels.map((x) => x.rms));
    const musicLevel = Math.max(...levels) * rendered.musicGain;
    // Al menos 3 dB por debajo del efecto más suave de los que avisan.
    const belowDb = 20 * Math.log10(quietestSfx / musicLevel);
    check(belowDb >= 3, `música por debajo de los efectos: ${belowDb.toFixed(1)} dB bajo el más suave (música ${musicLevel.toFixed(4)} RMS, efecto ${quietestSfx.toFixed(4)})`);
    // S106: las grabaciones de Kenney cargan todas, suenan a la sonoridad del ZzFX que reemplazan y sin silencio al principio.
    const samples = await title.evaluate(() => window.__KERANA_AUDIO__.samples());
    const sampleCount = samples.banks.reduce((n, bk) => n + bk.count, 0);
    const worstDb = Math.max(...samples.banks.flatMap((bk) => bk.lufs.map((l) => Math.abs(l - bk.refLufs))));
    const worstLead = Math.max(...samples.banks.flatMap((bk) => bk.leadMs));
    check(
      samples.missing.length === 0 && samples.banks.length === 19 && sampleCount === 48 && worstDb < 0.5 && worstLead < 25,
      `efectos grabados: ${samples.banks.length} grupos, ${sampleCount} archivos, a ${worstDb.toFixed(2)} dB de su ZzFX, ${worstLead.toFixed(0)} ms de silencio al principio como mucho (faltan: ${samples.missing.join(', ') || 'ninguno'})`,
    );
    // S107: la liberación es un jingle propio, generado con los instrumentos de la música, a la sonoridad de su ZzFX.
    const jingle = samples.jingles.find((j) => j.key === 'liberation');
    check(
      samples.jingles.length === 1 && !!jingle && jingle.seconds > 2.5 && jingle.seconds < 3.5 && Math.abs(jingle.lufs - jingle.refLufs) < 0.5 && jingle.leadMs < 10,
      `jingle de la liberación: ${jingle?.seconds.toFixed(2)} s, a ${jingle ? Math.abs(jingle.lufs - jingle.refLufs).toFixed(2) : '?'} dB de su ZzFX, ${jingle?.leadMs.toFixed(0)} ms de silencio al principio`,
    );
    const inStory = () => title.evaluate(() => window.__KERANA_GAME__?.scene.isActive('Story') ?? false);
    // "Nueva partida" (primer ítem del menú); se repite si el menú todavía no escuchaba.
    for (let t = 0; t < 10000 && !(await inStory()); t += 1000) {
      await title.keyboard.press('Enter');
      for (let w = 0; w < 1000 && !(await inStory()); w += 100) await sleep(100);
    }
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Story') ?? false, { timeout: 10000 });
    check(true, 'Título → Nueva partida → Prólogo');
    await title.bringToFront();
    const storyMusic = await waitMusic(title, 'title');
    check(
      storyMusic?.playing === 'title' && storyMusic.gestured && storyMusic.renderer === 'worker',
      `música: con la primera tecla arranca el canto de Eichu, generado fuera del hilo del juego (${storyMusic?.context}, ${storyMusic?.renderer})`,
    );
    // Mantener Pausa salta el prólogo entero: se mantiene hasta que aparece el mapa (con 700 ms fijos fallaba en máquinas lentas).
    await title.keyboard.down('Escape');
    for (let t = 0; t < 5000 && !(await title.evaluate(() => window.__KERANA_GAME__?.scene.isActive('Map') ?? false)); t += 100) await sleep(100);
    await title.keyboard.up('Escape');
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Map') ?? false, { timeout: 10000 });
    check(true, 'Prólogo → Mapa');
    const mapMusic = await waitMusic(title, 'map');
    check(mapMusic?.playing === 'map', `música: el mapa cambia de pista (${JSON.stringify(mapMusic?.started)})`);
    await sleep(300);
    await title.screenshot({ path: join(SHOTS, 'map.png') });
    await title.keyboard.press('Enter'); // entra al nodo 1 (Paraguarí)
    await title.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    check(true, 'Mapa → nivel 1 listo');
    const l1Music = await waitMusic(title, 'l1');
    check(l1Music?.playing === 'l1' && l1Music.context === 'running', `música: el nivel 1 suena con la suya (${l1Music?.context})`);
    // S61: la pelea y la liberación se generan de antemano, para que los cambios sean fundidos cruzados sin hueco.
    let l1Cached = await audioState(title);
    for (let t = 0; t < 15000 && !['l1_boss', 'liberation'].every((k) => l1Cached?.cached.includes(k)); t += 250) {
      await sleep(250);
      l1Cached = await audioState(title);
    }
    check(['l1_boss', 'liberation'].every((k) => l1Cached?.cached.includes(k)), `música: la pelea y la liberación quedan listas desde el recorrido (${JSON.stringify(l1Cached?.cached)})`);
    // S119: la del nivel suena desde su MP3 en streaming (no queda decodificada en memoria) y la vuelta del bucle entra
    // sin silencio: 3 s antes del punto del bucle, el nivel del bus (AnalyserNode) no baja 40 dB de su mediana por más
    // de 0,5 s (los primeros 300 ms no cuentan: el salto de depuración rellena el búfer).
    check(
      l1Cached?.stream?.key === 'l1' && !l1Cached.generated.includes('l1') && !l1Cached.generated.includes('l1_boss'),
      `música: el nivel 1 suena desde su MP3 en streaming, sin decodificarlo (${JSON.stringify(l1Cached?.stream)}, generadas ${JSON.stringify(l1Cached?.generated)})`,
    );
    // Con la pista ya avanzando (recién pedida, el elemento todavía está bajando el principio).
    for (let t = 0, st = l1Cached; t < 8000 && !(st?.stream && st.stream.position > st.stream.start + 1); t += 200) {
      await sleep(200);
      st = await audioState(title);
    }
    await title.evaluate(() => window.__KERANA_AUDIO__.seekMusic(3));
    const loopLevel = (await title.evaluate(() => window.__KERANA_AUDIO__.watchLevel(6500, 20))) ?? [];
    const loopAfter = await audioState(title);
    const loopWin = loopLevel.filter((x) => x.t >= 300);
    const loopFloor = (loopWin.map((x) => x.rms).sort((a, b) => a - b)[loopWin.length >> 1] ?? 0) * 0.01;
    let loopGap = 0;
    for (let i = 0, since = -1; i < loopWin.length; i++) {
      if (loopWin[i].rms < loopFloor) {
        if (since < 0) since = loopWin[i].t;
        loopGap = Math.max(loopGap, loopWin[i].t - since);
      } else since = -1;
    }
    check(
      // Con el render por software el hilo del juego va cargado: el temporizador mide cada 20 a 70 ms.
      loopAfter?.stream?.loops === 1 && loopWin.length >= 30 && loopGap < 500,
      `música: la vuelta del bucle entra sin silencio (${loopAfter?.stream?.loops} vuelta, hueco más largo ${Math.round(loopGap)} ms en ${loopWin.length} muestras, de vuelta en ${loopAfter?.stream?.position.toFixed(1)} s)`,
    );
    await sleep(500);
    await title.screenshot({ path: join(SHOTS, 'level.png') });
    // Fondos (S12e, S13a): l1_cave solo dentro de las zonas Cave y l1_far solo fuera; en la boca, los dos con un degradado.
    const backdropState = (page) => page.evaluate(() => window.__KERANA_DEBUG__.scene.backdrop.debugState);
    const bgStart = await backdropState(title);
    check(bgStart.images === 2 && bgStart.cave && !bgStart.far, `nivel 1: la cueva inicial usa solo el fondo de cueva (${JSON.stringify({ ...bgStart, dusk: undefined, caveLife: undefined })})`);
    // S108: en la cueva inicial laten los cristales y no hay nada del atardecer (ni rayos, ni bruma, ni loros).
    check(
      bgStart.caveLife?.crystals > 0 && bgStart.dusk?.rays === 0 && bgStart.dusk?.wisps === 0 && (bgStart.skyLife?.birds.length ?? 0) === 0,
      `nivel 1: la cueva inicial tiene su vida y nada de afuera (${JSON.stringify({ cave: bgStart.caveLife, rays: bgStart.dusk?.rays, wisps: bgStart.dusk?.wisps })})`,
    );
    // Boca de la cueva inicial (x ≈ 45) y de la cueva de C (x ≈ 230; S19, corrida 40 tiles por la quebrada en S85): cielo y
    // cueva a la vez. S122: sin el degradado del borde; el fondo de cueva llega al borde dentado de la boca en tramos.
    const mouthState = (page) =>
      page.evaluate(() => {
        const s = window.__KERANA_DEBUG__.scene;
        return { parts: s.caveMouthParts.length, visible: s.caveMouthParts.filter((p) => p.visible).length, tinted: s.caveMouthTinted, crops: s.backdrop.caveCropCount };
      });
    for (const [tx, ty] of [
      [45, 11],
      [230, 10],
    ]) {
      await title.evaluate(([x, y]) => window.__KERANA_DEBUG__.player.body.reset(x * 16, y * 16), [tx, ty]);
      // S131: hasta que apoye y la cámara llegue (antes, 1200 ms fijos: a x 230 la cámara recorre 185 tiles).
      const settled = await waitSettled(title);
      const bgMouth = await backdropState(title);
      const mouth = await mouthState(title);
      check(
        settled.settled && bgMouth.cave && bgMouth.far && bgMouth.edges === 0 && mouth.parts === 6 && mouth.crops.visible >= 2 && (mouth.tinted.Ground ?? 0) > 0,
        `nivel 1: en la boca x ${tx} se ven cielo y cueva, la boca dibujada y sin el degradado (${JSON.stringify({ ...bgMouth, dusk: undefined, caveLife: undefined, mouth, settled })})`,
      );
      await title.screenshot({ path: join(SHOTS, `bg-l1-boca-${tx}.png`) });
    }
    await title.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(72 * 16, 8 * 16));
    await sleep(1200);
    const bgSlope = await backdropState(title);
    check(!bgSlope.cave && bgSlope.far, `nivel 1: en la ladera solo el cielo (${JSON.stringify({ ...bgSlope, dusk: undefined, caveLife: undefined })})`);
    // S108: en la ladera, los rayos y la bruma; la vida de la cueva, apagada.
    check(
      bgSlope.dusk?.rays >= 3 && bgSlope.dusk?.wisps > 0 && bgSlope.caveLife?.crystals === 0 && bgSlope.caveLife?.bats.length === 0,
      `nivel 1: en la ladera, rayos y bruma, y nada de la cueva (${JSON.stringify({ dusk: bgSlope.dusk && { ...bgSlope.dusk, skyline: undefined }, cave: bgSlope.caveLife })})`,
    );
    // S87: el cerro va relleno, salvo bajo las zonas Cave (ahí sigue el fondo de cueva).
    const l1Earth = await title.evaluate(() => {
      const e = window.__KERANA_DEBUG__.scene.earth;
      return e ? { slope: e.getTileAt(60, 20) !== null, cave: e.getTileAt(20, 20) !== null || e.getTileAt(260, 20) !== null } : null;
    });
    check(l1Earth?.slope === true && l1Earth?.cave === false, `nivel 1: fondo de tierra en el cerro y no bajo las cuevas (${JSON.stringify(l1Earth)})`);
    await title.screenshot({ path: join(SHOTS, 'bg-l1-ladera.png') });

    // Plumas (S17): se guardan al tocarlas, no reaparecen al volver a entrar y el conteo no baja.
    const featherState = (page) =>
      page.evaluate(() => {
        const scene = window.__KERANA_DEBUG__.scene;
        const save = JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}');
        return {
          hud: scene.feathers,
          onMap: scene.pickups.filter((p) => p.kind === 'pluma' && p.active).map((p) => p.index),
          saved: save.feathers?.l1 ?? null,
        };
      });
    const before = await featherState(title);
    check(before.hud === 0 && before.onMap.join() === '0,1,2', `nivel 1: 3 plumas en el mapa y 0 en el HUD (${JSON.stringify(before)})`);
    // Pluma 0 (S19: en el nicho enrejado de la cueva inicial). Kerana aparece sobre ella.
    await title.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const f = d.scene.pickups.find((p) => p.kind === 'pluma' && p.index === 0);
      d.player.body.reset(f.x, f.y);
    });
    await sleep(800);
    const got = await featherState(title);
    check(got.hud === 1 && got.saved?.join() === 'true,false,false', `nivel 1: la pluma 0 se guarda al tocarla (${JSON.stringify(got)})`);
    // Pausa → Salir al mapa (el último ítem: S39, con chipas por buscar está también "Volver a buscar chipas") → volver a
    // entrar al nodo 1.
    const tap = async (key) => {
      await title.keyboard.down(key);
      await sleep(120);
      await title.keyboard.up(key);
      await sleep(120);
    };
    await tap('Escape');
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Pause') ?? false, { timeout: 5000 });
    const exitIndex = await title.evaluate(() => window.__KERANA_GAME__.scene.getScene('Pause').items.findIndex((i) => i.labelKey === 'pause.exit_to_map'));
    for (let i = 0; i < exitIndex; i++) await tap('ArrowDown');
    await tap('Enter');
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Map') ?? false, { timeout: 10000 });
    await title.evaluate(() => (window.__KERANA_READY__ = false));
    await sleep(500);
    await tap('Enter');
    await title.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(300);
    const again = await featherState(title);
    check(
      again.hud === 1 && again.onMap.join() === '1,2' && again.saved?.join() === 'true,false,false',
      `nivel 1 otra vez: la pluma 0 no reaparece y el conteo no bajó (${JSON.stringify(again)})`,
    );

    // Liberación de Teju Jagua (atajo de depuración): cámara lenta, marca, diálogo, ascenso, don → Nivel completado.
    const isActive = (key) => title.evaluate((k) => window.__KERANA_GAME__?.scene.isActive(k) ?? false, key);
    await title.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    // El diálogo pide 2 pulsaciones por línea (revelar y avanzar); el resto de la secuencia corre sola.
    // S27: solo se aprieta mientras hay diálogo. Espacio también confirma "Nivel completado" y, en el mapa, entra al
    // nivel: si una pulsación caía justo cuando aparecía "Nivel completado", pasaba al mapa y la siguiente volvía a
    // entrar a l1 (falló 2 de 5 corridas; reproducido: Kerana de vuelta en x 9 y Teju Jagua con 12 de vida).
    const inDialogue = () => title.evaluate(() => window.__KERANA_DEBUG__?.scene.dialogueBox?.active ?? false);
    let duckedInDialogue = false;
    let liberationMusic = 'sin ver';
    for (let i = 0; i < PRESS_MAX && !(await isActive('LevelComplete')); i++) {
      if (await inDialogue()) {
        const s = await audioState(title);
        duckedInDialogue ||= s?.ducked === true;
        liberationMusic = `${s?.wanted}/${s?.playing}`;
        await title.keyboard.press('Space');
      }
      await sleep(300);
    }
    check(await isActive('LevelComplete'), 'Jefe vencido → liberación → Nivel completado');
    // S81: la línea del tiempo se ve y la marca de l1 queda guardada.
    const timeShown = await title.evaluate(() => {
      const line = window.__KERANA_GAME__.scene.getScene('LevelComplete').children.getByName('level_complete_time');
      const best = JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}').bestTimes?.l1;
      return { text: line?.visible ? line.text : null, best };
    });
    check(/\d+:\d{2}\.\d{2}/.test(timeShown.text ?? '') && typeof timeShown.best === 'number' && timeShown.best > 0, `nivel 1: "Nivel completado" muestra el tiempo y guarda bestTimes.l1 (${JSON.stringify(timeShown)})`);
    check(duckedInDialogue && liberationMusic === 'liberation/liberation', `música: en la liberación suena el reencuentro, bajo el diálogo (${liberationMusic})`);
    const completeMusic = await waitMusic(title, 'map');
    check(completeMusic?.playing === 'map' && !completeMusic.ducked, 'música: "Nivel completado" vuelve a la del mapa, sin el volumen bajo del diálogo');
    await sleep(300);
    await title.screenshot({ path: join(SHOTS, 'level-complete.png') });
    // Desde 01eec5e, Enter (Siguiente) entra al nivel 2; Pausa vuelve al mapa.
    await title.keyboard.press('Escape');
    await title.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Map') ?? false, { timeout: 10000 });
    check(true, 'Nivel completado → Mapa');
    const freed = await title.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(freed.freed?.includes('teju_jagua') && freed.gifts?.includes('charged_slash'), 'guardado: Teju Jagua liberado y tajo cargado');
    check(freed.feathers?.l1?.join() === 'true,false,false', `guardado: vencer al jefe no pisa las plumas (${JSON.stringify(freed.feathers?.l1)})`);
    await title.close();

    // 1b) ?level=1&boss=1: empieza en la antesala; al entrar a la arena empieza la pelea.
    const bossPage = await open('/?debug=1&level=1&boss=1&god=1');
    await bossPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const bx = await bossPage.evaluate(() => window.__KERANA_DEBUG__.player.x);
    check(bx > 290 * TILE && bx < 314 * TILE, `boss=1 empieza en la antesala (x ${Math.round(bx / TILE)} tiles)`);
    const anteMusic = await audioState(bossPage);
    check(anteMusic?.wanted === 'l1', `música: la antesala sigue con la del nivel, la calma de antes (${anteMusic?.wanted})`);
    await walkIntoArena(bossPage);
    check(await bossPage.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'entrar a la arena cierra la entrada y empieza la pelea');
    const bossMusic = await waitMusic(bossPage, 'l1_boss');
    check(bossMusic?.playing === 'l1_boss', `música: la pelea cambia a la variante tensa (${JSON.stringify(bossMusic?.started)})`);
    // S106: caminando hasta la arena de l1 (el cerro) suenan pasos de piedra, y nada más que de piedra.
    const steps1 = bossMusic?.steps ?? {};
    check((steps1.concrete ?? 0) >= 2 && Object.keys(steps1).every((k) => k === 'concrete'), `pasos: caminando hasta la arena de l1 suenan en piedra (${JSON.stringify(steps1)})`);
    await sleep(6000); // presentación y un par de ataques (god=1: Kerana no recibe daño)
    await bossPage.screenshot({ path: join(SHOTS, 'boss.png') });
    await bossPage.screenshot({ path: join(SHOTS, 'bg-l1-caverna.png') });
    const bgBoss = await backdropState(bossPage);
    check(bgBoss.cave && !bgBoss.far, 'nivel 1: la caverna de Teju Jagua usa solo el fondo de cueva');
    const bstate = await bossPage.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(bstate !== 'waiting', `Teju Jagua ataca (estado ${bstate})`);
    // S61: vencido, la pelea se funde y entra la pieza de la liberación.
    await bossPage.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const freedMusic = await waitMusic(bossPage, 'liberation');
    const order = freedMusic?.started.slice(-2).join(' → ');
    check(freedMusic?.playing === 'liberation' && order === 'l1_boss → liberation', `música: al liberar al hijo cambia otra vez (${order})`);
    // S107: al estallar la marca suena el jingle de la estrella, y la pista entra igual que antes.
    check(freedMusic?.jingles?.join() === 'liberation' && freedMusic.failures.length === 0, `jingle: suena una vez al estallar la marca (${JSON.stringify(freedMusic?.jingles)}, fallas ${freedMusic?.failures.length})`);
    await bossPage.close();

    // 1b2) l1 de punta a punta (S19): el piloto (tools/lib/pilot.mjs, plan en pilot-plans.mjs) maneja a Kerana con las teclas en cada
    // paso del juego: piedra y reja, balsa sobre el pozo 2, ruta baja, hongo, cueva, pozo vertical, arena. Después,
    // la liberación hasta "Nivel completado". god=1 para que un golpe no la tire a un pozo; las caídas se cuentan igual.
    const l1Page = await open('/?debug=1&level=1&god=1');
    await l1Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l1Page, 'l1', 'teju_jagua');
    const l1Info = await l1Page.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      return {
        movers: s.movers.length,
        gates: s.gates.length,
        switches: s.switches.length,
        bouncers: s.bouncers.map((b) => b.motor.state).join(','),
        // Las ya guardadas (la pluma 0 del paso 1) no se crean: en el mapa más las del HUD son 3.
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        // S125: la salida de la cueva inicial es una reja de 4 filas cerrada (x 41, filas 8-11), sin la liana.
        exit: s.gates.filter((g) => g.zone.x === 41 * 16).map((g) => `${g.zone.y / 16}+${g.zone.height / 16}${g.isOpen ? ' abierta' : ''}`).join(),
        exitLiana: s.breakables.some((b) => b.zone.x === 41 * 16),
        // S129: la liana de x 285 es un dibujo; el cuerpo de choque (6 × 48) queda invisible.
        liana: s.breakables
          .filter((b) => b.kind === 'liana')
          .map((b) => `${b.zone.x / 16}:${b.block.visible ? 'visible' : 'oculto'}:${b.block.body.width}x${b.block.body.height}:${b.look.map((o) => o.type).join('+')}`)
          .join(),
      };
    });
    check(
      l1Info.movers === 4 && l1Info.gates === 4 && l1Info.switches === 5 && l1Info.bouncers === 'ready,ready,asleep' && l1Info.feathers === 3,
      `nivel 1: 4 plataformas (S85: la de la quebrada), 4 rejas (S125: la de la salida de la cueva inicial), 5 piedras (S28: la segunda del nicho de la pluma A), hongos de un uso y dormido, 3 plumas (${JSON.stringify(l1Info)})`,
    );
    check(l1Info.liana === '285:oculto:6x48:Image', `nivel 1 (S129): la liana de x 285 dibujada, con su cuerpo de 6 × 48 invisible (${l1Info.liana})`);
    check(l1Info.exit === '8+4' && !l1Info.exitLiana, `nivel 1 (S125): la salida de la cueva inicial es una reja cerrada de 4 filas, sin liana (${l1Info.exit}, liana ${l1Info.exitLiana})`);
    await l1Page.evaluate(installPilot, L1_CHIPAS);
    const pilot = (page) => page.evaluate(() => {
      const p = window.__KERANA_PILOT__;
      return { done: p.done, step: p.step, timeMs: Math.round(p.timeMs), splits: p.splits, respawns: p.respawns, x: Math.round(window.__KERANA_DEBUG__.player.x / 16) };
    });
    // Tope de reloj amplio: el headless a veces va a ≈ 35 fps; el piloto avanza por pasos del juego.
    for (let t = 0; t < 240000 && !(await pilot(l1Page)).done; t += 500) await sleep(500);
    const run1 = await pilot(l1Page);
    const chipas1 = await chipasState(l1Page);
    // S125: el piloto salió de la cueva inicial por la reja de x 41, que la piedra del nicho dejó abierta para siempre.
    const exitOpen = await l1Page.evaluate(() => window.__KERANA_DEBUG__.scene.gates.find((g) => g.zone.x === 41 * 16)?.isOpen);
    check(run1.splits['salida de la cueva x 42'] !== undefined && exitOpen === true, `nivel 1 (S125): el piloto abre la salida con la piedra del nicho y sale por la reja (${run1.splits['salida de la cueva x 42']} ms, abierta ${exitOpen})`);
    check(run1.done && chipas1.hud === 3 && chipas1.door === 'open', `nivel 1: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas1)})`);
    if (chipas1.hud < 3) console.log((await l1Page.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    check(run1.done && run1.respawns === 0, `nivel 1: Kerana cruza el nivel entero sin caer a un pozo (${JSON.stringify(run1)})`);
    if (run1.respawns > 0) await printFalls(l1Page);
    if (!run1.done) {
      await l1Page.screenshot({ path: join(SHOTS, 'l1-piloto-atascado.png') });
      console.log((await l1Page.evaluate(() => window.__KERANA_PILOT__.log)).join('\n'));
    }
    console.log(`  l1 (ruta baja): ${(run1.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run1.splits)}`);
    await l1Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    // Solo con el diálogo abierto (S27, como en el paso 1): Espacio también pasa "Nivel completado".
    for (let i = 0; i < PRESS_MAX && !(await l1Page.evaluate(() => window.__KERANA_GAME__?.scene.isActive('LevelComplete') ?? false)); i++) {
      if (await l1Page.evaluate(() => window.__KERANA_DEBUG__?.scene.dialogueBox?.active ?? false)) await l1Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l1Page.evaluate(() => window.__KERANA_GAME__?.scene.isActive('LevelComplete') ?? false), 'nivel 1 recorrido → liberación → Nivel completado');
    await l1Page.close();

    // 1b3) l1, ruta alta (S19): desde el fuego de x 101, el hongo del hoyo lleva a las repisas; la pluma B paga el salto.
    const l1High = await open('/?debug=1&level=1&god=1');
    await l1High.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l1High, 'l1');
    await l1High.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(102 * 16, 9 * 16));
    await sleep(300);
    const highStart = await l1High.evaluate(() => window.__KERANA_DEBUG__.scene.feathers);
    await l1High.evaluate(installPilot, L1_HIGH);
    const highAt = () => l1High.evaluate(() => ({ step: window.__KERANA_PILOT__.step, hud: window.__KERANA_DEBUG__.scene.feathers, respawns: window.__KERANA_PILOT__.respawns, x: Math.round(window.__KERANA_DEBUG__.player.x / 16) }));
    for (let t = 0; t < 120000 && (await highAt()).x < 186; t += 500) await sleep(500);
    const high = await highAt();
    check(high.x >= 186 && high.hud === highStart + 1 && high.respawns === 0, `nivel 1: la ruta alta llega a la cima con la pluma B (${JSON.stringify(high)})`);
    await l1High.close();

    // 1b4) l1 al rejugar (S19): con el tajo cargado, la onda atraviesa la roca hasta la piedra encerrada y abre la cámara
    // de la pluma C; la piedra temporizada de la cueva inicial abre el nicho de la pluma A.
    const l1Back = await open('/?debug=1&level=1&gifts=all&god=1');
    await l1Back.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const powered = (id) => l1Back.evaluate((k) => window.__KERANA_DEBUG__.scene.switchBoard.isPowered(k), id);
    await l1Back.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(26 * 16 + 4, 12 * 16));
    await sleep(300);
    await l1Back.evaluate(() => (window.__KERANA_DEBUG__.player.motor.facing = 1));
    await l1Back.keyboard.press('KeyX');
    for (let t = 0; t < 3000 && !(await powered('reja_cueva')); t += 50) await sleep(50);
    check(await powered('reja_cueva'), 'nivel 1: el sable enciende la piedra temporizada de la cueva');
    check(!(await powered('reja_salida')), 'nivel 1 (S125): la piedra de abajo abre solo la reja del nicho, no la de la salida');
    // S28: dentro del nicho, la reja se cierra al apagarse la piedra y la segunda piedra (x 39) la vuelve a abrir.
    await l1Back.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(40 * 16 + 8, 6 * 16));
    // S30: tope holgado (se corta por estado): la piedra dura 5 s de juego y con el juego al 62 % del reloj real no se
    // apagaba en 8 s (falla igual en main en este contenedor).
    for (let t = 0; t < 20000 && (await powered('reja_cueva')); t += 100) await sleep(100);
    const closedInside = !(await powered('reja_cueva'));
    await l1Back.evaluate(() => (window.__KERANA_DEBUG__.player.motor.facing = -1));
    await l1Back.keyboard.press('KeyX');
    for (let t = 0; t < 3000 && !(await powered('reja_cueva')); t += 50) await sleep(50);
    check(closedInside && (await powered('reja_cueva')), 'nivel 1: encerrada en el nicho de la pluma A, la piedra de adentro abre la reja');
    // S125: la de adentro abre además la salida (x 41), para siempre: la del nicho se vuelve a cerrar a los 5 s y la salida no.
    check(await powered('reja_salida'), 'nivel 1 (S125): la piedra de adentro abre la reja de la salida');
    for (let t = 0; t < 20000 && (await powered('reja_cueva')); t += 100) await sleep(100);
    check(!(await powered('reja_cueva')) && (await powered('reja_salida')), 'nivel 1 (S125): la reja del nicho se cierra a los 5 s y la de la salida queda abierta');
    const sealedBefore = await powered('reja_camara');
    await l1Back.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(244 * 16 + 10, 22 * 16));
    await sleep(300);
    await l1Back.evaluate(() => (window.__KERANA_DEBUG__.player.motor.facing = -1));
    await l1Back.keyboard.down('KeyX');
    for (let t = 0; t < 10000 && (await l1Back.evaluate(() => window.__KERANA_DEBUG__.player.motor.chargeFraction)) < 1; t += 50) await sleep(50);
    await sleep(100);
    await l1Back.keyboard.up('KeyX');
    for (let t = 0; t < 3000 && !(await powered('reja_camara')); t += 50) await sleep(50);
    check(!sealedBefore && (await powered('reja_camara')), 'nivel 1: la onda del tajo cargado atraviesa la roca y abre la cámara de la pluma C');
    await l1Back.screenshot({ path: join(SHOTS, 'l1-camara.png') });
    await l1Back.close();

    // 1b5) S36: la puerta de la ofrenda, en l1. Con dos chipas y Teju Jagua sin liberar, frente a la puerta no se pasa,
    // Mainumby dice cuántas lleva y la pausa ofrece volver a buscar la que falta: Kerana reaparece en el fuego de antes de
    // ella (x 101). Con la tercera, la puerta se abre y se pasa. Con el hijo ya libre (partida de antes), abierta de entrada.
    const ofr = await open('/?debug=1&level=1&god=1');
    await ofr.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(300);
    const ofrSave = (freed, chipas) =>
      ofr.evaluate(
        (f, c) => {
          const save = JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}');
          save.freed = f ? [...new Set([...(save.freed ?? []), 'teju_jagua'])] : (save.freed ?? []).filter((b) => b !== 'teju_jagua');
          save.feathers = { ...(save.feathers ?? {}), l1: c };
          localStorage.setItem('kerana.save.v1', JSON.stringify(save));
          window.__KERANA_READY__ = false;
        },
        freed,
        chipas,
      );
    const ofrReload = async () => {
      await ofr.reload({ waitUntil: 'load' });
      await ofr.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 20000 });
      await sleep(500);
    };
    const ofrAt = (x, row) =>
      ofr.evaluate(
        (px, r) => {
          const d = window.__KERANA_DEBUG__;
          d.player.body.reset(px * 16 + 8, (r + 1) * 16 - 1);
          d.scene.cameraCtl.snap();
        },
        x,
        row,
      );
    const ofrState = () =>
      ofr.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        const o = d.scene.offering;
        return {
          x: +(d.player.x / 16).toFixed(1),
          feet: Math.round(d.player.body.bottom / 16) - 1,
          hud: d.scene.feathers,
          door: o?.motor.state,
          line: o?.door.line.visible ? o.door.line.text : '',
          canReturn: d.scene.registry.get('chipaReturn') === true,
        };
      });
    await ofrSave(false, [true, false, true]);
    await ofrReload();
    // S39: la pausa ofrece volver desde el inicio del nivel, antes de llegar a la puerta.
    const ofrStart = await ofrState();
    check(ofrStart.canReturn && ofrStart.x < 20 && ofrStart.line === '', `S39: con una chipa por buscar, la pausa ofrece volver desde el inicio, sin haber llegado a la puerta (${JSON.stringify(ofrStart)})`);
    await ofrAt(284, 30);
    await sleep(300);
    await ofr.keyboard.down('ArrowRight');
    for (let t = 0; t < 8000 && !(await ofrState()).line; t += 200) await sleep(200);
    await sleep(800);
    const ofrClosed = await ofrState();
    await ofr.keyboard.up('ArrowRight');
    await ofr.screenshot({ path: join(SHOTS, 'ofrenda-cerrada.png') });
    check(
      ofrClosed.door === 'closed' && ofrClosed.x < 289 && ofrClosed.hud === 2 && ofrClosed.line.includes('2') && ofrClosed.canReturn,
      `puerta de la ofrenda: con dos chipas no se pasa, Mainumby dice cuántas lleva y la pausa ofrece volver (${JSON.stringify(ofrClosed)})`,
    );
    // Pausa → "Volver a buscar chipas" (el segundo ítem cuando aparece).
    await ofr.keyboard.press('Escape');
    await ofr.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Pause') ?? false, { timeout: 5000 });
    await sleep(300);
    const pauseItems = await ofr.evaluate(() => window.__KERANA_GAME__.scene.getScene('Pause').items.map((i) => i.labelKey));
    await ofr.keyboard.press('ArrowDown');
    await sleep(150);
    await ofr.keyboard.press('Enter');
    for (let t = 0; t < 5000 && (await ofr.evaluate(() => window.__KERANA_GAME__?.scene.isActive('Pause') ?? false)); t += 100) await sleep(100);
    await sleep(500);
    const ofrBack = await ofrState();
    check(
      pauseItems[1] === 'pause.chipa_return' && Math.abs(ofrBack.x - 101.5) < 1 && ofrBack.feet === 8 && ofrBack.canReturn,
      `puerta de la ofrenda: "Volver a buscar chipas" deja a Kerana en el fuego de antes de la que falta (${JSON.stringify({ pauseItems, ...ofrBack })})`,
    );
    // La que faltaba (la B, en la ruta alta) y de vuelta a la puerta: la ofrenda la abre.
    await ofrAt(163, 4);
    for (let t = 0; t < 3000 && (await ofrState()).hud < 3; t += 100) await sleep(100);
    await ofrAt(284, 30);
    await sleep(300);
    await ofr.keyboard.down('ArrowRight');
    for (let t = 0; t < 20000 && (await ofrState()).x < 292; t += 200) await sleep(200);
    await ofr.keyboard.up('ArrowRight');
    const ofrOpen = await ofrState();
    await ofr.screenshot({ path: join(SHOTS, 'ofrenda-abierta.png') });
    check(
      ofrOpen.hud === 3 && ofrOpen.door === 'open' && ofrOpen.x >= 292 && !ofrOpen.canReturn,
      `puerta de la ofrenda: con las tres chipas Kerana las entrega y el paso se abre (${JSON.stringify(ofrOpen)})`,
    );
    // Partida de antes de S36: Teju Jagua ya libre y ninguna chipa guardada. La puerta no la deja encerrada.
    await ofrSave(true, [false, false, false]);
    await ofrReload();
    const ofrOld = await ofrState();
    check(ofrOld.door === 'open' && ofrOld.hud === 0, `puerta de la ofrenda: con el hijo ya libre (partida vieja) está abierta de entrada (${JSON.stringify(ofrOld)})`);
    await ofr.close();

    // 1b5) S62: los payeseros de l1 (ladera x 73, cueva x 270). Miran a Kerana y giran si les pasa al otro lado, cargan
    // con el aura encendida y lanzan el payé desde la mano; el sable lo corta; su golpe empuja hacia la zanja, no al pozo
    // 1; la purificación termina sin errores. Sin god=1: el payé tiene que pegar.
    const payPage = await open('/?debug=1&level=1');
    await payPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const payInfo = () =>
      payPage.evaluate(() => {
        const s = window.__KERANA_DEBUG__.scene;
        const pl = window.__KERANA_DEBUG__.player;
        const list = s.enemies.filter((e) => e.def.id === 'payesero' && e.active);
        const near = list.find((e) => Math.abs(e.x - pl.x) < 240);
        const paye = near?.payes.find((p) => p.alive);
        return {
          xs: list.map((e) => Math.floor(e.x / 16)).join(','),
          state: near?.motor.state,
          facing: near?.facing,
          aura: near?.auraLevel,
          paye: paye ? { x: Math.round(paye.x), y: Math.round(paye.y), age: Math.round(paye.ageMs) } : null,
          px: pl.x,
          hearts: pl.health.current,
        };
      });
    const payWait = async (cond, ms = 15000) => {
      let info = await payInfo();
      for (let t = 0; t < ms && !cond(info); t += 50) {
        await sleep(50);
        info = await payInfo();
      }
      return info;
    };
    // S63: cuatro. Los dos de S62 y dos más: la ruta alta de la ladera (x 156) y la repisa del secreto en la cueva (x 282).
    const payXs = async () => (await payInfo()).xs.split(',').map(Number).sort((a, b) => a - b).join(',');
    check((await payXs()) === '73,156,270,282', `payesero: cuatro en l1, ladera x 73 y x 156, cueva x 270 y x 282 (${await payXs()})`);
    // S124: los de l1 son el común, como siempre: carga 900, payé que quita 1, sin brillo en el mbaraka.
    const payCommon = await payPage.evaluate(() =>
      window.__KERANA_DEBUG__.scene.enemies
        .filter((e) => e.def.id === 'payesero')
        .map((e) => ({ strong: e.strong, charge: e.def.telegraphMs, dmg: e.projectileDamage, glow: e.mbarakaLevel !== null })),
    );
    check(
      payCommon.length === 4 && payCommon.every((p) => p.strong === false && p.charge === 900 && p.dmg === 1 && !p.glow),
      `payesero: los de l1 son el común (carga 900, quita 1, sin brillo en el mbaraka) (${JSON.stringify(payCommon)})`,
    );
    // Cada golpe a Kerana y cada caída se anotan dentro del juego: con el contenedor cargado, sondear desde afuera
    // llega tarde (en S62 el chequeo vio dos corazones menos: ya había pegado el segundo payé).
    await payPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const pl = window.__KERANA_DEBUG__.player;
      const log = (window.__PAYE_LOG__ = { hits: [], respawns: [] });
      const take = pl.takeDamage.bind(pl);
      pl.takeDamage = (...args) => {
        const applied = take(...args);
        if (applied) {
          const hit = { x: pl.x, after: null };
          log.hits.push(hit);
          s.time.delayedCall(600, () => (hit.after = pl.x));
        }
        return applied;
      };
      const respawn = s.respawn.bind(s);
      s.respawn = (why) => {
        log.respawns.push(why);
        return respawn(why);
      };
    });
    const payLog = () => payPage.evaluate(() => window.__PAYE_LOG__);
    // En el bloque, entre la zanja y el payesero: la mira y carga con el aura encendida.
    await payPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(71 * 16 + 8, 8 * 16));
    const charging = await payWait((i) => i.state === 'windup' && i.aura > 3);
    check(charging.state === 'windup' && charging.facing === -1, `payesero: mira a Kerana y carga (${JSON.stringify(charging)})`);
    check(charging.aura > 3, `payesero: el aura sube mientras carga, es el aviso (${charging.aura?.toFixed(2)})`);
    const launched = await payWait((i) => i.paye !== null);
    // La punta de la mano: 26 unidades adelante y 46 arriba de los pies (x 73 → 1176 - 26 = 1150; pies en 144).
    check(launched.paye && Math.abs(launched.paye.x - 1150) < 12 && Math.abs(launched.paye.y - 98) < 12, `payesero: el payé sale de la punta de la mano (${JSON.stringify(launched.paye)})`);
    // Le pega (sin god): el empujón la manda hacia la zanja, lejos del pozo 1 (x 76-78), y no cae.
    for (let t = 0; t < 15000 && (await payLog()).hits[0]?.after == null; t += 100) await sleep(100);
    const first = (await payLog()).hits[0];
    check(
      first && first.after !== null && first.after <= first.x && (await payLog()).respawns.length === 0,
      `payesero: el payé la empuja hacia la zanja, no al pozo (x ${(first?.x / 16).toFixed(1)} → ${(first?.after / 16).toFixed(1)}, caídas ${JSON.stringify((await payLog()).respawns)})`,
    );
    // Gira cuando le pasa al otro lado (y Kerana sale enseguida de ahí: detrás de él está el pozo 1).
    const clearPayes = () =>
      payPage.evaluate(() => {
        for (const e of window.__KERANA_DEBUG__.scene.enemies.filter((en) => en.def.id === 'payesero')) for (const p of e.payes) p.alive = false;
      });
    await clearPayes();
    await payPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(75 * 16 + 8, 8 * 16));
    const turned = await payWait((i) => i.facing === 1, 4000);
    await payPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(64 * 16 + 8, 8 * 16));
    check(turned.facing === 1, `payesero: gira para mirarla cuando le pasa al otro lado (${JSON.stringify(turned)})`);
    // El sable corta el payé: Kerana en x 64 mirando al payesero (de más cerca el payé llega todavía alto, por encima
    // del tajo; el mbopi que vuela sobre x 60 se purifica antes para que no la toque). Cuando el payé llega, el juego se congela
    // (así el tajo no depende de lo cargado que esté el contenedor), se aprieta el ataque y se descongela.
    await clearPayes();
    await payPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const pl = window.__KERANA_DEBUG__.player;
      window.__PAYE_CUTS__ = 0;
      window.__PAYE_CLOSE__ = false;
      for (const b of s.enemies.filter((en) => en.def.id === 'mbopi' && Math.abs(en.x - pl.x) < 200)) b.purify();
      const e = s.enemies.find((en) => en.def.id === 'payesero' && Math.floor(en.x / 16) === 73);
      const cut = e.cutProjectiles.bind(e);
      e.cutProjectiles = (r) => {
        const c = cut(r);
        if (c) window.__PAYE_CUTS__++;
        return c;
      };
      pl.health.current = pl.health.max;
      pl.motor.facing = 1;
      window.__PAYE_LOG__.hits.length = 0;
      const close = () => {
        const p = e.payes.find((q) => q.alive);
        if (!p || p.x - pl.x > 34) return;
        s.events.off('postupdate', close);
        window.__KERANA_GAME__.loop.sleep();
        window.__PAYE_CLOSE__ = true;
      };
      s.events.on('postupdate', close);
    });
    for (let t = 0; t < 15000 && !(await payPage.evaluate(() => window.__PAYE_CLOSE__)); t += 50) await sleep(50);
    await payPage.keyboard.down('KeyX');
    await payPage.evaluate(() => window.__KERANA_GAME__.loop.wake());
    await sleep(200);
    await payPage.keyboard.up('KeyX');
    await sleep(600);
    const cuts = await payPage.evaluate(() => window.__PAYE_CUTS__);
    const hitsAfter = (await payLog()).hits.length;
    check(cuts >= 1 && hitsAfter === 0, `payesero: el sable corta el payé y no lastima (${cuts} cortado, ${hitsAfter} golpes)`);
    // La purificación: humo, destello, el aura se apaga y se desvanece; después ya no está. S123: el payesero pide
    // siempre 3 tajos (tope de 1 por golpe): con dos cargados sigue en pie y el tercero lo purifica.
    const strongHits = await payPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      window.__KERANA_DEBUG__.player.body.reset(60 * 16 + 8, 11 * 16);
      const e = s.enemies.find((en) => en.def.id === 'payesero' && Math.floor(en.x / 16) === 73);
      const after = [];
      for (let i = 0; i < 3; i++) {
        e.hit(3, 1);
        after.push(e.purified);
      }
      return after.join();
    });
    check(strongHits === 'false,false,true', `payesero: tres tajos cargados, se purifica en el tercero (${strongHits})`);
    const fadingAt = () =>
      payPage.evaluate(() => {
        const e = window.__KERANA_DEBUG__.scene.enemies.find((en) => en.def.id === 'payesero' && Math.floor(en.x / 16) === 73);
        return e ? { purified: e.purified, aura: e.auraLevel, active: e.active } : null;
      });
    let fading = await fadingAt();
    for (let t = 0; t < 3000 && fading?.active && fading.aura >= 2; t += 50) {
      await sleep(50);
      fading = await fadingAt();
    }
    check(fading?.purified && fading.aura < 2, `payesero: al purificarlo el aura se apaga (${JSON.stringify(fading)})`);
    await sleep(3000);
    check((await payXs()) === '156,270,282', `payesero: purificado, se desvanece y se va (${await payXs()})`);
    // S63: los dos nuevos llegan a donde pasa Kerana y su payé no la tira a un pozo. Ladera: en la primera repisa de la ruta
    // alta (x 151, donde se cae del rebote del hongo). Cueva: en la galería 1, antes del hueco a la galería 2 (x 274).
    for (const [where, kx, feet, px] of [
      ['ruta alta de la ladera', 151, 8, 156],
      ['galería 1 de la cueva', 274, 14, 282],
    ]) {
      await clearPayes();
      await payPage.evaluate(
        (kx, feet) => {
          const s = window.__KERANA_DEBUG__.scene;
          const pl = window.__KERANA_DEBUG__.player;
          for (const en of s.enemies.filter((e) => e.def.id !== 'payesero' && Math.abs(e.x - kx * 16) < 260)) en.purify();
          pl.health.current = pl.health.max;
          window.__PAYE_LOG__.hits.length = 0;
          window.__PAYE_LOG__.respawns.length = 0;
          pl.body.reset(kx * 16 + 8, feet * 16 - 24);
        },
        kx,
        feet,
      );
      const near = () =>
        payPage.evaluate((px) => {
          const e = window.__KERANA_DEBUG__.scene.enemies.find((en) => en.def.id === 'payesero' && Math.floor(en.x / 16) === px);
          return e ? { state: e.motor.state, facing: e.facing } : null;
        }, px);
      let seen = await near();
      for (let t = 0; t < 8000 && seen?.state !== 'windup'; t += 50) {
        await sleep(50);
        seen = await near();
      }
      check(seen?.state === 'windup' && seen.facing === -1, `payesero x ${px}: la mira y carga con Kerana en la ${where} (${JSON.stringify(seen)})`);
      for (let t = 0; t < 12000 && (await payLog()).hits[0]?.after == null; t += 100) await sleep(100);
      const hit = (await payLog()).hits[0];
      check(
        hit && hit.after !== null && hit.after <= hit.x && (await payLog()).respawns.length === 0,
        `payesero x ${px}: el payé la alcanza en la ${where} y la empuja lejos de él, sin caer a un pozo (x ${(hit?.x / 16).toFixed(1)} → ${(hit?.after / 16).toFixed(1)})`,
      );
    }
    await payPage.close();

    // 1b6) S63: los carteles nombran el control del dispositivo en uso y cambian en la misma partida. Con `touch=1` arranca en
    // el celular (los dibujos de los botones en pantalla); una tecla pasa al teclado; un mando (de mentira: navigator.getGamepads)
    // al apretar A pasa a los botones del mando; un botón en pantalla vuelve al táctil.
    const signPage = await open('/?debug=1&level=1&touch=1&god=1');
    await signPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const signText = (key) => signPage.evaluate((k) => window.__KERANA_DEBUG__.scene.signs.find((sg) => sg.key === k)?.text.text, key);
    const nextFrames = () => sleep(400);
    check((await signText('hint.l1.move')) === '◄ ►' && (await signText('hint.l1.jump')) === '▲', `carteles: en el celular, los botones en pantalla (${await signText('hint.l1.move')} / ${await signText('hint.l1.jump')})`);
    await signPage.keyboard.press('KeyA');
    await nextFrames();
    check((await signText('hint.l1.move')) === '← →' && (await signText('hint.l1.jump')) !== '▲', `carteles: una tecla los pasa al teclado (${await signText('hint.l1.move')} / ${await signText('hint.l1.jump')})`);
    await signPage.evaluate(() => {
      const pad = {
        id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
        index: 0,
        connected: true,
        mapping: 'standard',
        // Phaser descarta lecturas más viejas que el mando: la hora va siempre adelante.
        get timestamp() {
          return performance.now() + 1e6;
        },
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      };
      window.__SMOKE_PAD__ = pad;
      navigator.getGamepads = () => [pad, null, null, null];
    });
    await nextFrames();
    check((await signText('hint.l1.jump')) !== 'A', 'carteles: un mando conectado sin tocar no los cambia');
    await signPage.evaluate(() => (window.__SMOKE_PAD__.buttons[0] = { pressed: true, touched: true, value: 1 }));
    await nextFrames();
    await signPage.evaluate(() => (window.__SMOKE_PAD__.buttons[0] = { pressed: false, touched: false, value: 0 }));
    await nextFrames();
    check((await signText('hint.l1.jump')) === 'A' && (await signText('hint.l1.switch'))?.startsWith('X'), `carteles: apretar A en el mando los pasa al mando (${await signText('hint.l1.jump')})`);
    await signPage.evaluate(() => {
      const inputs = window.__KERANA_DEBUG__.scene.inputs;
      inputs.setVirtual('right', true);
      inputs.setVirtual('right', false);
    });
    await nextFrames();
    check((await signText('hint.l1.jump')) === '▲', `carteles: un botón en pantalla los vuelve al táctil (${await signText('hint.l1.jump')})`);
    await signPage.close();

    // 1c) Nivel 2: el mapa carga, ?boss=1 lleva a la antesala y Mbói Tu'i ataca.
    const l2Page = await open('/?debug=1&level=2&boss=1&god=1');
    await l2Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const l2x = await l2Page.evaluate(() => window.__KERANA_DEBUG__.player.x);
    // S24: la antesala se corrió 67 tiles con la zona de ritmo (x 376-395).
    check(l2x > 376 * TILE && l2x < 396 * TILE, `nivel 2 con boss=1 empieza en la antesala (x ${Math.round(l2x / TILE)} tiles)`);
    // Camina hasta que se cierre la arena (islote A): se detiene en cuanto se cierra (tope 15 s, para máquinas lentas).
    await walkIntoArena(l2Page);
    check(await l2Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), "nivel 2: la arena de Mbói Tu'i se cierra");
    await sleep(6000);
    await l2Page.screenshot({ path: join(SHOTS, 'boss-l2.png') });
    const l2state = await l2Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l2state !== 'waiting', `Mbói Tu'i ataca (estado ${l2state})`);
    // Fase 3 forzada: enroscado, camalotes que van y vienen y flores que curan (sin errores en consola).
    const phase3 = await l2Page.evaluate(async () => {
      const boss = window.__KERANA_DEBUG__.scene.boss;
      boss.brain.damage(8);
      boss.onPhaseChanged(boss.brain.phase);
      await new Promise((r) => setTimeout(r, 5000));
      const scene = window.__KERANA_DEBUG__.scene;
      return { phase: boss.brain.phase, flowers: scene.pickups.filter((p) => p.kind === 'yvoty').length, cycling: scene.sinkers.some((s) => s.motor.autoCycle) };
    });
    check(phase3.phase === 2 && phase3.cycling && phase3.flowers > 0, `Mbói Tu'i fase 3: camalotes en ciclo y flores (${JSON.stringify(phase3)})`);
    await l2Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    // El Space del bucle puede saltar "Nivel completado" al mapa justo cuando aparece: ambas cuentan.
    const l2Done = () => l2Page.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l2Done()); i++) {
      if (await dialogueOpen(l2Page)) await l2Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l2Done(), "Mbói Tu'i vencido → liberación → Nivel completado");
    const l2save = await l2Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l2save.freed?.includes('mboi_tui') && l2save.maxHearts === 5, "guardado: Mbói Tu'i liberado y +1 corazón (5)");
    await l2Page.close();

    // 1c2) l2 de punta a punta (S22): el piloto cruza el estero por la ruta principal (roca agrietada, cadenas de camalotes,
    // piedra encerrada y balsa, par de balsas, hongo -> balsa alta, atajo del fardo, ruta baja, hongo dormido, plataforma
    // vertical, hongo de un uso -> balsa alta, la cadena más larga) y después la liberación hasta "Nivel completado".
    // El tajo cargado viene del guardado (l1 ya vencido en los pasos de arriba).
    const l2Run = await open('/?debug=1&level=2&god=1');
    await l2Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l2Run, 'l2', 'mboi_tui', true);
    const l2Info = await l2Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      return {
        charge: window.__KERANA_DEBUG__.player.motor.chargeEnabled,
        movers: s.movers.length,
        // Recorrido vertical: la plataforma se mueve en y (dx = 0).
        vertical: s.movers.filter((m) => m.motor.uy !== 0).length,
        switches: s.switches.length,
        bouncers: s.bouncers.map((b) => b.motor.state).join(','),
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        drawn: s.breakables.every((b) => b.look.length > 0),
        // S134: el agua baja dibujada en pixel art (una imagen con sus cuadros), no el rectángulo celeste.
        shallowArt: s.children.list.some((o) => o.type === 'Image' && o.texture.key.startsWith('shallow-')),
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        // S23: enemigos (el guasu es el ñakurutu en grande) y la red de seguridad (S39: el hueco del premio queda marcado mientras su fardo esté sano).
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        guardianScale: s.enemies.find((e) => e.def.id === 'nakurutu_guasu')?.scaleX,
        bigJakareScale: s.enemies.find((e) => e.def.id === 'jakare_guasu')?.scaleX,
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
      };
    });
    check(
      l2Info.charge &&
        l2Info.movers === 22 &&
        l2Info.vertical === 3 &&
        l2Info.switches === 1 &&
        l2Info.bouncers === 'ready,ready,ready,ready,asleep' &&
        l2Info.rocks === 2 &&
        l2Info.brittle === 7 &&
        l2Info.breakableArt &&
        l2Info.drawn &&
        l2Info.shallowArt &&
        l2Info.checkpoints === 4 &&
        l2Info.feathers === 3 &&
        l2Info.enemies.jakare === 3 &&
        l2Info.enemies.jakare_guasu === 4 &&
        l2Info.bigJakareScale > 1 &&
        l2Info.enemies.nakurutu === 3 &&
        l2Info.enemies.mboi === 4 &&
        l2Info.enemies.nakurutu_guasu === 1 &&
        l2Info.guardianScale > 2 &&
        // S39: con los rompibles sanos se marcan los bolsillos cerrados (tests/trap.test.ts).
        l2Info.traps === 9,
      `nivel 2: 22 plataformas (3 verticales), 1 piedra, 5 hongos, 2 rocas y 7 fardos dibujados, el agua baja dibujada, 4 fuegos, 3 plumas, enemigos con el ñakurutu guasu y 4 jakare guasu, encierros solo en el hueco del premio y el nido del inicio, cerrados por fardos (${JSON.stringify(l2Info)})`,
    );
    // El tajo normal no rompe la roca agrietada del peñasco (x 14-16); el piloto la rompe después con el cargado.
    await l2Run.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(12.5 * 16, 33 * 16);
      d.player.motor.facing = 1;
    });
    await sleep(300);
    await l2Run.screenshot({ path: join(SHOTS, 'l2-rompibles.png') });
    // Chispas del tajo normal (S22): captura durante el golpe.
    await l2Run.keyboard.down('KeyX');
    await sleep(90);
    await l2Run.screenshot({ path: join(SHOTS, 'l2-tajo.png') });
    await l2Run.keyboard.up('KeyX');
    await sleep(600);
    const rockA = () => l2Run.evaluate(() => window.__KERANA_DEBUG__.scene.breakables.find((b) => b.kind === 'rock' && b.zone.x === 14 * 16).broken);
    check((await rockA()) === false, 'nivel 2: el tajo normal no rompe la roca agrietada');
    // S24, zona de ritmo: mientras corre el piloto, cada jakare guasu tiene que asomar solo con las dos balsas de su
    // encuentro juntas (2 tiles de hueco) y nunca con ellas separadas.
    await l2Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const crocs = s.enemies.filter((e) => e.def.id === 'jakare_guasu');
      const rafts = s.movers.filter((m) => m.zone.y === 33 * 16);
      window.__RHYTHM__ = { exposed: 0, apart: 0 };
      s.events.on('postupdate', () => {
        for (const c of crocs) {
          if (c.lurkState !== 'exposed') continue;
          const from = rafts.filter((m) => m.block.x + m.block.width <= c.spawnX).sort((a, b) => b.block.x - a.block.x)[0];
          const to = rafts.filter((m) => m.block.x >= c.spawnX).sort((a, b) => a.block.x - b.block.x)[0];
          window.__RHYTHM__.exposed++;
          if (!from || !to || Math.abs(to.block.x - (from.block.x + from.block.width) - 32) > 1) window.__RHYTHM__.apart++;
        }
      });
    });
    await l2Run.evaluate(installPilot, L2_CHIPAS);
    for (let t = 0; t < 420000 && !(await pilot(l2Run)).done; t += 500) await sleep(500);
    const run2 = await pilot(l2Run);
    const chipas2 = await chipasState(l2Run);
    check(run2.done && chipas2.hud === 3 && chipas2.door === 'open', `nivel 2: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas2)})`);
    if (chipas2.hud < 3) console.log((await l2Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    const rhythm = await l2Run.evaluate(() => window.__RHYTHM__);
    check(rhythm.exposed > 0 && rhythm.apart === 0, `nivel 2: los jakare guasu asoman solo con las balsas de su encuentro juntas (${JSON.stringify(rhythm)})`);
    check(run2.done && run2.respawns === 0, `nivel 2: Kerana cruza el estero entero sin caer al agua (${JSON.stringify(run2)})`);
    if (run2.respawns > 0) await printFalls(l2Run);
    if (!run2.done) {
      await l2Run.screenshot({ path: join(SHOTS, 'l2-piloto-atascado.png') });
      console.log((await l2Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    check(await rockA(), 'nivel 2: el tajo cargado rompe la roca agrietada entera (3 × 4 tiles de un golpe)');
    console.log(`  l2 (ruta principal): ${(run2.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run2.splits)}`);
    // S91: el piloto entró caminando y la arena se trabó. Kerana se queda en el primer camalote (x 405-407) hasta que
    // se hunde y cae al agua: tiene que volver dentro de la arena, a la vista y pudiendo moverse (antes volvía a x 233,
    // afuera de la pared y de la cámara, si el último suelo firme había quedado congelado).
    if (run2.done) {
      const fall = await camaloteFall(l2Run);
      check(
        fall.fighting && fall.fell && fall.inside && fall.visible && fall.moved,
        `nivel 2: cae al agua de un camalote de la arena y vuelve dentro de ella, a la vista y moviéndose (${JSON.stringify(fall)})`,
      );
      if (!fall.inside || !fall.visible) await l2Run.screenshot({ path: join(SHOTS, 'l2-camalote-afuera.png') });
    }
    await l2Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    for (let i = 0; i < PRESS_MAX && !(await l2Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); })); i++) {
      if (await dialogueOpen(l2Run)) await l2Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l2Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); }), 'nivel 2 recorrido → liberación → Nivel completado');
    await l2Run.close();

    // 1c3) l2, ruta alta (S22): desde la repisa del ascenso 1, las pencas en zigzag, el muro de roca agrietada (tajo
    // cargado), la balsa sobre el hueco y la pluma B; y el nido de la ruta baja deja caer su guavirá al romperse.
    const l2High = await open('/?debug=1&level=2&god=1');
    await l2High.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l2High, 'l2');
    await l2High.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(143.5 * 16, 26 * 16));
    await sleep(300);
    const l2HighStart = await l2High.evaluate(() => window.__KERANA_DEBUG__.scene.feathers);
    await l2High.evaluate(installPilot, L2_HIGH);
    for (let t = 0; t < 120000 && !(await pilot(l2High)).done; t += 500) await sleep(500);
    const high2 = await l2High.evaluate(() => ({ done: window.__KERANA_PILOT__.done, hud: window.__KERANA_DEBUG__.scene.feathers, respawns: window.__KERANA_PILOT__.respawns, x: Math.round(window.__KERANA_DEBUG__.player.x / 16), timeMs: Math.round(window.__KERANA_PILOT__.timeMs) }));
    // S23: la pluma B se mudó a la copa (camino del ñakurutu guasu); desde la ruta alta no se alcanza.
    check(high2.done && high2.hud === l2HighStart && high2.respawns === 0, `nivel 2: la ruta alta llega al fuego 2 (sin la pluma B, que está en la copa) (${JSON.stringify(high2)})`);
    const nest = await l2High.evaluate(async () => {
      const scene = window.__KERANA_DEBUG__.scene;
      const g = scene.pickups.find((p) => p.kind === 'guavira' && Math.floor(p.x / 16) === 161);
      const before = g.baseY / 16;
      scene.breakBreakable(scene.breakables.find((b) => b.kind === 'brittle' && b.zone.x === 161 * 16));
      await new Promise((r) => setTimeout(r, 1500));
      return { before, after: g.baseY / 16, y: Math.round(g.y / 16) };
    });
    check(nest.before === 27 && nest.after === 33, `nivel 2: al romper el nido, la guavirá cae al suelo (${JSON.stringify(nest)})`);
    await l2High.close();

    // 1c4) l2, copa del palmar (S23): el camino oculto del ñakurutu guasu. Desde la cima del albardón: muro de roca
    // agrietada, ascensor del tronco hueco, par de balsas de la copa, rama del guardián (se lanza; god=1 no recibe daño)
    // y la pluma B en la repisa de abajo.
    const l2Copa = await open('/?debug=1&level=2&god=1');
    await l2Copa.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l2Copa, 'l2');
    await l2Copa.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(155.5 * 16, 18 * 16);
      // Registra si el guardián deja su rama (aviso y picada) mientras pasa Kerana.
      const g = d.scene.enemies.find((e) => e.def.id === 'nakurutu_guasu');
      window.__GUARD__ = { warned: false, dove: false, spawnY: g.spawnY };
      d.scene.events.on('postupdate', () => {
        if (g.warning) window.__GUARD__.warned = true;
        if (g.y > g.spawnY + 24) window.__GUARD__.dove = true;
      });
    });
    await sleep(300);
    const copaStart = await l2Copa.evaluate(() => window.__KERANA_DEBUG__.scene.feathers);
    await l2Copa.evaluate(installPilot, L2_COPA);
    for (let t = 0; t < 150000 && !(await pilot(l2Copa)).done; t += 500) await sleep(500);
    const copa = await l2Copa.evaluate(() => ({ done: window.__KERANA_PILOT__.done, hud: window.__KERANA_DEBUG__.scene.feathers, respawns: window.__KERANA_PILOT__.respawns, x: Math.round(window.__KERANA_DEBUG__.player.x / 16), timeMs: Math.round(window.__KERANA_PILOT__.timeMs), ...window.__GUARD__ }));
    check(
      copa.done && copa.hud === copaStart + 1 && copa.respawns === 0 && copa.warned && copa.dove,
      `nivel 2: el camino oculto de la copa pasa al ñakurutu guasu (avisa y se lanza) y llega a la pluma B (${JSON.stringify(copa)})`,
    );
    if (!copa.done) console.log((await l2Copa.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    console.log(`  l2 (copa del palmar): ${(copa.timeMs / 1000).toFixed(1)} s de juego desde la cima del albardón hasta el fuego 2`);
    await l2Copa.close();

    // 1c5) El hueco del premio tiene salida (S24): Kerana baja del pilar al hueco (x 234-238), cobra la Luz de Arasy y la
    // guavirá, ve el fardo de la base del pilar desde adentro (en cámara, captura l2-hueco.png), lo rompe con el tajo
    // normal (el que se tiene siempre) y sale por el túnel al pie del ascenso. La red no actúa: ya no es un encierro.
    const l2Hole = await open('/?debug=1&level=2');
    await l2Hole.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const holeState = () =>
      l2Hole.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        const s = d.scene;
        const fardo = s.breakables.find((b) => b.kind === 'brittle' && b.zone.x === 233 * 16);
        return {
          x: +(d.player.body.center.x / 16).toFixed(1),
          feet: +(d.player.body.bottom / 16).toFixed(1),
          immune: d.player.isImmune,
          hearts: d.player.health.current,
          traps: window.__TRAPS__,
          fardo: fardo ? (fardo.broken ? 'roto' : fardo.look.length > 0 ? 'dibujado' : 'sin dibujo') : 'no está',
          // El fardo entra en la cámara con Kerana en el hueco.
          inView: !!fardo && s.cameras.main.worldView.contains(fardo.zone.centerX, fardo.zone.centerY),
          prize: s.pickups.filter((p) => p.active && Math.floor(p.x / 16) >= 234 && Math.floor(p.x / 16) <= 238 && p.y / 16 > 30).length,
          // S39: el piso del hueco (fila 33) está marcado como encierro mientras el fardo siga sano.
          marked: s.trapCells?.[32 * s.map.width + 236] === 1,
          // S131: la red se recalcula en varios cuadros después de romper.
          netReady: !s.trapRecalc.pending,
        };
      });
    await l2Hole.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      window.__TRAPS__ = 0;
      const orig = d.scene.respawn;
      d.scene.respawn = function (reason) {
        if (reason === 'trap') window.__TRAPS__++;
        return orig.call(this, reason);
      };
      d.player.body.reset(231.5 * 16, 26 * 16);
    });
    await sleep(500);
    const holeStart = await holeState();
    // Al hueco caminando desde el pilar, y de pared a pared para cobrar el premio.
    await l2Hole.keyboard.down('ArrowRight');
    for (let t = 0; t < 6000 && (await holeState()).x < 237.5; t += 100) await sleep(100);
    await l2Hole.keyboard.up('ArrowRight');
    await l2Hole.keyboard.down('ArrowLeft');
    for (let t = 0; t < 4000 && (await holeState()).x > 234.6; t += 100) await sleep(100);
    await l2Hole.keyboard.up('ArrowLeft');
    await sleep(300);
    const inHole = await holeState();
    await l2Hole.screenshot({ path: join(SHOTS, 'l2-hueco.png') });
    // Tajo normal hacia el fardo (mirando a la izquierda, pegada a la pared).
    await l2Hole.keyboard.press('KeyX');
    for (let t = 0; t < 2000 && (await holeState()).fardo !== 'roto'; t += 100) await sleep(100);
    for (let t = 0; t < 2000 && !(await holeState()).netReady; t += 50) await sleep(50);
    const broken = await holeState();
    // Sale por el túnel hasta el piso de C1, al pie del ascenso (x < 227).
    await l2Hole.keyboard.down('ArrowLeft');
    for (let t = 0; t < 6000 && (await holeState()).x > 226; t += 100) await sleep(100);
    await l2Hole.keyboard.up('ArrowLeft');
    const out = await holeState();
    check(
      holeStart.fardo === 'dibujado' &&
        holeStart.marked &&
        !broken.marked &&
        inHole.feet === 33 &&
        inHole.immune &&
        inHole.prize === 0 &&
        inHole.inView &&
        broken.fardo === 'roto' &&
        out.x <= 226 &&
        out.feet === 33 &&
        out.traps === 0,
      `nivel 2: el hueco del premio se cobra (Luz y guavirá), el fardo se ve desde adentro, cae con el tajo normal y se sale por el túnel; la red no actúa y, roto el fardo, el hueco deja de estar marcado (${JSON.stringify({ holeStart, inHole, broken, out })})`,
    );
    await l2Hole.close();
    // 1c7) S39: la red en el encierro real de l2, como le pasó a Jose (versión publicada: sin god ni gifts=all; los dones
    // vienen del guardado). Kerana baja del pilar al hueco y no rompe el fardo: corre de pared a pared, salta, usa el
    // salto doble y el dash sin parar. Hasta S38 el modelo daba el fardo por roto y la red no actuaba nunca (12 s sin
    // salir). Ahora la saca a los GAMEPLAY.trap.waitMs (4000) al pilar, con el fardo sano.
    const l2Net = await open('/?debug=1&level=2');
    await l2Net.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const l2NetRun = await l2Net.evaluate(
      () =>
        new Promise((resolve) => {
          const d = window.__KERANA_DEBUG__;
          const s = d.scene;
          const b = d.player.body;
          const kb = s.input.keyboard;
          const keys = { left: kb.addKey(37), right: kb.addKey(39), jump: kb.addKey(32), dash: kb.addKey(67) };
          const set = (k, on) => {
            if (k.isDown === on) return;
            k.isDown = on;
            k.isUp = !on;
            k.emit(on ? 'down' : 'up', k);
          };
          const fardo = () => s.breakables.find((q) => q.zone.x === 233 * 16);
          const out = {
            doubleJump: d.player.motor.doubleJumpEnabled,
            dash: d.player.motor.dashEnabled,
            marked: s.trapCells?.[32 * s.map.width + 236] === 1,
            traps: 0,
            ms: 0,
            jumps: 0,
            doubles: 0,
            dashes: 0,
            topFeet: 99,
            x0: 999,
            x1: 0,
          };
          const orig = s.respawn;
          s.respawn = function (reason) {
            if (reason === 'trap') out.traps++;
            return orig.call(this, reason);
          };
          // Del pilar (x 227-233) hacia el hueco, a la derecha.
          b.reset(231.5 * 16, 26 * 16);
          let f = 0;
          let after = -1;
          let phase = 'ground';
          let inside = false;
          const tick = (_time, delta) => {
            f++;
            if (out.traps > 0) {
              for (const k of Object.values(keys)) set(k, false);
              if (++after < 40) return;
              s.events.off('preupdate', tick);
              Object.assign(out, { x: +(b.center.x / 16).toFixed(1), feet: +(b.bottom / 16).toFixed(1), fardo: fardo()?.broken ? 'roto' : 'sano' });
              resolve(out);
              return;
            }
            // El reloj de la prueba arranca al pisar el fondo del hueco.
            if (!inside) {
              set(keys.right, true);
              if (b.blocked.down && b.bottom / 16 > 32.5) inside = true;
              return;
            }
            out.ms += delta;
            out.topFeet = Math.min(out.topFeet, +(b.bottom / 16).toFixed(2));
            out.x0 = Math.min(out.x0, +(b.center.x / 16).toFixed(1));
            out.x1 = Math.max(out.x1, +(b.center.x / 16).toFixed(1));
            const right = Math.floor(f / 25) % 2 === 0;
            set(keys.right, right);
            set(keys.left, !right);
            // Salta apenas pisa; cerca del ápice suelta y vuelve a apretar (salto doble) y después el dash.
            if (phase === 'ground' && b.blocked.down) {
              set(keys.jump, true);
              out.jumps++;
              phase = 'rise';
            } else if (phase === 'rise' && b.velocity.y > -60) {
              set(keys.jump, false);
              phase = 'double';
            } else if (phase === 'double') {
              set(keys.jump, true);
              out.doubles++;
              phase = 'dash';
            } else if (phase === 'dash' && b.velocity.y > -30) {
              set(keys.dash, true);
              out.dashes++;
              phase = 'fall';
            } else if (phase === 'fall' && b.blocked.down) {
              set(keys.jump, false);
              set(keys.dash, false);
              phase = 'ground';
            }
            if (out.ms > 12000) {
              s.events.off('preupdate', tick);
              for (const k of Object.values(keys)) set(k, false);
              resolve(out);
            }
          };
          s.events.on('preupdate', tick);
        }),
    );
    check(
      l2NetRun.doubleJump &&
        l2NetRun.dash &&
        l2NetRun.marked &&
        l2NetRun.jumps >= 2 &&
        l2NetRun.doubles >= 2 &&
        l2NetRun.x0 < 235 &&
        l2NetRun.x1 > 237.5 &&
        l2NetRun.topFeet > 26 &&
        l2NetRun.traps === 1 &&
        l2NetRun.ms > 3500 &&
        l2NetRun.ms < 5000 &&
        l2NetRun.x >= 227 &&
        l2NetRun.x <= 234 &&
        l2NetRun.feet <= 26.5 &&
        l2NetRun.fardo === 'sano',
      `S39: nivel 2, la red saca a Kerana del hueco del premio sin romper el fardo, moviéndose, saltando y con salto doble y dash (${JSON.stringify(l2NetRun)})`,
    );
    await l2Net.close();

    // 1c6) Ñakurutu con tiro libre (S24): el del poste de C1 (x 204), con Kerana quieta en el piso a 4 tiles y el camino
    // libre, avisa, se lanza y llega hasta ella. Con Kerana al pie del poste (el camino cruza el poste) espera en su lugar.
    const l2Dive = await open('/?debug=1&level=2&god=1');
    await l2Dive.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const diveAt = (kx, ms) =>
      l2Dive.evaluate(
        (kx, ms) =>
          new Promise((resolve) => {
            const d = window.__KERANA_DEBUG__;
            const s = d.scene;
            const n = s.enemies.find((e) => e.def.id === 'nakurutu' && Math.floor(e.spawnX / 16) === 204);
            n.body.reset(n.spawnX, n.spawnY);
            n.diveState = 'perch';
            n.msLeft = 0;
            d.player.body.reset(kx * 16, 33 * 16);
            const out = { warned: false, dove: false, minDist: 99 };
            let left = ms;
            const tick = (_t, delta) => {
              if (n.diveState === 'telegraph') out.warned = true;
              if (n.diveState === 'dive') {
                out.dove = true;
                out.minDist = Math.min(out.minDist, +(Math.hypot(n.x - d.player.x, n.y - d.player.y) / 16).toFixed(2));
              }
              left -= delta;
              if (left > 0 && !(out.dove && n.diveState === 'return')) return;
              s.events.off('postupdate', tick);
              resolve(out);
            };
            s.events.on('postupdate', tick);
          }),
        kx,
        ms,
      );
    const diveFree = await diveAt(200.5, 4000);
    const diveBlocked = await diveAt(203.4, 2500);
    check(
      diveFree.warned && diveFree.dove && diveFree.minDist < 1.5 && !diveBlocked.warned && !diveBlocked.dove,
      `nivel 2: el ñakurutu del poste con tiro libre avisa y se lanza hasta Kerana; con el poste en el medio espera (${JSON.stringify({ diveFree, diveBlocked })})`,
    );
    // Zona de ritmo (S24): captura desde la orilla con el primer jakare guasu afuera (l2-ritmo.png).
    await l2Dive.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(316.5 * 16, 33 * 16));
    const firstOut = () => l2Dive.evaluate(() => window.__KERANA_DEBUG__.scene.enemies.find((e) => e.def.id === 'jakare_guasu').lurkState === 'exposed');
    for (let t = 0; t < 10000 && !(await firstOut()); t += 100) await sleep(100);
    await sleep(200);
    await l2Dive.screenshot({ path: join(SHOTS, 'l2-ritmo.png') });
    await l2Dive.close();

    // 1d) Nivel 3: antesala, cierre de la arena de Moñái, fase 3 forzada (robo) y liberación con salto doble.
    const l3Page = await open('/?debug=1&level=3&boss=1&god=1');
    await l3Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const l3x = await l3Page.evaluate(() => window.__KERANA_DEBUG__.player.x);
    // S25: la antesala se corrió con el rediseño (x 448-477).
    check(l3x > 448 * TILE && l3x < 478 * TILE, `nivel 3 con boss=1 empieza en la antesala (x ${Math.round(l3x / TILE)} tiles)`);
    await walkIntoArena(l3Page);
    check(await l3Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'nivel 3: la arena de Moñái se cierra');
    // S66: la pared llega al suelo. Antes terminaba en la copa del medio (3 tiles arriba) y retrocediendo se salía de la
    // arena en plena pelea: Moñái caía sobre Kerana fuera de cuadro y solo se veía su cuerpo entrando por el borde.
    await l3Page.keyboard.down('ArrowLeft');
    await sleep(1500);
    await l3Page.keyboard.up('ArrowLeft');
    const l3gate = await l3Page.evaluate(() => { const d = window.__KERANA_DEBUG__; return { px: Math.round(d.player.x), left: d.scene.arenaRect.left, fighting: d.scene.fighting }; });
    check(l3gate.fighting && l3gate.px > l3gate.left, `nivel 3: la arena de Moñái queda cerrada en plena pelea (${JSON.stringify(l3gate)})`);
    await sleep(6000);
    await l3Page.screenshot({ path: join(SHOTS, 'boss-l3.png') });
    const l3state = await l3Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l3state !== 'waiting', `Moñái ataca (estado ${l3state})`);
    // S65: «Volver al último fuego» en plena pelea la reinicia (antes seguía con Kerana fuera de la arena y Moñái caía
    // fuera de cuadro: se veía el cuerpo sin la cabeza), y en el intento siguiente la cabeza está en cuadro.
    await l3Page.keyboard.press('Escape');
    for (let t = 0; t < 3000 && !(await l3Page.evaluate(() => window.__KERANA_GAME__.scene.isActive('Pause'))); t += 100) await sleep(100);
    await l3Page.evaluate(() => window.__KERANA_GAME__.scene.getScene('Pause').restart());
    await sleep(300);
    const l3reset = await l3Page.evaluate(() => { const d = window.__KERANA_DEBUG__; return { fighting: d.scene.fighting, state: d.scene.boss.brain.state }; });
    check(!l3reset.fighting && l3reset.state === 'waiting', `nivel 3: volver al último fuego en plena pelea la reinicia (${JSON.stringify(l3reset)})`);
    await walkIntoArena(l3Page);
    await sleep(2200);
    const l3head = await l3Page.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const h = d.scene.boss.head;
      const v = d.scene.cameras.main.worldView;
      return { alpha: h.alpha, visible: h.visible, tex: h.texture.key, head: v.contains(h.x, h.y), kerana: v.contains(d.player.x, d.player.y - 1) };
    });
    check(l3head.alpha === 1 && l3head.visible && l3head.tex === 'monai_head' && l3head.head && l3head.kerana, `segundo intento: la cabeza de Moñái está en cuadro (${JSON.stringify(l3head)})`);
    const l3phase = await l3Page.evaluate(async () => {
      const boss = window.__KERANA_DEBUG__.scene.boss;
      boss.brain.damage(8);
      await new Promise((r) => setTimeout(r, 6000));
      return boss.brain.phase;
    });
    check(l3phase === 2, `Moñái fase 3 sin errores (fase ${l3phase})`);
    // S65: con 1 de vida, el tajo normal (la tecla, con Kerana parada junto a la cola en la ventana del robo) la vence.
    // Hasta S64 la cola quedaba debajo del tajo y la ventana del robo, la mitad de la fase 3, no se podía golpear.
    let l3last = null;
    for (let attempt = 0; attempt < 3 && l3last?.state !== 'defeated'; attempt++) {
      const ready = await l3Page.evaluate(async () => {
        const d = window.__KERANA_DEBUG__;
        const b = d.scene.boss;
        if (b.brain.hp > 1) b.brain.damage(b.brain.hp - 1);
        const steal = b.brain.phaseDef.attacks.find((a) => a.id === 'steal');
        b.brain.queue.length = 0;
        b.brain.queue.push(steal, steal);
        for (let i = 0; i < 600 && !(b.brain.vulnerable && b.exposed === 'tail'); i++) await new Promise((r) => setTimeout(r, 20));
        if (!(b.brain.vulnerable && b.exposed === 'tail')) return false;
        // Como en el juego: Kerana llega cuando la cola ya quedó tirada en el suelo (al abrirse la ventana todavía baja).
        const tail = b.segments[b.segments.length - 1];
        const rest = b.floorY - 3.5; // `restingSegmentY`: suelo − segmentRadius / 2 (gameplay.ts)
        for (let i = 0; i < 40 && Math.abs(tail.y - rest) > 0.5; i++) await new Promise((r) => setTimeout(r, 10));
        if (!b.brain.vulnerable) return false;
        d.player.body.reset(tail.x + 22, b.floorY);
        d.player.motor.facing = -1;
        return true;
      });
      if (!ready) continue;
      await l3Page.keyboard.press('x');
      await sleep(300);
      l3last = await l3Page.evaluate(() => { const b = window.__KERANA_DEBUG__.scene.boss; const t = b.segments[b.segments.length - 1]; return { state: b.brain.state, hp: b.brain.hp, tailY: Math.round(t.y * 10) / 10 }; });
    }
    check(l3last?.state === 'defeated', `Moñái con 1 de vida: el tajo a la cola la vence (${JSON.stringify(l3last)})`);
    if (l3last?.state !== 'defeated') await l3Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    // El Space del bucle puede saltar "Nivel completado" al mapa justo cuando aparece: ambas cuentan.
    const l3Done = () => l3Page.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l3Done()); i++) {
      if (await dialogueOpen(l3Page)) await l3Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l3Done(), 'Moñái vencido → liberación → Nivel completado');
    const l3save = await l3Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l3save.freed?.includes('monai') && l3save.gifts?.includes('double_jump'), 'guardado: Moñái liberado y salto doble');
    await l3Page.close();

    // 1d2) l3 de punta a punta (S25): el piloto cruza el campo por la ruta principal (tacurú agrietado, par de balsas, pencas
    // de la loma, viento en contra, hongo -> ascensor, barra y rama alta, meseta, hongo dormido, pencas en zigzag, copas, la
    // cadena de seis y la zona de ritmo con viento) y después la liberación hasta "Nivel completado".
    const l3Run = await open('/?debug=1&level=3&god=1');
    await l3Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l3Run, 'l3', 'monai');
    // Fondo de tierra (S68, S69, S71): dentro de la meseta va la casilla 15 del suelo (o, desde S111, su variante de la
    // hoja de detalle), no el cielo, con el mismo tinte que Ground en esa celda (el oscurecido empalma sin escalón).
    await l3Run.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(200 * 16, 8 * 16));
    await sleep(1200);
    const l3Earth = await l3Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const e = s.earth;
      const meseta = e ? e.getTilesWithin(184, 9, 39, 25, { isNotEmpty: true }) : [];
      const first = e ? e.tileset[0].firstgid : 0;
      const fillOk = meseta.every((t) => t.index === first + 15 || t.index >= first + 28);
      const variants = meseta.filter((t) => t.index >= first + 28).length;
      const sameTint = meseta.every((t) => t.tint === s.layers.Ground.getTileAt(t.x, t.y)?.tint);
      const tints = new Set(meseta.map((t) => t.tint)).size;
      return { tiles: e ? e.getTilesWithin(0, 0, e.layer.width, e.layer.height, { isNotEmpty: true }).length : 0, meseta: meseta.length, fillOk, variants, sameTint, tints, decals: s.terrainDetailLayer?.getTilesWithin(0, 0, 518, 40, { isNotEmpty: true }).length ?? 0, depth: e?.depth };
    });
    check(
      l3Earth.tiles > 0 && l3Earth.meseta > 0 && l3Earth.fillOk && l3Earth.variants > 0 && l3Earth.sameTint && l3Earth.tints > 2 && l3Earth.decals > 100 && l3Earth.depth === -19,
      `nivel 3: fondo de tierra detrás de la repisa, el relleno con sus variantes y el tinte de Ground, y las calcomanías (S111) (${JSON.stringify(l3Earth)})`,
    );
    await freshLevel(l3Run, 'l3', 'monai');
    const l3Info = await l3Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      return {
        charge: window.__KERANA_DEBUG__.player.motor.chargeEnabled,
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.uy !== 0).length,
        switches: s.switches.length,
        gates: s.gates.length,
        bouncers: s.bouncers.map((b) => b.motor.state).join(','),
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        wind: s.windZones.length,
        // S134: el pasto del viento, matas de pixel art (imágenes) en cada zona.
        windArt: s.windZones.every((w) => w.tufts.length > 0 && w.tufts.every((t) => t.type === 'Image')),
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
      };
    });
    check(
      l3Info.charge &&
        l3Info.movers === 19 &&
        l3Info.vertical === 3 &&
        l3Info.switches === 2 &&
        l3Info.gates === 1 &&
        l3Info.bouncers === 'asleep,ready,ready,ready,asleep,ready' &&
        l3Info.rocks === 2 &&
        l3Info.brittle === 5 &&
        l3Info.breakableArt &&
        l3Info.wind === 12 &&
        l3Info.windArt &&
        l3Info.checkpoints === 4 &&
        l3Info.feathers === 3 &&
        l3Info.enemies.karakara === 9 &&
        l3Info.traps === 0,
      `nivel 3: 19 plataformas (3 verticales), 2 piedras y 1 reja, 6 hongos (S26: el del pozo de salida de la cueva; S36: el dormido de la copa 3), 2 tacurúes agrietados y 5 fardos, 12 zonas de viento con sus matas, 4 fuegos, 3 plumas, 9 karakara, ningún encierro (${JSON.stringify(l3Info)})`,
    );
    // Zona de ritmo: mientras corre el piloto, el viento en contra de cada encuentro sopla cuando las balsas llegan y
    // amaina con ellas juntas (lo mismo que tests/rhythm.test.ts, ahora en el juego).
    await l3Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const zones = s.windZones.filter((z) => z.zone.y === 27 * 16);
      const rafts = s.movers.filter((m) => m.zone.y === 33 * 16 && m.zone.x >= 362 * 16);
      const open = zones.map(() => null);
      window.__WINDS__ = { meetings: 0, calm: 0, startGust: 0 };
      s.events.on('postupdate', (_t, d) => {
        zones.forEach((z, i) => {
          const from = rafts.filter((m) => m.block.x + m.block.width <= z.zone.x + 1).sort((a, b) => b.block.x - a.block.x)[0];
          const to = rafts.filter((m) => m.block.x >= z.zone.right - 1).sort((a, b) => a.block.x - b.block.x)[0];
          const together = to.block.x - (from.block.x + from.block.width) <= 3 * 16 + 0.5;
          if (together && !open[i]) open[i] = { gust: z.cycle.phase === 'gust', calm: 0 };
          if (together && z.cycle.phase === 'calm') open[i].calm += d;
          if (!together && open[i]) {
            const w = window.__WINDS__;
            w.meetings++;
            if (open[i].calm >= 600) w.calm++;
            if (open[i].gust) w.startGust++;
            open[i] = null;
          }
        });
      });
    });
    await l3Run.evaluate(installPilot, L3_CHIPAS);
    for (let t = 0; t < 420000 && !(await pilot(l3Run)).done; t += 500) await sleep(500);
    const run3 = await pilot(l3Run);
    const chipas3 = await chipasState(l3Run);
    check(run3.done && chipas3.hud === 3 && chipas3.door === 'open', `nivel 3: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas3)})`);
    if (chipas3.hud < 3) console.log((await l3Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    check(run3.done && run3.respawns === 0, `nivel 3: Kerana cruza el campo entero sin caer (${JSON.stringify(run3)})`);
    if (run3.respawns > 0) await printFalls(l3Run);
    if (!run3.done) {
      await l3Run.screenshot({ path: join(SHOTS, 'l3-piloto-atascado.png') });
      console.log((await l3Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    const winds3 = await l3Run.evaluate(() => window.__WINDS__);
    // La primera vuelta de cada zona arranca en calma (offsetMs): se acepta un encuentro sin ráfaga por zona.
    check(
      winds3.meetings > 20 && winds3.calm === winds3.meetings && winds3.startGust >= winds3.meetings - 6,
      `nivel 3: en la zona de ritmo el viento sopla cuando llegan las balsas y amaina con ellas juntas (${JSON.stringify(winds3)})`,
    );
    console.log(`  l3 (ruta principal): ${(run3.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run3.splits)}`);
    await l3Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    for (let i = 0; i < PRESS_MAX && !(await l3Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); })); i++) {
      if (await dialogueOpen(l3Run)) await l3Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l3Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); }), 'nivel 3 recorrido → liberación → Nivel completado');
    await l3Run.close();

    // 1d3) l3, el lugar secreto (S25): la cueva del viento. Desde la repisa del ascenso 2: el fardo de la ladera se ve con
    // el ascensor abajo (captura l3-cueva.png), se rompe, los dos pozos de 8 se cruzan solo con la ráfaga a favor, la pluma B
    // está en la cámara y el túnel de abajo devuelve al pie del ascenso. Antes, un salto en calma cae al túnel de abajo.
    const l3Cave = await open('/?debug=1&level=3&god=1');
    await l3Cave.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l3Cave, 'l3');
    const calmJump = await l3Cave.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      const z = d.scene.windZones.find((w) => w.zone.x === 189 * 16);
      d.player.body.reset(186 * 16, 23.3 * 16);
      await new Promise((r) => {
        const f = () => (z.cycle.phase === 'calm' && z.cycle.leftMs > 1400 ? r() : setTimeout(f, 16));
        f();
      });
      return true;
    });
    await l3Cave.evaluate(installPilot, { aim: true, steps: [{ run: 1, untilX: 199 }] });
    for (let t = 0; t < 15000 && !(await pilot(l3Cave)).done; t += 250) await sleep(250);
    const calmEnd = await l3Cave.evaluate(() => window.__KERANA_DEBUG__.player.body.bottom / 16);
    check(calmJump && calmEnd > 30, `nivel 3: en la cueva, el salto en calma no cruza el pozo de 8 y cae al túnel de abajo (pies en la fila ${calmEnd.toFixed(1)})`);
    const caveStart = await l3Cave.evaluate(() => window.__KERANA_DEBUG__.scene.feathers);
    // S36: hasta tres intentos desde la repisa, como una persona. Con el juego lento (≈ 12 FPS) Kerana aterriza del pozo 1
    // lanzada por la ráfaga y no frena en el piso del medio (5 tiles): cae al túnel, que la devuelve al pie, sin la pluma.
    let cave;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await l3Cave.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(178.5 * 16, 23.3 * 16));
      await l3Cave.waitForFunction(() => { const m = window.__KERANA_DEBUG__.scene.movers.find((mv) => mv.zone.x === 181 * 16); return m.motor.pos < 1 && m.motor.waitLeftMs > 300; }, { timeout: 30000, polling: 50 });
      if (attempt === 1) await l3Cave.screenshot({ path: join(SHOTS, 'l3-cueva.png') });
      await l3Cave.evaluate(installPilot, L3_SECRET);
      for (let t = 0; t < 120000 && !(await pilot(l3Cave)).done; t += 500) await sleep(500);
      cave = await l3Cave.evaluate(() => ({ done: window.__KERANA_PILOT__.done, hud: window.__KERANA_DEBUG__.scene.feathers, respawns: window.__KERANA_PILOT__.respawns, x: Math.round(window.__KERANA_DEBUG__.player.x / 16), feet: Math.round(window.__KERANA_DEBUG__.player.body.bottom / 16), timeMs: Math.round(window.__KERANA_PILOT__.timeMs) }));
      cave.attempt = attempt;
      if (cave.hud === caveStart + 1) break;
      console.log((await l3Cave.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    check(
      cave.done && cave.hud === caveStart + 1 && cave.respawns === 0 && cave.feet === 33 && cave.x < 184,
      `nivel 3: la cueva del viento se cruza con la ráfaga a favor, paga la pluma B y devuelve al pie del ascenso (${JSON.stringify(cave)})`,
    );
    console.log(`  l3 (cueva del viento): ${(cave.timeMs / 1000).toFixed(1)} s de juego desde la repisa del ascenso 2 hasta volver al pie`);
    await l3Cave.close();

    // 1d4) l3, el pozo de salida de la cueva (S26): desde el túnel de abajo, la cámara de la pluma B queda 7 filas arriba
    // (el salto doble sube 6). En el fondo del pozo, 3 filas hundido, hay un hongo: solo no alcanza (10 filas); con el
    // salto doble en el ápice y un dash hacia la cámara, sí. Física real del juego: se manejan las teclas cuadro a cuadro.
    // Una página por intento (el estado del anterior no se arrastra).
    const shaftTry = async (useDouble) => {
      const l3Shaft = await open('/?debug=1&level=3&god=1&gifts=all');
      await l3Shaft.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
      await sleep(500);
      const result = await l3Shaft.evaluate(
        (useDouble) =>
          new Promise((resolve) => {
            const d = window.__KERANA_DEBUG__;
            const scene = d.scene;
            const p = d.player;
            const kb = scene.input.keyboard;
            const keys = { left: kb.addKey(37), right: kb.addKey(39), jump: kb.addKey(32), dash: kb.addKey(67) };
            const held = {};
            const set = (name, on) => {
              if (!!held[name] === on) return;
              const k = keys[name];
              k.isDown = on;
              k.isUp = !on;
              k.emit(on ? 'down' : 'up', k);
              held[name] = on;
            };
            p.body.reset(214.5 * 16, 31 * 16);
            const feathers = scene.feathers;
            const st = { f: 0, top: 99 };
            const step = () => {
              st.f++;
              const vy = p.body.velocity.y;
              if (st.b === undefined && vy < -300) st.b = st.f;
              if (st.b !== undefined && st.apex === undefined && vy >= -20) st.apex = st.f;
              st.top = Math.min(st.top, p.body.bottom / 16);
              const t = st.apex === undefined ? -1 : st.f - st.apex;
              const above = p.body.bottom < 26 * 16 - 1;
              // Al pisar la cámara camina a la izquierda hasta x 212 (pluma B y guavirás) y termina.
              const landed = st.b !== undefined && p.body.blocked.down && st.f - st.b > 10;
              if (landed && st.land === undefined) st.land = { f: st.f, feet: p.body.bottom / 16 };
              const walk = st.land !== undefined && Math.abs(st.land.feet - 26) < 0.1 && st.f - st.land.f < 60;
              const end = st.f > 500 || (landed && !walk);
              // Salto doble en el ápice del rebote. Sobre la cámara (pies arriba de la fila 26) va a la izquierda hasta x 214
              // y frena; el dash, una vez, cerca del ápice del salto doble (en el mismo cuadro lo anularía: el dash pone
              // vy = 0) y solo mientras sigue sobre el pozo (x > 216), para no pasarse al pozo 2 de la cueva.
              const goLeft = st.b !== undefined && above && p.x > 214 * 16;
              set('right', !end && !walk && (st.b === undefined || (above && !goLeft && p.body.velocity.x < -20)));
              set('left', !end && (goLeft || (walk && p.x > 212 * 16)));
              set('jump', !end && useDouble && t >= 0 && t < 20);
              if (useDouble && st.dash === undefined && above && t >= 14 && p.x > 216 * 16) st.dash = st.f;
              set('dash', !end && st.dash !== undefined && st.f - st.dash < 3);
              if (!end) return;
              scene.events.off('preupdate', step);
              resolve({ feet: +(p.body.bottom / 16).toFixed(2), x: +(p.x / 16).toFixed(1), top: +st.top.toFixed(2), feather: scene.feathers - feathers });
            };
            scene.events.on('preupdate', step);
          }),
        useDouble,
      );
      await l3Shaft.close();
      return result;
    };
    const shaftMush = await shaftTry(false);
    // La pluma B puede estar ya en el guardado (la cobra 1d3): se mira dónde queda Kerana.
    check(shaftMush.top > 26 && shaftMush.feet > 26, `nivel 3: el hongo del pozo de salida solo no llega a la cámara (${JSON.stringify(shaftMush)})`);
    const shaftDouble = await shaftTry(true);
    check(
      shaftDouble.feet === 26 && shaftDouble.x >= 210 && shaftDouble.x < 217,
      `nivel 3: hongo + salto doble + dash llegan a la cámara de la pluma B (${JSON.stringify(shaftDouble)})`,
    );

    // 1d5) l4 de punta a punta (S27): el piloto cruza Capiatá por la ruta principal (salto doble, la piedra del techo del
    // corredor del museo, el patio del jagua, el ascenso en zigzag, la despensa y la balsa dormida, el ascensor dormido que
    // enciende la onda a través de la pared, la puerta temporizada del campanario, la cadena de bajada y la galería de las
    // tejas) y después la liberación hasta "Nivel completado". Corre antes de 1e: el guardado tiene el tajo cargado y el
    // salto doble, todavía no el dash (como quien llega a l4).
    const l4Run = await open('/?debug=1&level=4&god=1');
    await l4Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l4Run, 'l4', 'jasy_jatere');
    const l4Info = await l4Run.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      return {
        charge: d.player.motor.chargeEnabled,
        double: d.player.motor.doubleJumpEnabled,
        dash: d.player.motor.dashEnabled,
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.spec.dy !== 0).length,
        oneWay: s.movers.every((m) => !m.solid),
        switches: s.switches.length,
        timed: s.switches.filter((w) => !w.motor.permanent).length,
        gates: s.gates.length,
        cows: s.cows.length,
        guasu: s.cows.filter((c) => c.scaleX > 1).length,
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        tejas: s.fallingHazards.length,
        fog: s.fogZones.length,
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
      };
    });
    check(
      l4Info.charge &&
        l4Info.double &&
        // Decisión del 13 de octubre: el dash también está desde el primer nivel.
        l4Info.dash &&
        l4Info.movers === 20 &&
        l4Info.vertical === 4 &&
        l4Info.oneWay &&
        l4Info.switches === 7 &&
        l4Info.timed === 1 &&
        l4Info.gates === 4 &&
        l4Info.cows === 3 &&
        l4Info.guasu === 1 &&
        l4Info.rocks === 3 &&
        l4Info.brittle === 6 &&
        l4Info.breakableArt &&
        l4Info.tejas === 13 &&
        l4Info.fog === 4 &&
        l4Info.checkpoints === 4 &&
        l4Info.feathers === 3 &&
        l4Info.enemies.jagua === 4 &&
        l4Info.enemies.abejas === 4 &&
        l4Info.enemies.vaca_embrujada === 1 &&
        // S72: cuatro Karaí Vosá, guardianes fijos (el del zaguán y tres más).
        l4Info.enemies.karai_vosa === 4 &&
        // S39: con los rompibles sanos se marcan los bolsillos cerrados (tests/trap.test.ts).
        l4Info.traps === 5,
      `nivel 4: 20 plataformas de un solo sentido (4 verticales), 7 piedras (1 temporizada) y 4 rejas, 3 vacas (1 guasu), 3 rocas agrietadas y 6 fardos, 13 tejas, 4 nieblas, 4 fuegos, 3 plumas, 4 jagua, 4 panales, 1 vaca embrujada, 4 Karaí Vosá, encierros solo en bolsillos cerrados por rompibles (${JSON.stringify(l4Info)})`,
    );
    await l4Run.evaluate(installPilot, L4_CHIPAS);
    for (let t = 0; t < 480000 && !(await pilot(l4Run)).done; t += 500) await sleep(500);
    const run4 = await pilot(l4Run);
    const chipas4 = await chipasState(l4Run);
    check(run4.done && chipas4.hud === 3 && chipas4.door === 'open', `nivel 4: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas4)})`);
    if (chipas4.hud < 3) console.log((await l4Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    check(run4.done && run4.respawns === 0, `nivel 4: Kerana cruza Capiatá entera sin caer (${JSON.stringify(run4)})`);
    if (run4.respawns > 0) await printFalls(l4Run);
    if (!run4.done) {
      await l4Run.screenshot({ path: join(SHOTS, 'l4-piloto-atascado.png') });
      console.log((await l4Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    console.log(`  l4 (ruta principal): ${(run4.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run4.splits)}`);
    await l4Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l4RunDone = () => l4Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l4RunDone()); i++) {
      if (await dialogueOpen(l4Run)) await l4Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l4RunDone(), 'nivel 4 recorrido → liberación → Nivel completado');
    await l4Run.close();

    // 1d6) l4, el lugar secreto (S27): el potrero de la vaca guasu. Desde la repisa del ascenso 2: la reja del corral está
    // cerrada y su piedra queda detrás de los barrotes; la onda del tajo cargado pasa entre ellos y la enciende. Adentro,
    // la vaca guasu cruza las espinas con Kerana en el lomo; la pluma B está en el bloque del fondo (salto doble); de
    // vuelta en la vaca, salto doble al henil y por la reja al segundo ascensor, que sube al techo del galpón.
    const l4Cave = await open('/?debug=1&level=4&god=1');
    await l4Cave.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l4Cave, 'l4');
    const corral0 = await l4Cave.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      // body.reset pone los pies (origen 0,5 1): 1 px sobre la repisa.
      d.player.body.reset(221 * 16, 30 * 16 - 1);
      const gate = d.scene.gates.find((g) => g.zone.x === 227 * 16);
      return { closed: !gate.isOpen, feathers: d.scene.feathers };
    });
    await sleep(300);
    await l4Cave.screenshot({ path: join(SHOTS, 'l4-corral.png') });
    await l4Cave.evaluate(installPilot, L4_SECRET);
    for (let t = 0; t < 150000 && !(await pilot(l4Cave)).done; t += 500) await sleep(500);
    const cave4 = await l4Cave.evaluate(() => ({
      done: window.__KERANA_PILOT__.done,
      respawns: window.__KERANA_PILOT__.respawns,
      feathers: window.__KERANA_DEBUG__.scene.feathers,
      open: window.__KERANA_DEBUG__.scene.gates.find((g) => g.zone.x === 227 * 16).isOpen,
      x: Math.round(window.__KERANA_DEBUG__.player.x / 16),
      feet: Math.round(window.__KERANA_DEBUG__.player.body.bottom / 16),
      timeMs: Math.round(window.__KERANA_PILOT__.timeMs),
    }));
    check(
      corral0.closed && cave4.done && cave4.respawns === 0 && cave4.open && cave4.feathers === corral0.feathers + 1 && cave4.feet === 23,
      `nivel 4: la onda abre el corral entre los barrotes, la vaca guasu cruza las espinas, la pluma B y de vuelta al techo del galpón (${JSON.stringify({ ...corral0, ...cave4 })})`,
    );
    if (!cave4.done) console.log((await l4Cave.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    console.log(`  l4 (potrero de la vaca guasu): ${(cave4.timeMs / 1000).toFixed(1)} s de juego desde la repisa del ascenso 2 hasta el techo del galpón`);
    await l4Cave.close();

    // 1d7) l4, las plumas A y C (S27). A: la piedra está encerrada en la pared, detrás del nicho enrejado del patio del
    // jagua. Con el tajo cargado desde el patio, la luz pasa la reja y la pared y la enciende: la reja se abre y la pluma se
    // cobra. C: abajo.
    const l4Niche = await open('/?debug=1&level=4&god=1');
    await l4Niche.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l4Niche, 'l4');
    const niche0 = await l4Niche.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(95 * 16, 35 * 16 - 1);
      return { closed: !d.scene.gates.find((g) => g.zone.x === 96 * 16).isOpen, feathers: d.scene.feathers };
    });
    await sleep(300);
    await l4Niche.evaluate(installPilot, { steps: [{ charge: 1 }, { run: 1, untilX: 98.5 }] });
    for (let t = 0; t < 30000 && !(await pilot(l4Niche)).done; t += 250) await sleep(250);
    const niche = await l4Niche.evaluate(() => ({ done: window.__KERANA_PILOT__.done, open: window.__KERANA_DEBUG__.scene.gates.find((g) => g.zone.x === 96 * 16).isOpen, feathers: window.__KERANA_DEBUG__.scene.feathers }));
    check(
      niche0.closed && niche.done && niche.open && niche.feathers === niche0.feathers + 1,
      `nivel 4: la onda enciende la piedra encerrada en la pared y la reja del nicho se abre: pluma A (${JSON.stringify({ ...niche0, ...niche })})`,
    );
    await l4Niche.close();
    // Pluma C: bajo el techo bajo del campanario (no se salta adentro), una espina (x 304; S36: eran dos, con 4 px de
    // margen para el dash, y ahora la chipa es obligatoria) y la pluma pegada a la pared (x 303). Desde la baldosa libre
    // (x 306), el dash (51 px intangible) llega a la pluma; otro dash vuelve. Tocar la espina devuelve a Kerana (respawn).
    const l4Bell = await open('/?debug=1&level=4&god=1&gifts=all');
    await l4Bell.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l4Bell, 'l4');
    const bell0 = await l4Bell.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      window.__RESPAWNS__ = 0;
      const orig = s.respawn;
      s.respawn = function (reason) {
        window.__RESPAWNS__++;
        return orig.call(this, reason);
      };
      d.player.body.reset(306.6 * 16, 8 * 16 - 1);
      d.player.motor.facing = -1;
      return { dash: d.player.motor.dashEnabled, feathers: s.feathers };
    });
    // S30: espera por estado a que termine el enfriamiento del dash (con el juego más lento que el reloj real, 500 ms
    // fijos no alcanzaban y el segundo dash no salía; también falla así en main en un contenedor más lento).
    const dashKey = async () => {
      await sleep(300);
      for (let t = 0; t < 5000 && (await l4Bell.evaluate(() => window.__KERANA_DEBUG__.player.motor.dashCooldownMs > 0 || !window.__KERANA_DEBUG__.player.body.blocked.down)); t += 50) await sleep(50);
      await l4Bell.keyboard.down('KeyC');
      await sleep(80);
      await l4Bell.keyboard.up('KeyC');
      await sleep(700);
    };
    await dashKey();
    const bellIn = await l4Bell.evaluate(() => ({ x: +(window.__KERANA_DEBUG__.player.x / 16).toFixed(2), feathers: window.__KERANA_DEBUG__.scene.feathers, respawns: window.__RESPAWNS__ }));
    await l4Bell.evaluate(() => {
      window.__KERANA_DEBUG__.player.motor.facing = 1;
    });
    await dashKey();
    const bellOut = await l4Bell.evaluate(() => ({ x: +(window.__KERANA_DEBUG__.player.x / 16).toFixed(2), feet: window.__KERANA_DEBUG__.player.body.bottom / 16, respawns: window.__RESPAWNS__ }));
    check(
      bell0.dash && bellIn.feathers === bell0.feathers + 1 && bellIn.respawns === 0 && bellOut.respawns === 0 && bellOut.x > 306 && bellOut.feet === 8,
      `nivel 4: con el dash, Kerana cruza la espina del campanario, cobra la pluma C y vuelve sin tocarla (${JSON.stringify({ ...bell0, bellIn, bellOut })})`,
    );
    await l4Bell.close();

    // 1d8) l4, la galería de las tejas (S27): parada en la punta delantera de la primera balsa, la teja cruje antes de
    // llegar al muelle y la toca con las balsas juntas (hay que saltar enseguida); parada atrás no la toca. Con god=1 no
    // hay daño: se registra cuándo la teja se cruza con Kerana.
    const l4Tejas = await open('/?debug=1&level=4&god=1');
    await l4Tejas.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const tejaRide = (offsetTiles) =>
      l4Tejas.evaluate(
        (offsetTiles) =>
          new Promise((resolve) => {
            const d = window.__KERANA_DEBUG__;
            const s = d.scene;
            const p = d.player;
            const raft = s.movers.find((m) => m.zone.x === 378 * 16);
            const tejas = s.fallingHazards.filter((h) => Math.abs(h.sprite.x - 383.5 * 16) < 20 || Math.abs(h.sprite.x - 384.5 * 16) < 20);
            const out = { offsetTiles, arrive: null, warn: null, hit: null, leave: null };
            let t = 0;
            let total = 0;
            let placed = false;
            const orig = s.hurtPlayer.bind(s);
            s.hurtPlayer = (x, dmg) => {
              if (placed && out.hit === null) out.hit = Math.round(t);
              return orig(x, dmg);
            };
            const f = (_time, delta) => {
              t += delta;
              total += delta;
              const mm = raft.motor;
              // Tope (20 s de juego): si algo no pasa, el chequeo falla con lo que haya, sin colgar el smoke.
              if (total > 20000 && out.leave === null) out.leave = -1;
              if (!placed && out.leave === null) {
                // Espera a que la balsa esté por salir de su origen y sube a Kerana.
                if (mm.pos < 1 && mm.waitLeftMs > 0 && mm.waitLeftMs < 250 && tejas.every((h) => h.state === 'hanging')) {
                  p.body.reset(raft.block.x + 8 + offsetTiles * 16, raft.block.y - 1);
                  placed = true;
                  t = 0;
                }
                return;
              }
              if (placed && out.arrive === null && mm.pos >= mm.length - 0.5) out.arrive = Math.round(t);
              if (placed && out.warn === null && tejas.some((h) => h.state === 'warning')) out.warn = Math.round(t);
              if (out.arrive !== null && out.leave === null && mm.pos < mm.length - 0.5) out.leave = Math.round(t);
              if (out.leave !== null) {
                s.events.off('postupdate', f);
                s.hurtPlayer = orig;
                // Al muelle de salida: si sigue en la balsa, vuelve a soltar las tejas en cada vuelta y nunca están
                // todas colgadas para la prueba siguiente.
                p.body.reset(371 * 16, 33 * 16 - 1);
                resolve(out);
              }
            };
            s.events.on('postupdate', f);
          }),
        offsetTiles,
      );
    const tejaFront = await tejaRide(2);
    await sleep(7000);
    const tejaBack = await tejaRide(0);
    check(
      tejaFront.warn < tejaFront.arrive && tejaFront.hit !== null && tejaFront.hit - tejaFront.arrive >= 500 && tejaFront.hit < tejaFront.leave && tejaBack.hit === null,
      `nivel 4: en la galería, adelante la teja cruje antes de llegar y cae con las balsas juntas; atrás no toca (${JSON.stringify({ tejaFront, tejaBack })})`,
    );
    await l4Tejas.close();

    // 1e) Nivel 4: antesala, cierre de la arena de Jasy Jatere, fase invisible, carrera por el bastón y dash guardado.
    const l4Page = await open('/?debug=1&level=4&boss=1&god=1');
    await l4Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    // S27: la antesala se mide desde la arena (los 20 tiles antes de BossArena), así el chequeo no se desactualiza al
    // rehacer el mapa (S26 lo había corregido a mano para el l4 de Jose, x 256; con el rediseño de S27, x 462-481).
    const l4ante = await l4Page.evaluate(() => ({ x: window.__KERANA_DEBUG__.player.x, arena: window.__KERANA_DEBUG__.scene.arenaRect.x }));
    check(
      l4ante.x > l4ante.arena - 20 * TILE && l4ante.x < l4ante.arena,
      `nivel 4 con boss=1 empieza en la antesala (x ${Math.round(l4ante.x / TILE)} tiles; la arena empieza en x ${l4ante.arena / TILE})`,
    );
    await walkIntoArena(l4Page);
    check(await l4Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'nivel 4: la arena de Jasy Jatere se cierra');
    await sleep(5000);
    await l4Page.screenshot({ path: join(SHOTS, 'boss-l4.png') });
    await l4Page.screenshot({ path: join(SHOTS, 'bg-l4.png') });
    check((await backdropState(l4Page)).images === 1, 'nivel 4: tiene su fondo (l4_far)');
    const l4state = await l4Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l4state !== 'waiting', `Jasy Jatere ataca (estado ${l4state})`);
    const l4phase = await l4Page.evaluate(async () => {
      const boss = window.__KERANA_DEBUG__.scene.boss;
      boss.brain.damage(4);
      await new Promise((r) => setTimeout(r, 6000));
      return { phase: boss.brain.phase, alpha: boss.body.alpha };
    });
    check(l4phase.phase === 1 && l4phase.alpha < 0.5, `Jasy Jatere invisible en la fase 2 (fase ${l4phase.phase}, alpha ${l4phase.alpha})`);
    // Carrera: el golpe final suelta el bastón; Kerana lo toca y gana.
    const l4race = await l4Page.evaluate(async () => {
      const boss = window.__KERANA_DEBUG__.scene.boss;
      boss.brain.damage(boss.brain.hp - 1);
      boss.startRace();
      const started = boss.race.active;
      await new Promise((r) => setTimeout(r, 1200));
      window.__KERANA_DEBUG__.player.body.reset(boss.staff.x, boss.staff.y + 20);
      await new Promise((r) => setTimeout(r, 300));
      return { started, defeated: boss.brain.state === 'defeated' };
    });
    check(l4race.started && l4race.defeated, `carrera por el bastón: Kerana lo toca y gana (${JSON.stringify(l4race)})`);
    // El Space del bucle puede saltar "Nivel completado" al mapa justo cuando aparece: ambas cuentan.
    const l4Done = () => l4Page.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l4Done()); i++) {
      if (await dialogueOpen(l4Page)) await l4Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l4Done(), 'Jasy Jatere vencido → liberación → Nivel completado');
    const l4save = await l4Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l4save.freed?.includes('jasy_jatere') && l4save.gifts?.includes('dash'), 'guardado: Jasy Jatere liberado y Paso de la siesta');
    await l4Page.close();

    // 1e2) l5 de punta a punta (S30): el piloto cruza Canindeyú por la ruta principal (el túnel de raíces con el dash, la
    // cadena de hongos, las ramas que se quiebran, el hongo dormido, la cadena de cinco ascensores, la reja de raíces, el
    // compás de los hongos, el dosel con el salto doble y el dash, la bajada) y después la liberación hasta "Nivel
    // completado". Corre después de 1e: el guardado ya tiene el tajo cargado, el salto doble y el dash (como quien llega a l5).
    const l5Run = await open('/?debug=1&level=5&god=1');
    await l5Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l5Run, 'l5', 'kurupi', true);
    const l5Info = await l5Run.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      const kinds = s.bouncers.reduce((acc, b) => ({ ...acc, [b.motor.kind]: (acc[b.motor.kind] ?? 0) + 1 }), {});
      return {
        charge: d.player.motor.chargeEnabled,
        double: d.player.motor.doubleJumpEnabled,
        dash: d.player.motor.dashEnabled,
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.spec.dy !== 0).length,
        oneWay: s.movers.every((m) => !m.solid),
        switches: s.switches.length,
        gates: s.gates.length,
        bouncers: kinds,
        crumbles: s.crumbles.length,
        crumbleArt: s.crumbles.every((c) => c.art && !c.branch.visible && c.branch.body.width === 48 && c.branch.body.height === 6),
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
      };
    });
    check(
      l5Info.charge &&
        l5Info.double &&
        l5Info.dash &&
        l5Info.movers === L5_COUNTS.movers &&
        l5Info.vertical === L5_COUNTS.vertical &&
        l5Info.oneWay &&
        l5Info.switches === 1 &&
        l5Info.gates === 1 &&
        l5Info.bouncers.normal === L5_COUNTS.normal &&
        l5Info.bouncers.once === L5_COUNTS.once &&
        l5Info.bouncers.sleep === L5_COUNTS.sleep &&
        l5Info.crumbles === L5_COUNTS.crumbles &&
        l5Info.crumbleArt &&
        l5Info.rocks === L5_COUNTS.rocks &&
        l5Info.brittle === L5_COUNTS.brittle &&
        l5Info.breakableArt &&
        l5Info.checkpoints === 4 &&
        l5Info.feathers === 3 &&
        l5Info.enemies.kuati === L5_COUNTS.kuati &&
        l5Info.enemies.kai === L5_COUNTS.kai &&
        l5Info.enemies.mboi_colgante === L5_COUNTS.mboi &&
        l5Info.enemies.yaguarete_ava === L5_COUNTS.yaguarete &&
        // S39: con los rompibles sanos se marcan los bolsillos cerrados (tests/trap.test.ts).
        l5Info.traps === 2,
      `nivel 5: ${L5_COUNTS.movers} plataformas de un solo sentido (${L5_COUNTS.vertical} verticales), 1 piedra y 1 reja, hongos (${L5_COUNTS.normal} normales, ${L5_COUNTS.once} de un uso, ${L5_COUNTS.sleep} dormidos), ${L5_COUNTS.crumbles} ramas que se quiebran, ${L5_COUNTS.rocks} rocas y ${L5_COUNTS.brittle} fardos, 4 fuegos, 3 plumas, ${L5_COUNTS.kuati} kuati, ${L5_COUNTS.kai} ka'i, ${L5_COUNTS.mboi} mbói, ${L5_COUNTS.yaguarete} yaguareté avá, encierros solo en bolsillos cerrados por rompibles (${JSON.stringify(l5Info)})`,
    );
    // S76: el yaguareté avá de la copa 6 nunca pisa algo que no sea terreno (el ascensor del claro) ni deja su copa.
    await l5Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const y = s.enemies.find((e) => e.def.id === 'yaguarete_ava');
      const w = (window.__YAGUARETE__ = { states: [], offTerrain: 0, minBottom: Infinity, maxBottom: -Infinity });
      s.events.on('postupdate', () => {
        if (!y?.active || y.purified) return;
        if (w.states.at(-1) !== y.pounceState) w.states.push(y.pounceState);
        if (y.body.blocked.down || y.body.touching.down) {
          const t = s.layers.Ground.getTileAtWorldXY(y.x, y.body.bottom + 1);
          if (!t || t.index === -1) w.offTerrain++;
        }
        w.minBottom = Math.min(w.minBottom, y.body.bottom);
        w.maxBottom = Math.max(w.maxBottom, y.body.bottom);
      });
    });
    await l5Run.evaluate(installPilot, L5_CHIPAS);
    for (let t = 0; t < 600000 && !(await pilot(l5Run)).done; t += 500) await sleep(500);
    const run5 = await pilot(l5Run);
    const yag5 = await l5Run.evaluate(() => window.__YAGUARETE__);
    check(
      yag5.offTerrain === 0 && yag5.maxBottom <= 14 * TILE && yag5.minBottom >= 14 * TILE - 64,
      `nivel 5: el yaguareté avá nunca pisa una plataforma que se mueve ni deja la copa 6 (${JSON.stringify({ ...yag5, states: yag5.states.slice(0, 12) })})`,
    );
    const chipas5 = await chipasState(l5Run);
    check(run5.done && chipas5.hud === 3 && chipas5.door === 'open', `nivel 5: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas5)})`);
    if (chipas5.hud < 3) console.log((await l5Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    check(run5.done && run5.respawns === 0, `nivel 5: Kerana cruza Canindeyú entera sin caer (${JSON.stringify(run5)})`);
    if (run5.respawns > 0) await printFalls(l5Run);
    if (run5.respawns > 0) console.log((await l5Run.evaluate(() => window.__KERANA_PILOT__.log)).filter((l) => l.startsWith('caída') || l.startsWith('paso')).slice(-40).join('\n'));
    if (!run5.done) {
      await l5Run.screenshot({ path: join(SHOTS, 'l5-piloto-atascado.png') });
      console.log((await l5Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    console.log(`  l5 (ruta principal): ${(run5.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run5.splits)}`);
    await l5Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l5RunDone = () => l5Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l5RunDone()); i++) {
      if (await dialogueOpen(l5Run)) await l5Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l5RunDone(), 'nivel 5 recorrido → liberación → Nivel completado');
    await l5Run.close();

    // 1e3) l5, el lugar secreto (S30): el claro. Desde la copa 6, el ascensor que tapa el hueco baja al claro (la guavirá
    // del hueco, la Luz de Arasy y dos guavirá); el hongo de un uso lanza a la rama de la pluma B; el mismo ascensor sube.
    const l5Cave = await open('/?debug=1&level=5&god=1');
    await l5Cave.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l5Cave, 'l5');
    const claro0 = await l5Cave.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(192 * 16, 14 * 16 - 1);
      return { feathers: d.scene.feathers, pickups: d.scene.pickups.filter((p) => p.active).length };
    });
    await sleep(300);
    await l5Cave.evaluate(installPilot, L5_SECRET);
    for (let t = 0; t < 150000 && !(await pilot(l5Cave)).done; t += 500) await sleep(500);
    const claro = await l5Cave.evaluate(() => ({
      done: window.__KERANA_PILOT__.done,
      respawns: window.__KERANA_PILOT__.respawns,
      feathers: window.__KERANA_DEBUG__.scene.feathers,
      pickups: window.__KERANA_DEBUG__.scene.pickups.filter((p) => p.active).length,
      x: Math.round(window.__KERANA_DEBUG__.player.x / 16),
      feet: Math.round(window.__KERANA_DEBUG__.player.body.bottom / 16),
      timeMs: Math.round(window.__KERANA_PILOT__.timeMs),
    }));
    await l5Cave.screenshot({ path: join(SHOTS, 'l5-claro.png') });
    check(
      claro.done && claro.respawns === 0 && claro.feathers === claro0.feathers + 1 && claro0.pickups - claro.pickups === 5 && claro.feet === 14 && claro.x >= 197,
      `nivel 5: el ascensor del hueco baja al claro, la Luz de Arasy, tres guavirá y la pluma B, y de vuelta a la copa (${JSON.stringify({ ...claro0, ...claro })})`,
    );
    if (!claro.done || claro.respawns > 0) console.log((await l5Cave.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    console.log(`  l5 (el claro): ${(claro.timeMs / 1000).toFixed(1)} s de juego desde la copa 6 hasta volver a ella`);
    await l5Cave.close();

    // 1e4) l5, las plumas A y C (S30). A: sobre la cadena de hongos del karaguatá; se cobra rebotando en el hongo de un uso.
    // C: junto a la chimenea de la copa 7: el hongo, el salto doble en el ápice y el dash cruzan la columna de espinas.
    const l5Feathers = await open('/?debug=1&level=5&god=1');
    await l5Feathers.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l5Feathers, 'l5');
    const featherRun = async (x, row, plan) => {
      const before = await l5Feathers.evaluate(([px, r]) => {
        const d = window.__KERANA_DEBUG__;
        d.player.body.reset(px * 16, r * 16 - 1);
        return d.scene.feathers;
      }, [x, row]);
      await sleep(300);
      await l5Feathers.evaluate(installPilot, plan);
      for (let t = 0; t < 60000 && !(await pilot(l5Feathers)).done; t += 250) await sleep(250);
      const after = await l5Feathers.evaluate(() => ({ done: window.__KERANA_PILOT__.done, respawns: window.__KERANA_PILOT__.respawns, feathers: window.__KERANA_DEBUG__.scene.feathers }));
      if (!after.done || after.respawns > 0) console.log((await l5Feathers.evaluate(() => window.__KERANA_PILOT__.log)).slice(-20).join('\n'));
      return { before, ...after };
    };
    const featherA = await featherRun(35.5, 92, { steps: [{ bounce: [39, 90], via: [[46, 90]], landX: 47, landTop: 92, double: true, afterDouble: true }] });
    check(featherA.done && featherA.respawns === 0 && featherA.feathers === featherA.before + 1, `nivel 5: la pluma A se cobra rebotando en el hongo de un uso de la cadena (${JSON.stringify(featherA)})`);
    // Cae sobre el hongo desde arriba (sin cruzar el hueco del ascensor de la copa 7, que puede estar abajo).
    const featherC = await featherRun(228, 11, { steps: [{ bounce: [227, 13], landX: 231.5, landTop: 14, double: true, dash: true, hold: true }] });
    check(featherC.done && featherC.respawns === 0 && featherC.feathers === featherC.before + 1, `nivel 5: la pluma C se cobra con el hongo, el salto doble y el dash por encima de las espinas (${JSON.stringify(featherC)})`);
    await l5Feathers.close();

    // 1f) Nivel 5: antesala, cierre de la arena de Kurupi, llamado de animales, engaño (fase 3) y +1 corazón.
    const l5Page = await open('/?debug=1&level=5&boss=1&god=1');
    await l5Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    // S30: como en l4, la antesala se mide desde la arena (los 30 tiles antes de BossArena).
    const l5ante = await l5Page.evaluate(() => ({ x: window.__KERANA_DEBUG__.player.x, arena: window.__KERANA_DEBUG__.scene.arenaRect.x }));
    check(
      l5ante.x > l5ante.arena - 30 * TILE && l5ante.x < l5ante.arena,
      `nivel 5 con boss=1 empieza en la antesala (x ${Math.round(l5ante.x / TILE)} tiles; la arena empieza en x ${l5ante.arena / TILE})`,
    );
    await walkIntoArena(l5Page);
    check(await l5Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'nivel 5: la arena de Kurupi se cierra');
    await sleep(5000);
    await l5Page.screenshot({ path: join(SHOTS, 'boss-l5.png') });
    const l5state = await l5Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l5state !== 'waiting', `Kurupi ataca (estado ${l5state})`);
    // Fase 3 forzada: espera a que arme el engaño (copias vivas) sin errores.
    const l5phase = await l5Page.evaluate(async () => {
      const boss = window.__KERANA_DEBUG__.scene.boss;
      boss.brain.damage(8);
      let copies = 0;
      for (let i = 0; i < 80 && copies === 0; i++) {
        await new Promise((r) => setTimeout(r, 100));
        copies = boss.copies.filter((c) => c.alive).length;
      }
      return { phase: boss.brain.phase, copies };
    });
    check(l5phase.phase === 2 && l5phase.copies === 2, `Kurupi fase 3: se divide en tres (${JSON.stringify(l5phase)})`);
    await l5Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    // El Space del bucle puede saltar "Nivel completado" al mapa justo cuando aparece: ambas cuentan.
    const l5Done = () => l5Page.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l5Done()); i++) {
      if (await dialogueOpen(l5Page)) await l5Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l5Done(), 'Kurupi vencido → liberación → Nivel completado');
    const l5save = await l5Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l5save.freed?.includes('kurupi') && l5save.maxHearts === 6, `guardado: Kurupi liberado y +1 corazón (${l5save.maxHearts})`);
    await l5Page.close();

    // 1g) Nivel 5: el hongo de vuelta al tronco (S30: en el piso bajo los ascensores, x 133-134) hace rebotar a Kerana
    // más alto que un salto al llegar caminando.
    const l5aPage = await open('/?debug=1&level=5&god=1');
    await l5aPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await l5aPage.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(138 * 16, 92 * 16 - 1);
    });
    await sleep(500);
    // La altura la mide el juego (BounceMeter de Kerana, en cada paso): muestrear desde afuera perdía el pico
    // y una ventana fija de tiempo real se quedaba corta cuando el headless va lento. Espera por estado (tope 15 s).
    await l5aPage.keyboard.down('ArrowLeft');
    for (let t = 0; t < 15000 && (await l5aPage.evaluate(() => window.__KERANA_DEBUG__.player.bounceMeter.count)) < 1; t += 50) await sleep(50);
    await l5aPage.keyboard.up('ArrowLeft');
    const l5bounce = Math.round(await l5aPage.evaluate(() => window.__KERANA_DEBUG__.player.bounceMeter.lastHeight));
    check(l5bounce > 90, `nivel 5: el hongo hace rebotar a Kerana (${l5bounce} px)`);
    await l5aPage.close();

    // 1g2) Ni los enemigos ni los pickups son piso (S28 los pickups, S30 los enemigos): con el juego detenido y a paso
    // fijo, un enemigo (o una guavirá) quieto en el aire en una columna libre, Kerana cae a través de él desde 3 tiles más
    // arriba y aprieta saltar justo al tocarlo. Si fuera piso volvería a saltar en el aire (vy −400); sigue cayendo.
    const floorPage = await open('/?debug=1&level=1&god=1');
    await floorPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(800);
    const notFloor = await floorPage.evaluate(() => {
      const T = 16;
      const g = window.__KERANA_GAME__;
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const p = d.player;
      g.loop.sleep();
      // Sin salto doble (el guardado de los pasos anteriores lo trae): saltar en el aire solo es posible si algo es piso.
      p.motor.doubleJumpEnabled = false;
      let now = g.loop.now || performance.now();
      const step = () => {
        now += 1000 / 60;
        g.step(now, 1000 / 60);
      };
      const jump = s.input.keyboard.addKey(32);
      const press = (on) => {
        jump.isDown = on;
        jump.isUp = !on;
        jump.emit(on ? 'down' : 'up', jump);
      };
      // Columna libre: 12 filas de aire y 3 tiles de ancho a cada lado, lejos de las plataformas.
      const W = s.map.widthInPixels / T;
      let col = -1;
      let row0 = -1;
      for (let x = 6; x < W - 6 && col < 0; x++)
        for (let y = 2; y < 14 && col < 0; y++) {
          let free = true;
          for (let dx = -2; dx <= 2 && free; dx++)
            for (let dy = 0; dy < 12 && free; dy++) {
              const px = (x + dx) * T + 8;
              const py = (y + dy) * T + 8;
              if (s.isSolidAt(px, py) || s.movers.some((m) => Math.abs(m.zone.centerX - px) < m.zone.width / 2 + 3 * T && py > m.zone.top - 3 * T && py < m.zone.bottom + 3 * T)) free = false;
            }
          if (free) {
            col = x;
            row0 = y;
          }
        }
      const trial = (obj) => {
        const ex = col * T + 8;
        const ey = (row0 + 7) * T;
        const hold = () => {
          obj.body.reset(ex, ey);
          obj.body.setVelocity(0, 0);
        };
        hold();
        s.events.on('preupdate', hold);
        const top = obj.body.top;
        p.motor.reset();
        p.body.reset(ex, top - 3 * T);
        p.body.setVelocity(0, 0);
        let touched = false;
        let vy = null;
        for (let i = 0, t = -1; i < 90; i++) {
          step();
          if (t < 0 && p.body.bottom >= top + 2) {
            t = i;
            touched = true;
            press(true);
          }
          if (t >= 0 && i === t + 4) {
            vy = Math.round(p.body.velocity.y);
            press(false);
            break;
          }
        }
        s.events.off('preupdate', hold);
        obj.body.reset(-500, -500);
        for (let i = 0; i < 30; i++) step();
        return { kind: obj.def?.id ?? obj.kind, touched, vy };
      };
      const enemy = s.enemies.find((e) => !e.purified && e.active);
      const pickup = s.pickups.find((k) => k.active && k.kind === 'guavira');
      const out = { col, enemy: trial(enemy), pickup: trial(pickup) };
      g.loop.wake();
      return out;
    });
    check(
      notFloor.col > 0 && notFloor.enemy.touched && notFloor.enemy.vy > 0 && notFloor.pickup.touched && notFloor.pickup.vy > 0,
      `ni un enemigo ni una guavirá devuelven el salto al tocarlos cayendo (${JSON.stringify(notFloor)})`,
    );
    await floorPage.close();

    // 1g3) La roca maciza se pinta opaca en la escena real (S120; tests/solidPaint.test.ts mira la cuenta): toda casilla
    // sólida de Ground está entera, o tenue o sin dibujar con el fondo de tierra debajo, y entonces la misma casilla con el
    // mismo tinte (si no, la fila tenue se nota). En l1 pasaba en las cuevas: se veía la imagen de la cueva en la roca.
    for (const id of ['1', '2', '3', '4', '5', '6', '7', 'yvaga']) {
      const rockPage = await open(`/?debug=1&level=${id}&god=1`);
      await rockPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 15000 });
      const rock = await rockPage.evaluate(() => {
        const s = window.__KERANA_DEBUG__.scene;
        const out = { solid: 0, seeThrough: [], mismatch: [] };
        s.layers.Ground.forEachTile((t) => {
          if (t.index === -1) return;
          out.solid++;
          if (t.visible && t.alpha >= 1) return;
          const e = s.earth?.getTileAt(t.x, t.y);
          if (!e || e.index === -1) out.seeThrough.push([t.x, t.y]);
          else if (t.visible && t.alpha > 0 && (e.index !== t.index || e.tint !== t.tint || e.flipX !== t.flipX)) out.mismatch.push([t.x, t.y]);
        });
        return { solid: out.solid, seeThrough: out.seeThrough.length, mismatch: out.mismatch.length, first: [...out.seeThrough, ...out.mismatch].slice(0, 6) };
      });
      check(
        rock.solid > 0 && rock.seeThrough === 0 && rock.mismatch === 0,
        `nivel ${id}: la roca maciza va opaca, ninguna casilla sólida deja ver el fondo (${JSON.stringify(rock)})`,
      );
      await rockPage.close();
    }

    // 1h0) l6 de punta a punta (S31): el piloto cruza Guairá por la ruta principal (la escalera de lajas, la columna de roca,
    // el pozo de la piedra, el hongo de un uso, la segunda escalera, el filo, la grieta con viento, el hongo dormido y las
    // balsas sobre la cascada, las cadenas, LA PERSECUCIÓN de Ao Ao y la cadena de bajada) y después la liberación hasta
    // "Nivel completado". El guardado ya tiene el tajo cargado, el salto doble y el dash.
    const l6Run = await open('/?debug=1&level=6&god=1');
    await l6Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l6Run, 'l6', 'ao_ao', true);
    const l6Info = await l6Run.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      const kinds = s.bouncers.reduce((acc, b) => ({ ...acc, [b.motor.kind]: (acc[b.motor.kind] ?? 0) + 1 }), {});
      return {
        charge: d.player.motor.chargeEnabled,
        double: d.player.motor.doubleJumpEnabled,
        dash: d.player.motor.dashEnabled,
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.spec.dy !== 0).length,
        oneWay: s.movers.every((m) => !m.solid),
        switches: s.switches.length,
        gates: s.gates.length,
        bouncers: kinds,
        crumbles: s.crumbles.length,
        // S129: las ramas de la montaña, dibujadas; el cuerpo de choque, el de siempre (48 × 6) e invisible.
        crumbleArt: s.crumbles.every((c) => c.art && !c.branch.visible && c.branch.body.width === 48 && c.branch.body.height === 6),
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        chase: !!s.chase,
        chasePindos: s.chase ? s.chase.refuges.length : 0,
        waterfalls: s.waterfalls.length,
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
      };
    });
    check(
      l6Info.charge &&
        l6Info.double &&
        l6Info.dash &&
        l6Info.movers === L6_COUNTS.movers &&
        l6Info.vertical === L6_COUNTS.vertical &&
        l6Info.oneWay &&
        l6Info.switches === 1 &&
        l6Info.gates === 1 &&
        l6Info.bouncers.normal === L6_COUNTS.normal &&
        l6Info.bouncers.once === L6_COUNTS.once &&
        l6Info.bouncers.sleep === L6_COUNTS.sleep &&
        l6Info.crumbles === L6_COUNTS.crumbles &&
        l6Info.crumbleArt &&
        l6Info.rocks === L6_COUNTS.rocks &&
        l6Info.brittle === L6_COUNTS.brittle &&
        l6Info.breakableArt &&
        l6Info.checkpoints === 4 &&
        l6Info.feathers === 3 &&
        l6Info.enemies.taitetu === L6_COUNTS.taitetu &&
        l6Info.enemies.karakara === L6_COUNTS.karakara &&
        l6Info.enemies.ao_ao_cria === L6_COUNTS.cria &&
        l6Info.enemies.jaguaru === L6_COUNTS.jaguaru &&
        l6Info.chase &&
        l6Info.chasePindos === L6_COUNTS.chasePindos &&
        l6Info.waterfalls === 1 &&
        // S39: con los rompibles sanos se marcan los bolsillos cerrados (tests/trap.test.ts).
        l6Info.traps === 8,
      `nivel 6: ${L6_COUNTS.movers} plataformas de un solo sentido (${L6_COUNTS.vertical} verticales), 1 piedra y 1 reja, hongos de las tres variantes, ${L6_COUNTS.crumbles} ramas que se quiebran (S129: dibujadas), ${L6_COUNTS.rocks} rocas y ${L6_COUNTS.brittle} fardos, 4 fuegos, 3 plumas, ${L6_COUNTS.taitetu} taitetu, ${L6_COUNTS.karakara} karakara, ${L6_COUNTS.cria} crías, ${L6_COUNTS.jaguaru} jaguarú, la persecución con ${L6_COUNTS.chasePindos} pindó, la cascada, encierros solo en bolsillos cerrados por rompibles (${JSON.stringify(l6Info)})`,
    );
    // Durante la persecución la cámara va fija al borde que avanza (y vuelve a seguir a Kerana al terminar).
    await l6Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      window.__L6_CHASE__ = { started: false, maxLag: 0, ended: false, boundsW: 0 };
      s.events.on('postupdate', () => {
        const c = s.chase;
        const w = window.__L6_CHASE__;
        if (!c) return;
        // Los límites de la cámara quedan en el borde en el mismo cuadro (worldView recién se actualiza al dibujar).
        if (c.motor.phase === 'running') {
          w.started = true;
          const bnd = s.cameras.main.getBounds();
          w.maxLag = Math.max(w.maxLag, Math.abs(bnd.x - c.motor.edgeX), Math.abs(bnd.width - 640));
        }
        // En el cuadro en que termina vuelven los límites del mapa (antes de la arena, que pone los suyos).
        if (c.motor.phase === 'done' && !w.ended) {
          w.ended = true;
          w.boundsW = s.cameras.main.getBounds().width;
        }
      });
    });
    // S77: el Jaguarú del paso bajo la peña no se mueve nunca y late con su propio reloj (abre los ojos y muerde).
    // S78: hay tres (la quebrada, la peña y la gruta). Los otros dos no caminan: lo único que los corre es el empujón
    // de un tajo del piloto (un cuadro, ≈ 2 px; Guard frena en seco), que en la gruta les pega al romper el fardo.
    await l6Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const all = s.enemies.filter((e) => e.def.id === 'jaguaru');
      const j = all.find((e) => Math.floor(e.x / 16) === 88);
      const w = (window.__JAGUARU__ = { found: !!j, count: all.length, x0: j?.x ?? 0, maxShift: 0, othersShift: 0, states: [], cycles: 0 });
      const others = all.filter((e) => e !== j);
      const starts = others.map((e) => [e.x, e.y]);
      s.events.on('postupdate', () => {
        others.forEach((e, i) => {
          if (e.active && !e.purified) {
            w.othersShift = Math.max(w.othersShift, Math.abs(e.x - starts[i][0]), Math.abs(e.y - starts[i][1]));
          }
        });
        if (!j?.active || j.purified) return;
        w.maxShift = Math.max(w.maxShift, Math.abs(j.x - w.x0));
        if (w.states.at(-1) !== j.guardState) {
          if (j.guardState === 'active') w.cycles++;
          w.states.push(j.guardState);
        }
      });
    });
    const l6Pickups = () => l6Run.evaluate(() => window.__KERANA_DEBUG__.scene.pickups.filter((p) => p.active).map((p) => `${p.kind}@${Math.floor(p.x / 16)}`).sort());
    await l6Run.evaluate(installPilot, L6_CHIPAS);
    for (let t = 0; t < 600000 && !(await pilot(l6Run)).done; t += 500) await sleep(500);
    const run6 = await pilot(l6Run);
    const chipas6 = await chipasState(l6Run);
    check(run6.done && chipas6.hud === 3 && chipas6.door === 'open', `nivel 6: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas6)})`);
    if (chipas6.hud < 3) console.log((await l6Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    // Todo lo del camino queda recogido (las guavirá, la Luz de Arasy del fuego 2); quedan las tres plumas y lo de la gruta.
    const l6Left = await l6Pickups();
    const l6Off = ['guavira@151', 'guavira@161', 'luz_arasy@164', 'pluma@154', 'pluma@322', 'pluma@71'];
    check(l6Left.every((k) => l6Off.includes(k)), `nivel 6: la ruta principal recoge todo lo del camino; quedan solo las plumas y lo de la gruta (${JSON.stringify(l6Left)})`);
    check(run6.done && run6.respawns === 0, `nivel 6: Kerana cruza Guairá entera sin caer y sin que Ao Ao la alcance (${JSON.stringify(run6)})`);
    if (run6.respawns > 0) await printFalls(l6Run);
    if (run6.respawns > 0) console.log((await l6Run.evaluate(() => window.__KERANA_PILOT__.log)).filter((l) => l.startsWith('caída') || l.startsWith('paso')).slice(-40).join('\n'));
    if (!run6.done) {
      await l6Run.screenshot({ path: join(SHOTS, 'l6-piloto-atascado.png') });
      console.log((await l6Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    const l6Chase = await l6Run.evaluate(() => ({ ...window.__L6_CHASE__, mapW: window.__KERANA_DEBUG__.scene.map.widthInPixels }));
    check(
      l6Chase.started && l6Chase.ended && l6Chase.maxLag < 0.01 && l6Chase.boundsW === l6Chase.mapW,
      `nivel 6: la persecución larga, la cámara va al borde que avanza y al terminar vuelve a seguir a Kerana (${JSON.stringify(l6Chase)})`,
    );
    const jag6 = await l6Run.evaluate(() => window.__JAGUARU__);
    check(
      jag6.found && jag6.count === L6_COUNTS.jaguaru && jag6.maxShift < 0.5 && jag6.othersShift < 8 && jag6.cycles >= 2 && jag6.states.slice(0, 4).join() === 'idle,telegraph,active,recover',
      `nivel 6: los Jaguarú no se mueven y el de la peña abre los ojos, muerde y los cierra con su propio ritmo (${JSON.stringify({ ...jag6, states: jag6.states.slice(0, 8) })})`,
    );
    console.log(`  l6 (ruta principal): ${(run6.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run6.splits)}`);
    await l6Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l6RunDone = () => l6Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l6RunDone()); i++) {
      if (await dialogueOpen(l6Run)) await l6Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l6RunDone(), 'nivel 6 recorrido → liberación → Nivel completado');
    await l6Run.close();

    // 1h0b) La persecución sin god (S31): quedarse quieta avisa (franja roja) y después Ao Ao la alcanza: 1 corazón y vuelta
    // a la largada (antes del primer pindó la persecución se reinicia). En el pindó 1 el borde se detiene; bajada y quieta,
    // la alcanza y vuelve al pindó.
    const chasePage = await open('/?debug=1&level=6');
    await chasePage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await chasePage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(263 * 16, 16 * 16 - 1));
    await sleep(300);
    const chaseState = () =>
      chasePage.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        const m = d.scene.chase.motor;
        return { phase: m.phase, warn: m.warn, edge: Math.round(m.edgeX), last: m.lastRefugeX, hearts: d.player.health.current, x: +(d.player.body.center.x / 16).toFixed(1), feet: +(d.player.body.bottom / 16).toFixed(1), band: d.scene.chase.band.visible };
      });
    await chasePage.keyboard.down('ArrowRight');
    for (let t = 0; t < 15000 && (await chaseState()).phase !== 'running'; t += 100) await sleep(100);
    await chasePage.keyboard.up('ArrowRight');
    const c0 = await chaseState();
    let sawWarn = false;
    let caught = null;
    for (let t = 0; t < 60000 && !caught; t += 100) {
      const st = await chaseState();
      if (st.warn && st.band) sawWarn = true;
      if (st.hearts < c0.hearts) caught = st;
      await sleep(100);
    }
    if (caught) {
      await sleep(1000);
      caught = await chaseState();
    }
    check(
      c0.phase === 'running' && sawWarn && !!caught && caught.hearts === c0.hearts - 1 && caught.phase === 'idle' && caught.x < 266,
      `nivel 6: quieta en la persecución, primero el aviso y después Ao Ao la alcanza (1 corazón, vuelve a la largada) (${JSON.stringify({ c0, sawWarn, caught })})`,
    );
    // Otra vez, ahora hasta el pindó 1: en su copa el borde se detiene; bajada y quieta, vuelve al pindó.
    await sleep(1500);
    await chasePage.keyboard.down('ArrowRight');
    for (let t = 0; t < 15000 && (await chaseState()).phase !== 'running'; t += 100) await sleep(100);
    await chasePage.keyboard.up('ArrowRight');
    await chasePage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(303.5 * 16, 19 * 16 - 1));
    for (let t = 0; t < 5000 && (await chaseState()).phase !== 'refuge'; t += 100) await sleep(100);
    const r0 = await chaseState();
    await sleep(2000);
    const r1 = await chaseState();
    await chasePage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(306 * 16, 22 * 16 - 1));
    let back = null;
    for (let t = 0; t < 60000 && !back; t += 100) {
      const st = await chaseState();
      if (st.hearts < r1.hearts) back = st;
      await sleep(100);
    }
    // Después de la pausa del golpe (hitStop) el cuerpo ya está donde reapareció.
    if (back) {
      await sleep(1000);
      back = await chaseState();
    }
    check(
      r0.phase === 'refuge' && r1.phase === 'refuge' && r1.edge === r0.edge && !!back && back.hearts === r1.hearts - 1 && Math.abs(back.x - 303.5) < 1.5 && Math.abs(back.feet - 19) < 0.5,
      `nivel 6: en el pindó el borde se detiene; bajada y quieta, Ao Ao la alcanza y vuelve al pindó (${JSON.stringify({ r0, r1, back })})`,
    );
    await chasePage.screenshot({ path: join(SHOTS, 'l6-persecucion.png') });
    await chasePage.close();

    // 1h1) l6, el lugar secreto (S31): la gruta tras la cascada. Desde la cumbre 1 se deja caer por el borde, a través de la
    // cascada, a la cornisa; adentro, la Luz de Arasy, dos guavirá y la columna de fardo con la pluma B encima; vuelve en el
    // ascensor de la cascada.
    const l6Cave = await open('/?debug=1&level=6&god=1');
    await l6Cave.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l6Cave, 'l6');
    const gruta0 = await l6Cave.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(163 * 16, 15 * 16 - 1);
      return { feathers: d.scene.feathers, pickups: d.scene.pickups.filter((p) => p.active).length };
    });
    await sleep(300);
    await l6Cave.evaluate(installPilot, L6_SECRET);
    for (let t = 0; t < 150000 && !(await pilot(l6Cave)).done; t += 500) await sleep(500);
    const gruta = await l6Cave.evaluate(() => ({
      done: window.__KERANA_PILOT__.done,
      respawns: window.__KERANA_PILOT__.respawns,
      feathers: window.__KERANA_DEBUG__.scene.feathers,
      pickups: window.__KERANA_DEBUG__.scene.pickups.filter((p) => p.active).length,
      x: Math.round(window.__KERANA_DEBUG__.player.x / 16),
      feet: Math.round(window.__KERANA_DEBUG__.player.body.bottom / 16),
      timeMs: Math.round(window.__KERANA_PILOT__.timeMs),
    }));
    await l6Cave.screenshot({ path: join(SHOTS, 'l6-gruta.png') });
    check(
      // De vuelta arriba: los pies en la cumbre (fila 15) o un poco más arriba si justo salta (la gruta está en la 26).
      gruta.done && gruta.respawns === 0 && gruta.feathers === gruta0.feathers + 1 && gruta0.pickups - gruta.pickups === 4 && gruta.feet <= 15 && gruta.x <= 165,
      `nivel 6: tras la cascada, la gruta: la Luz de Arasy, dos guavirá y la pluma B (rompiendo la columna), y de vuelta a la cumbre en el ascensor (${JSON.stringify({ ...gruta0, ...gruta })})`,
    );
    if (!gruta.done) console.log((await l6Cave.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    console.log(`  l6 (la gruta): ${(gruta.timeMs / 1000).toFixed(1)} s de juego desde la cumbre 1 hasta volver a ella`);
    await l6Cave.close();

    // 1h2) l6, las plumas A y C (S31). A: en el fondo de la quebrada, tajo cargado a la columna de roca y la pluma del
    // nicho. C: en la persecución, del pindó 1 a la cornisa alta (salto doble), el dash por encima de la espina y la pluma,
    // sin que Ao Ao la alcance.
    const l6Feathers = await open('/?debug=1&level=6&god=1');
    await l6Feathers.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l6Feathers, 'l6');
    const l6FeatherRun = async (x, row, plan) => {
      const before = await l6Feathers.evaluate(([px, r]) => {
        const d = window.__KERANA_DEBUG__;
        d.player.body.reset(px * 16, r * 16 - 1);
        return d.scene.feathers;
      }, [x, row]);
      await sleep(300);
      await l6Feathers.evaluate(installPilot, plan);
      for (let t = 0; t < 90000 && !(await pilot(l6Feathers)).done; t += 250) await sleep(250);
      const after = await l6Feathers.evaluate(() => ({ done: window.__KERANA_PILOT__.done, respawns: window.__KERANA_PILOT__.respawns, feathers: window.__KERANA_DEBUG__.scene.feathers }));
      if (!after.done || after.respawns > 0) console.log((await l6Feathers.evaluate(() => window.__KERANA_PILOT__.log)).slice(-20).join('\n'));
      return { before, ...after };
    };
    const l6A = await l6FeatherRun(66, 62, L6_FEATHER_A);
    check(l6A.done && l6A.respawns === 0 && l6A.feathers === l6A.before + 1, `nivel 6: la pluma A, tras la columna de roca de la quebrada (tajo cargado) (${JSON.stringify(l6A)})`);
    const l6C = await l6FeatherRun(263, 16, L6_FEATHER_C);
    check(l6C.done && l6C.respawns === 0 && l6C.feathers === l6C.before + 1, `nivel 6: la pluma C, en la ruta alta de la persecución (salto doble y dash), sin que Ao Ao la alcance (${JSON.stringify(l6C)})`);
    await l6Feathers.close();

    // 1h) Nivel 6: antesala, cierre de la arena de Ao Ao, refugio en el pindó, furia (fase 3) y +1 corazón (7).
    const l6Page = await open('/?debug=1&level=6&boss=1&god=1');
    await l6Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    // S31: la antesala sale de la arena (como en l4 y l5).
    const l6ante = await l6Page.evaluate(() => ({ x: window.__KERANA_DEBUG__.player.x, arena: window.__KERANA_DEBUG__.scene.arenaRect.x }));
    const l6x = l6ante.x;
    check(l6ante.x > l6ante.arena - 30 * TILE && l6ante.x < l6ante.arena, `nivel 6 con boss=1 empieza en la antesala (x ${Math.round(l6x / TILE)} tiles; la arena empieza en x ${l6ante.arena / TILE})`);
    await walkIntoArena(l6Page);
    check(await l6Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'nivel 6: la arena de Ao Ao se cierra');
    await sleep(4000);
    await l6Page.screenshot({ path: join(SHOTS, 'boss-l6.png') });
    const l6state = await l6Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l6state !== 'waiting', `Ao Ao ataca (estado ${l6state})`);
    // Kerana en la copa del pindó derecho: Ao Ao deja de atacar y da vueltas al pie.
    const l6refuge = await l6Page.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      const r = d.scene.refuges[d.scene.refuges.length - 1];
      d.player.body.reset((r.left + r.right) / 2, r.top - 2);
      let circling = false;
      for (let i = 0; i < 60 && !circling; i++) {
        await new Promise((res) => setTimeout(res, 100));
        circling = d.scene.boss.circling;
      }
      return { onRefuge: d.scene.playerOnRefuge(), circling };
    });
    check(l6refuge.onRefuge && l6refuge.circling, `en el pindó Kerana está a salvo y Ao Ao da vueltas (${JSON.stringify(l6refuge)})`);
    // Baja a pelear y fuerza la furia: la pelea sigue sin errores.
    const l6phase = await l6Page.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(d.scene.arena.rect.centerX, d.scene.boss.ctx.floorY - 20);
      d.scene.boss.brain.damage(10);
      await new Promise((res) => setTimeout(res, 5000));
      return { phase: d.scene.boss.brain.phase, circling: d.scene.boss.circling };
    });
    check(l6phase.phase === 2 && !l6phase.circling, `Ao Ao fase 3 (${JSON.stringify(l6phase)})`);
    await l6Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l6Done = () => l6Page.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && (s.isActive('LevelComplete') || s.isActive('Map')); });
    for (let i = 0; i < PRESS_MAX && !(await l6Done()); i++) {
      if (await dialogueOpen(l6Page)) await l6Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l6Done(), 'Ao Ao vencido → liberación → Nivel completado');
    const l6save = await l6Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l6save.freed?.includes('ao_ao') && l6save.maxHearts === 7, `guardado: Ao Ao liberado y +1 corazón (${l6save.maxHearts})`);
    await l6Page.close();

    // 1i) Nivel 4 (extra): vacas sueltas y onda de luz del tajo cargado.
    const cowPage = await open('/?debug=1&level=4&gifts=all&god=1');
    await cowPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    // S27: las vacas se cuentan en el mapa (las sueltas y la vaca guasu del potrero), no con un número fijo; la guasu es
    // la vaca en grande: lomo 3 filas sobre los pies.
    const cows = await cowPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const kinds = s.map.getObjectLayer('Objects').objects.map((o) => (o.properties ?? []).find((q) => q.name === 'kind')?.value);
      const big = s.cows.find((c) => c.scaleX > 1);
      return { scene: s.cows.length, map: kinds.filter((k) => k === 'vaca' || k === 'vaca_guasu').length, guasuBack: big ? Math.round(big.y - big.body.top) : 0, guasuWidth: big ? Math.round(big.body.width) : 0 };
    });
    check(cows.scene === cows.map && cows.guasuBack === 48 && cows.guasuWidth === 72, `nivel 4: vacas sueltas y la vaca guasu (${JSON.stringify(cows)})`);
    // Mantener hasta que el tajo esté cargado (en máquinas lentas el tiempo de juego va más lento que el real).
    // Espera por estado (carga completa, tope 10 s) en vez de un tiempo fijo.
    await cowPage.keyboard.down('KeyX');
    for (let t = 0; t < 10000 && (await cowPage.evaluate(() => window.__KERANA_DEBUG__.player.motor.chargeFraction)) < 1; t += 50) await sleep(50);
    await sleep(100);
    await cowPage.keyboard.up('KeyX');
    let wave = false;
    for (let t = 0; t < 3000 && !wave; t += 30) {
      wave = await cowPage.evaluate(() => window.__KERANA_DEBUG__.scene.lightWave.active);
      if (!wave) await sleep(30);
    }
    check(wave, 'tajo cargado: sale la onda de luz');
    await sleep(200);
    await cowPage.screenshot({ path: join(SHOTS, 'light-wave.png') });
    await cowPage.close();

    // 1j) Nivel 7: oscuridad, faroles y póra que solo se ven (y se pueden golpear) con luz.
    const l7aPage = await open('/?debug=1&level=7&god=1');
    await l7aPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const l7info = await l7aPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const pora = s.enemies.filter((e) => e.def.id === 'pora');
      return { webgl: s.sys.renderer.type === 2, lanterns: s.lanterns.length, pora: pora.length, poraLit: pora.some((e) => e.lit) };
    });
    check(l7info.lanterns >= 10 && l7info.pora >= 3 && !l7info.poraLit, `nivel 7: faroles y póra a oscuras (${JSON.stringify(l7info)})`);
    // Kerana camina hasta el primer farol y lo enciende. Tope de 12 s de reloj (S24: con el headless a 12-17 fps, 4 s no
    // siempre alcanzaban); el bucle corta apenas se enciende.
    await l7aPage.keyboard.down('ArrowRight');
    for (let t = 0; t < 12000 && !(await l7aPage.evaluate(() => window.__KERANA_DEBUG__.scene.lanterns[0].lit)); t += 100) await sleep(100);
    await l7aPage.keyboard.up('ArrowRight');
    check(await l7aPage.evaluate(() => window.__KERANA_DEBUG__.scene.lanterns[0].lit), 'nivel 7: tocar un farol lo enciende');
    await l7aPage.screenshot({ path: join(SHOTS, 'l7-street.png') });
    // Junto a un póra, el halo lo ilumina y se vuelve vulnerable.
    const poraLit = await l7aPage.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      const p = d.scene.enemies.find((e) => e.def.id === 'pora' && e.active);
      d.player.body.reset(p.x, p.y + 10);
      await new Promise((res) => setTimeout(res, 300));
      return p.lit && p.vulnerable;
    });
    check(poraLit, 'nivel 7: con el halo de Kerana el póra queda iluminado y vulnerable');
    await l7aPage.close();


    // 1j0) l7 de punta a punta (S32): el piloto cruza Asunción por la ruta principal (el portón y el andamio del patio, los
    // tejados, el mercado, la plaza y la piedra de la torre, LA RONDA DEL FAROLERO, los tejados de la catedral, la fosa, el
    // farol del otro lado, la cripta, el toldo plegado, las losas y la capilla) y después la liberación hasta "Nivel
    // completado". El guardado (gifts=all) trae el tajo cargado, el salto doble y el dash.
    const l7Run = await open('/?debug=1&level=7&god=1&gifts=all');
    await l7Run.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await freshLevel(l7Run, 'l7', 'luison');
    const l7RunInfo = await l7Run.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const groups = new Set(s.breakables.map((b) => b.group));
      const kinds = s.bouncers.reduce((acc, b) => ({ ...acc, [b.motor.kind]: (acc[b.motor.kind] ?? 0) + 1 }), {});
      return {
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.spec.dy !== 0).length,
        oneWay: s.movers.every((m) => !m.solid),
        lanterns: s.lanterns.length,
        triggers: s.lanterns.filter((l) => l.targetId !== undefined).length,
        timed: s.lanterns.filter((l) => !l.motor.permanent).length,
        switches: s.switches.length,
        gates: s.gates.length,
        bouncers: kinds,
        crumbles: s.crumbles.length,
        // S129: el tablón dibujado (cuerpo de 64 × 6, invisible) y los toldos dibujados (el cuerpo del rebote, invisible).
        crumbleArt: s.crumbles.every((c) => c.art && !c.branch.visible && c.branch.body.width === 64 && c.branch.body.height === 6),
        awnings: s.bouncers.every((b) => b.awning && b.cap.alpha === 0 && b.cap.body.width === 32 && b.cap.body.height === 5),
        rocks: [...groups].filter((g) => g[0].kind === 'rock').length,
        brittle: [...groups].filter((g) => g[0].kind === 'brittle').length,
        // S133: cada fardo y cada roca dibujado en pixel art (una imagen; la roca del tileset de l2, l4 y l5, su luz).
        breakableArt: s.breakables.every((b) => b.kind === 'liana' || b.look.some((o) => o.type === 'Image')),
        checkpoints: s.checkpoints.length,
        feathers: s.pickups.filter((p) => p.kind === 'pluma').length + s.feathers,
        enemies: s.enemies.reduce((acc, e) => ({ ...acc, [e.def.id]: (acc[e.def.id] ?? 0) + 1 }), {}),
        traps: s.trapCells ? s.trapCells.reduce((n, v) => n + v, 0) : 0,
        // S124: el payesero del patio es el fuerte.
        payeseros: s.enemies
          .filter((e) => e.def.id === 'payesero')
          .map((e) => ({ strong: e.strong, charge: e.def.telegraphMs, dmg: e.projectileDamage, glow: e.mbarakaLevel !== null })),
      };
    });
    check(
      l7RunInfo.payeseros.length === 1 && l7RunInfo.payeseros.every((p) => p.strong === true && p.charge === 500 && p.dmg === 2 && p.glow),
      `nivel 7: el payesero del patio es el fuerte (carga 500, quita 2, el mbaraka brilla) (${JSON.stringify(l7RunInfo.payeseros)})`,
    );
    const C7 = L7_COUNTS;
    check(
      l7RunInfo.movers === C7.movers &&
        l7RunInfo.vertical === C7.vertical &&
        l7RunInfo.oneWay &&
        l7RunInfo.lanterns === C7.lanterns &&
        l7RunInfo.triggers === C7.triggers &&
        l7RunInfo.timed === C7.timed &&
        l7RunInfo.switches === 1 &&
        l7RunInfo.gates === C7.gates &&
        l7RunInfo.bouncers.normal === C7.normal &&
        l7RunInfo.bouncers.once === C7.once &&
        l7RunInfo.bouncers.sleep === C7.sleep &&
        l7RunInfo.crumbles === C7.crumbles &&
        l7RunInfo.crumbleArt &&
        l7RunInfo.awnings &&
        l7RunInfo.rocks === C7.rocks &&
        l7RunInfo.brittle === C7.brittle &&
        l7RunInfo.breakableArt &&
        l7RunInfo.checkpoints === 4 &&
        l7RunInfo.feathers === 3 &&
        l7RunInfo.enemies.mbopi === C7.mbopi &&
        l7RunInfo.enemies.pora === C7.pora &&
        l7RunInfo.enemies.jagua_hu === C7.jagua &&
        // S39: con los rompibles sanos se marcan los bolsillos cerrados (tests/trap.test.ts).
        l7RunInfo.traps === 5,
      `nivel 7: ${C7.movers} plataformas de un solo sentido (${C7.vertical} verticales), ${C7.lanterns} faroles (${C7.triggers} disparadores, ${C7.timed} temporizados), 1 piedra y ${C7.gates} rejas, toldos de las tres variantes, ${C7.rocks} rocas y ${C7.brittle} fardos, 4 fuegos, 3 plumas, ${C7.mbopi} mbopi, ${C7.pora} póra, ${C7.jagua} jagua hũ, encierros solo en bolsillos cerrados por rompibles (${JSON.stringify(l7RunInfo)})`,
    );
    const l7Pickups = () => l7Run.evaluate(() => window.__KERANA_DEBUG__.scene.pickups.filter((p) => p.active).map((p) => `${p.kind}@${Math.floor(p.x / 16)}`).sort());
    await l7Run.evaluate(installPilot, L7_CHIPAS);
    for (let t = 0; t < 900000 && !(await pilot(l7Run)).done; t += 500) await sleep(500);
    const run7 = await pilot(l7Run);
    const chipas7 = await chipasState(l7Run);
    check(run7.done && chipas7.hud === 3 && chipas7.door === 'open', `nivel 7: el piloto junta las tres chipas y la puerta de la ofrenda se abre (${JSON.stringify(chipas7)})`);
    if (chipas7.hud < 3) console.log((await l7Run.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|caída|dash)/.test(l)))).join('\n'));
    check(run7.done && (await l7Run.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true)), `nivel 7: el piloto llega a la arena de Luisón por la ruta principal (${run7.respawns} caídas)`);
    const l7Left = await l7Pickups();
    // Quedan las plumas, lo del sótano (secreto), la guavirá del balcón alto (salto doble, a un costado) y la de la antesala.
    const l7Off = ['guavira@97', 'guavira@107', 'luz_arasy@106', 'pluma@108', 'pluma@160', 'pluma@466', 'guavira@77', 'guavira@486'];
    check(l7Left.every((k) => l7Off.includes(k)), `nivel 7: la ruta principal recoge todo lo del camino; quedan solo las plumas, lo del sótano y dos guavirá a un costado (${JSON.stringify(l7Left)})`);
    // La oscuridad como mecánica: la piedra de la torre (onda por la ventana), las tres rejas abiertas por faroles y piedra,
    // el farol del otro lado del pozo (onda) encendido, y los faroles de la ronda ya apagados (temporizados).
    const l7Dark = await l7Run.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      const lamp = (x) => s.lanterns.find((l) => Math.floor(l.zone.centerX / 16) === x);
      return {
        stone: s.switches[0].state,
        gatesOpen: s.gates.filter((g) => g.isOpen).length,
        farLamp: lamp(355).lit,
        ronda: s.lanterns.filter((l) => !l.motor.permanent).map((l) => l.lit),
      };
    });
    check(l7Dark.stone === 'on' && l7Dark.gatesOpen === 3 && l7Dark.farLamp && l7Dark.ronda.every((on) => !on), `nivel 7: la piedra de la torre encendida, las tres rejas abiertas, el farol del otro lado del pozo encendido con la onda y los de la ronda apagados solos (${JSON.stringify(l7Dark)})`);
    if (run7.respawns > 0) console.log((await l7Run.evaluate(() => window.__KERANA_PILOT__.log)).filter((l) => l.startsWith('caída') || l.startsWith('paso')).slice(-40).join('\n'));
    if (!run7.done) {
      await l7Run.screenshot({ path: join(SHOTS, 'l7-piloto-atascado.png') });
      console.log((await l7Run.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    }
    console.log(`  l7 (ruta principal): ${(run7.timeMs / 1000).toFixed(1)} s de juego hasta la arena; parciales ${JSON.stringify(run7.splits)}`);
    await l7Run.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l7RunDone = () => l7Run.evaluate(() => { const s = window.__KERANA_GAME__?.scene; return !!s && s.isActive('LevelComplete'); });
    for (let i = 0; i < PRESS_MAX && !(await l7RunDone()); i++) {
      if (await dialogueOpen(l7Run)) await l7Run.keyboard.press('Space');
      await sleep(300);
    }
    check(await l7RunDone(), 'nivel 7 recorrido → liberación → Nivel completado');
    await l7Run.close();

    // 1j1) l7, el lugar secreto (S32): el sótano de la casona. Desde la calle del mercado rompe la puerta de fardo, baja,
    // salta el piso podrido y recoge dos guavirá, la Luz de Arasy y la pluma A; sale por la trampilla de la vereda.
    const l7Cellar = await open('/?debug=1&level=7&god=1&gifts=all');
    await l7Cellar.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l7Cellar, 'l7');
    const cellar0 = await l7Cellar.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(99.5 * 16, 60 * 16 - 1);
      // Lo del sótano (x 97-109, bajo la calle): con el guardado de la corrida anterior puede haber menos.
      return { feathers: d.scene.feathers, pickups: d.scene.pickups.filter((p) => p.active && p.x > 96 * 16 && p.x < 110 * 16 && p.y > 62 * 16).map((p) => p.kind) };
    });
    await sleep(300);
    await l7Cellar.evaluate(installPilot, L7_SECRET);
    for (let t = 0; t < 150000 && !(await pilot(l7Cellar)).done; t += 500) await sleep(500);
    // S36: con los pies en el piso (el último salto de la trampilla a veces deja un rebote del buffer del salto).
    for (let t = 0; t < 3000 && !(await l7Cellar.evaluate(() => window.__KERANA_DEBUG__.player.body.blocked.down)); t += 100) await sleep(100);
    const cellar = await l7Cellar.evaluate(() => ({
      done: window.__KERANA_PILOT__.done,
      respawns: window.__KERANA_PILOT__.respawns,
      feathers: window.__KERANA_DEBUG__.scene.feathers,
      pickups: window.__KERANA_DEBUG__.scene.pickups.filter((p) => p.active && p.x > 96 * 16 && p.x < 110 * 16 && p.y > 62 * 16).map((p) => p.kind),
      feet: Math.round(window.__KERANA_DEBUG__.player.body.bottom / 16),
      timeMs: Math.round(window.__KERANA_PILOT__.timeMs),
    }));
    await l7Cellar.screenshot({ path: join(SHOTS, 'l7-sotano.png') });
    check(
      cellar.done && cellar.respawns === 0 && cellar.feathers === cellar0.feathers + 1 && cellar0.pickups.includes('luz_arasy') && cellar.pickups.length === 0 && cellar.feet === 60,
      `nivel 7: el sótano de la casona: dos guavirá, la Luz de Arasy y la pluma A, y de vuelta a la calle por la trampilla (${JSON.stringify({ before: cellar0, after: cellar })})`,
    );
    if (!cellar.done) console.log((await l7Cellar.evaluate(() => window.__KERANA_PILOT__.log)).slice(-30).join('\n'));
    console.log(`  l7 (el sótano): ${(cellar.timeMs / 1000).toFixed(1)} s de juego desde la calle del mercado hasta volver a ella`);
    await l7Cellar.close();

    // 1j2) l7, las plumas B y C (S32). B: el balcón del obispado, el dash por encima de la espina bajo el techo bajo. C: desde
    // el ascensor del ángel, la onda enciende el farol encerrado en la capilla y el ascensor sube a la cornisa.
    const l7Feathers = await open('/?debug=1&level=7&god=1&gifts=all');
    await l7Feathers.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await clearChipas(l7Feathers, 'l7');
    const l7FeatherRun = async (x, row, plan) => {
      const before = await l7Feathers.evaluate(([px, r]) => {
        const d = window.__KERANA_DEBUG__;
        d.player.body.reset(px * 16, r * 16 - 1);
        return d.scene.feathers;
      }, [x, row]);
      await sleep(300);
      await l7Feathers.evaluate(installPilot, plan);
      for (let t = 0; t < 90000 && !(await pilot(l7Feathers)).done; t += 250) await sleep(250);
      const after = await l7Feathers.evaluate(() => ({ done: window.__KERANA_PILOT__.done, respawns: window.__KERANA_PILOT__.respawns, feathers: window.__KERANA_DEBUG__.scene.feathers }));
      if (!after.done || after.respawns > 0) console.log((await l7Feathers.evaluate(() => window.__KERANA_PILOT__.log)).slice(-20).join('\n'));
      return { before, ...after };
    };
    const l7B = await l7FeatherRun(167.5, 44, L7_FEATHER_B);
    check(l7B.done && l7B.respawns === 0 && l7B.feathers === l7B.before + 1, `nivel 7: la pluma B, en el balcón del obispado (dash) (${JSON.stringify(l7B)})`);
    const l7C = await l7FeatherRun(470, 60, L7_FEATHER_C);
    check(l7C.done && l7C.respawns === 0 && l7C.feathers === l7C.before + 1, `nivel 7: la pluma C, la onda enciende el farol de la capilla y el ascensor del ángel sube (${JSON.stringify(l7C)})`);
    await l7Feathers.close();

    // 1k) Nivel 7 con boss=1: arena de Luisón, apagón (fase 2), sombra de Tau (fase 3), velas, final y créditos.
    const l7Page = await open('/?debug=1&level=7&boss=1&god=1');
    await l7Page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const l7x = await l7Page.evaluate(() => window.__KERANA_DEBUG__.player.x);
    // S32: la antesala de l7 está en x 480-499 (la arena empieza en x 500).
    check(l7x > 480 * TILE && l7x < 500 * TILE, `nivel 7 con boss=1 empieza en la antesala (x ${Math.round(l7x / TILE)} tiles)`);
    await walkIntoArena(l7Page, 15000, true);
    check(await l7Page.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'nivel 7: la arena de Luisón se cierra');
    await sleep(4000);
    const l7state = await l7Page.evaluate(() => window.__KERANA_DEBUG__.scene.boss.brain.state);
    check(l7state !== 'waiting', `Luisón ataca (estado ${l7state})`);
    const l7blackout = await l7Page.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      d.scene.boss.brain.damage(6);
      await new Promise((res) => setTimeout(res, 3000));
      const arena = d.scene.arena.rect;
      const arenaLanterns = d.scene.lanterns.filter((l) => arena.contains(l.zone.centerX, l.zone.bottom - 1));
      return { phase: d.scene.boss.brain.phase, blackout: d.scene.darkness.blackout, lit: arenaLanterns.filter((l) => l.lit).length };
    });
    check(l7blackout.phase === 1 && l7blackout.blackout && l7blackout.lit === 0, `Luisón fase 2: apagón (${JSON.stringify(l7blackout)})`);
    await l7Page.screenshot({ path: join(SHOTS, 'boss-l7.png') });
    const l7p3 = await l7Page.evaluate(async () => {
      const d = window.__KERANA_DEBUG__;
      d.scene.boss.brain.damage(6);
      await new Promise((res) => setTimeout(res, 4000));
      return { phase: d.scene.boss.brain.phase, tau: d.scene.boss.tauShadow.visible };
    });
    check(l7p3.phase === 2 && l7p3.tau, `Luisón fase 3: la sombra de Tau (${JSON.stringify(l7p3)})`);
    await l7Page.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const l7Active = (key) => l7Page.evaluate((k) => window.__KERANA_GAME__?.scene.isActive(k) ?? false, key);
    await sleep(1500);
    check(await l7Page.evaluate(() => window.__KERANA_DEBUG__.scene.darkness.candles), 'Luisón liberado: las velas se encienden');
    await l7Page.screenshot({ path: join(SHOTS, 'l7-candles.png') });
    for (let i = 0; i < PRESS_MAX && !(await l7Active('LevelComplete')); i++) {
      if (await dialogueOpen(l7Page)) await l7Page.keyboard.press('Space');
      await sleep(300);
    }
    check(await l7Active('LevelComplete'), 'Luisón vencido → liberación → Nivel completado');
    const l7save = await l7Page.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(l7save.freed?.includes('luison'), 'guardado: Luisón liberado');
    await l7Page.keyboard.press('Enter');
    await l7Page.waitForFunction(() => window.__KERANA_GAME__?.scene.isActive('Story') ?? false, { timeout: 10000 });
    check(true, 'último nivel → Eichu y aparece Tau (diapositivas)');
    await sleep(500);
    await l7Page.screenshot({ path: join(SHOTS, 'tau-arrival.png') });
    await l7Page.keyboard.down('Escape');
    const inYvaga = () =>
      l7Page.evaluate(() => (window.__KERANA_GAME__?.scene.isActive('Level') ?? false) && window.__KERANA_DEBUG__?.scene.def.id === 'yvaga');
    for (let t = 0; t < 5000 && !(await inYvaga()); t += 100) await sleep(100);
    await l7Page.keyboard.up('Escape');
    check(await inYvaga(), 'diapositivas → Yvága');
    // S92: esta página trae boss=1 desde l7, así que en Yvága empieza en la antesala (el inicio en la base lo mira 1l0).
    // Lo que importa acá: llegar a Yvága no arranca la pelea (antes de S92 la arena solo miraba x).
    await sleep(500);
    const yvStart = await l7Page.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      return { feet: Math.round(d.player.body.bottom / 16), x: +(d.player.body.center.x / 16).toFixed(1), fighting: d.scene.fighting === true };
    });
    check(yvStart.feet === 23 && yvStart.x < 4 && !yvStart.fighting, `Yvága (con boss=1 desde l7): Kerana empieza en la antesala, sin pelea (${JSON.stringify(yvStart)})`);
    await l7Page.close();

    // 1l0) Yvága, la subida (S92): nivel vertical de siete tramos, sin pozos (la base va de lado a lado y entre tramos
    // hay una red). Inventario, el fondo que avanza del mar de nubes a las estrellas y el piloto (YVAGA_MAIN) de la
    // base a la antesala con teclas, sin teletransportes.
    const yvRun = await open('/?debug=1&level=yvaga&god=1&gifts=all');
    await yvRun.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const yvInfo = await yvRun.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const b = d.player.body;
      const kinds = {};
      for (const e of s.enemies) kinds[e.def.id] = (kinds[e.def.id] ?? 0) + 1;
      const picks = {};
      for (const p of s.pickups.filter((k) => k.active)) picks[p.kind] = (picks[p.kind] ?? 0) + 1;
      return {
        size: [s.map.width, s.map.height],
        feet: Math.round(b.bottom / 16),
        x: +(b.center.x / 16).toFixed(1),
        fighting: s.fighting === true,
        checkpoints: s.checkpoints.length,
        movers: s.movers.length,
        vertical: s.movers.filter((m) => m.motor.spec.dy !== 0).length,
        wind: s.windZones.map((z) => z.dir).sort(),
        pickups: picks,
        enemies: kinds,
        bg: s.backdrop.debugState,
        // S124: los payeseros de Yvága son el fuerte.
        payeseros: s.enemies
          .filter((e) => e.def.id === 'payesero')
          .map((e) => ({ strong: e.strong, charge: e.def.telegraphMs, dmg: e.projectileDamage, glow: e.mbarakaLevel !== null })),
      };
    });
    check(
      yvInfo.payeseros.length === 3 && yvInfo.payeseros.every((p) => p.strong === true && p.charge === 500 && p.dmg === 2 && p.glow),
      `Yvága: los tres payeseros son el fuerte (carga 500, quita 2, el mbaraka brilla) (${JSON.stringify(yvInfo.payeseros)})`,
    );
    const YV = { mbopi: 4, teju_i: 2, nakurutu: 2, payesero: 3, karakara: 3, abejas: 2, kai: 2, mboi_colgante: 2, taitetu: 4, yaguarete_ava: 2, jagua_hu: 1 };
    check(
      yvInfo.size[0] === 44 &&
        yvInfo.feet === yvInfo.size[1] - 2 &&
        Math.abs(yvInfo.x - 22) <= 1 &&
        !yvInfo.fighting &&
        yvInfo.checkpoints === 5 &&
        yvInfo.movers === 11 &&
        yvInfo.vertical === 5 &&
        yvInfo.wind.join() === '-1,1' &&
        yvInfo.pickups.guavira === 6 &&
        yvInfo.pickups.luz_arasy === 1 &&
        Object.keys(YV).length === Object.keys(yvInfo.enemies).length &&
        Object.entries(YV).every(([k, n]) => yvInfo.enemies[k] === n),
      `Yvága: 44 × ${yvInfo.size[1]}, Kerana abajo al centro, 5 fuegos, 11 móviles (5 ascensores), viento para cada lado, 6 guavirá y la Luz de Arasy, y los enemigos de los siete tramos (${JSON.stringify(yvInfo.enemies)})`,
    );
    // El fondo de la subida: abajo, el pie de la imagen pegado al borde de abajo de la vista (sin destapar nada).
    check(
      yvInfo.bg.far && yvInfo.bg.climb > 0 && Math.abs(yvInfo.bg.farTop + yvInfo.bg.farHeight - 360) <= 0.5,
      `Yvága: en la base se ve el pie del cielo vertical, el mar de nubes (${JSON.stringify(yvInfo.bg)})`,
    );
    await yvRun.screenshot({ path: join(SHOTS, 'yvaga-base.png') });
    await yvRun.evaluate(installPilot, YVAGA_MAIN);
    for (let t = 0; t < 900000 && !(await pilot(yvRun)).done; t += 500) await sleep(500);
    const yvPilot = await pilot(yvRun);
    await sleep(1200);
    const yvEnd = await yvRun.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      const s = d.scene;
      const b = d.player.body;
      const cam = s.cameras.main;
      return {
        x: +(b.center.x / 16).toFixed(1),
        feet: +(b.bottom / 16).toFixed(1),
        falls: window.__KERANA_PILOT__.falls ?? 0,
        fighting: s.fighting === true,
        fire: [+(s.checkpointPos.x / 16).toFixed(1), s.checkpointPos.y / 16],
        viewTop: +(cam.worldView.y / 16).toFixed(1),
        boundsBottom: cam.getBounds().height / 16,
        bg: s.backdrop.debugState,
      };
    });
    const yvSecs = yvPilot.timeMs / 1000;
    check(
      yvPilot.done && yvEnd.feet === 23 && yvEnd.x < 4 && yvPilot.respawns === 0,
      `Yvága: el piloto sube de la base a la antesala con teclas (${yvSecs.toFixed(1)} s de juego, ${yvEnd.falls} caídas con vuelta; ${JSON.stringify(yvEnd)})`,
    );
    // Con una caída el piloto baja al piso del tramo y lo sube otra vez: el tiempo ya no es el de una subida limpia.
    check(!yvPilot.done || yvEnd.falls > 0 || (yvSecs >= 150 && yvSecs <= 190), `Yvága: la subida limpia dura entre 150 y 190 s de juego (${yvSecs.toFixed(1)} s)`);
    console.log(`  yvaga (la subida): ${yvSecs.toFixed(1)} s de juego; parciales ${JSON.stringify(yvPilot.splits)}`);
    if (!yvPilot.done || yvEnd.falls > 0) {
      await yvRun.screenshot({ path: join(SHOTS, 'yvaga-piloto-atascado.png') });
      console.log((await yvRun.evaluate(() => window.__KERANA_PILOT__.log.filter((l) => /^(paso|cayó|caída)/.test(l)))).slice(-30).join('\n'));
    }
    // Arriba: el fuego de la antesala queda encendido, la vista subió a encuadrar la arena (piso de cámara en la fila 26)
    // y el fondo llegó al tope de la imagen, la noche con estrellas. La pelea todavía no empezó.
    check(
      yvPilot.done && !yvEnd.fighting && yvEnd.fire[0] === 2.5 && yvEnd.fire[1] === 23 && yvEnd.boundsBottom === 26 && yvEnd.viewTop <= 3.5,
      `Yvága: en la antesala el fuego queda encendido y la vista sube a la arena sin que empiece la pelea (${JSON.stringify(yvEnd)})`,
    );
    check(yvEnd.bg.farTop <= 0 && yvEnd.bg.farTop >= -16 && yvEnd.bg.farTop > yvInfo.bg.farTop + 700, `Yvága: en la antesala el fondo llegó al tope, la noche con estrellas (${JSON.stringify(yvEnd.bg)})`);
    await yvRun.screenshot({ path: join(SHOTS, 'yvaga-antesala.png') });
    await walkIntoArena(yvRun, 8000);
    check(await yvRun.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'Yvága: desde la antesala, caminando, la arena de Tau se cierra');
    await yvRun.close();

    // 1l1) Yvága con ?boss=1 y sin god (S92): Kerana empieza en la antesala, junto a su fuego; si Tau la deja sin
    // corazones vuelve a ese fuego (no a la base, 250 filas más abajo) y la pelea empieza de nuevo al entrar.
    const tauKo = await open('/?debug=1&level=yvaga&boss=1');
    await tauKo.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const koState = () =>
      tauKo.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        const b = d.player.body;
        const view = d.scene.cameras.main.worldView;
        return {
          x: +(b.center.x / 16).toFixed(1),
          feet: +(b.bottom / 16).toFixed(1),
          fighting: d.scene.fighting === true,
          hearts: d.player.health.current,
          max: d.player.health.max,
          visible: view.contains(b.center.x, b.center.y),
          // S127: lo que muestra el marcador (corazones llenos visibles en UIScene).
          shown: (() => {
            const ui = d.scene.scene.get('UI');
            return ui.hearts.filter((img) => img.visible && img.texture.key === ui.heartFull.key).length;
          })(),
        };
      });
    const koStart = await koState();
    check(koStart.feet === 23 && koStart.x < 4 && !koStart.fighting, `Yvága con ?boss=1: Kerana empieza en la antesala (${JSON.stringify(koStart)})`);
    // S127: sin corazones fuera de la pelea, el marcador vuelve lleno sin otro golpe.
    let koHit = false;
    for (let t = 0; t < 3000 && !koHit; t += 300) {
      koHit = await tauKo.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        return d.scene.hurtPlayer(d.player.x + 10, 99);
      });
      if (!koHit) await sleep(300);
    }
    await sleep(600);
    const koAnte = await koState();
    check(
      koHit && koAnte.hearts === koAnte.max && koAnte.shown === koAnte.max,
      `Yvága: al caer en la antesala, el marcador muestra la vida completa sin otro golpe (${JSON.stringify(koAnte)})`,
    );
    await walkIntoArena(tauKo, 8000);
    const koFight = await koState();
    // Sin corazones por el camino de siempre (hurtPlayer → koRespawn); si justo es invulnerable, se repite.
    for (let t = 0; t < 6000 && (await koState()).fighting; t += 300) {
      await tauKo.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        d.scene.hurtPlayer(d.player.x + 10, 99);
      });
      await sleep(300);
    }
    await sleep(600);
    const koBack = await koState();
    check(
      koFight.fighting && !koBack.fighting && koBack.feet === 23 && Math.abs(koBack.x - 2.5) <= 0.6 && koBack.hearts === koBack.max && koBack.shown === koBack.max && koBack.visible,
      `Yvága: al caer contra Tau, Kerana vuelve al fuego de la antesala con la vida completa (también en el marcador) y a la vista (${JSON.stringify(koBack)})`,
    );
    await walkIntoArena(tauKo, 8000);
    check((await koState()).fighting, 'Yvága: después de caer, la pelea empieza de nuevo al volver a entrar');
    await tauKo.close();

    // 1l) Yvága con ?level=yvaga&boss=1 (S92: sin boss=1 empieza abajo, al pie de la subida): Tau en 3 fases (disfraz,
    // ecos, forma real), sellado, final y créditos.
    const tauPage = await open('/?debug=1&level=yvaga&god=1&boss=1');
    await tauPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    await walkIntoArena(tauPage, 8000);
    check(await tauPage.evaluate(() => window.__KERANA_DEBUG__.scene.fighting === true), 'Yvága: la arena de Tau se cierra');
    const tauMusic = await waitMusic(tauPage, 'tau');
    check(tauMusic?.playing === 'tau', `música: Tau pelea con su pieza propia (${JSON.stringify(tauMusic?.started)})`);
    // S36: por estado (con 4 s fijos, con la máquina cargada seguía en 'waiting').
    const tauState = () =>
      tauPage.evaluate(() => {
        const b = window.__KERANA_DEBUG__.scene.boss;
        return { state: b.brain.state, form: b.form, stars: b.stars.length };
      });
    let tau1 = await tauState();
    for (let t = 0; t < 20000 && tau1.state === 'waiting'; t += 250) {
      await sleep(250);
      tau1 = await tauState();
    }
    check(tau1.state !== 'waiting' && tau1.form === 'disguise' && tau1.stars === 7, `Tau fase 1: el joven de la flauta ataca (${JSON.stringify(tau1)})`);
    await tauPage.screenshot({ path: join(SHOTS, 'tau-1.png') });
    const tau2 = await tauPage.evaluate(async () => {
      const b = window.__KERANA_DEBUG__.scene.boss;
      b.brain.damage(7);
      const seen = new Set();
      for (let i = 0; i < 40; i++) {
        await new Promise((res) => setTimeout(res, 150));
        for (const [id, e] of Object.entries(b.echoes)) if (e.visible) seen.add(id);
      }
      return { phase: b.brain.phase, form: b.form, echoes: [...seen] };
    });
    check(tau2.phase === 1 && tau2.form === 'echoes' && tau2.echoes.length > 0, `Tau fase 2: los ecos de los hijos (${JSON.stringify(tau2)})`);
    await tauPage.screenshot({ path: join(SHOTS, 'tau-2.png') });
    const tau3 = await tauPage.evaluate(async () => {
      const b = window.__KERANA_DEBUG__.scene.boss;
      b.brain.damage(7);
      let smoke = false;
      let lit = -1;
      for (let i = 0; i < 40; i++) {
        await new Promise((res) => setTimeout(res, 150));
        if (b.smokeRect.visible) smoke = true;
        if (b.litStar >= 0) lit = b.litStar;
      }
      return { phase: b.brain.phase, form: b.form, core: b.core.visible, smoke, lit };
    });
    check(tau3.phase === 2 && tau3.form === 'true' && tau3.core, `Tau fase 3: forma real de humo (${JSON.stringify(tau3)})`);
    await tauPage.screenshot({ path: join(SHOTS, 'tau-3.png') });
    await tauPage.evaluate(() => window.__KERANA_DEBUG__.defeatBoss());
    const tauActive = (key) => tauPage.evaluate((k) => window.__KERANA_GAME__?.scene.isActive(k) ?? false, key);
    let sealMusic = false;
    for (let i = 0; i < PRESS_MAX && !(await tauActive('Story')); i++) {
      sealMusic ||= (await audioState(tauPage))?.playing === 'seal';
      await tauPage.keyboard.press('Space');
      await sleep(300);
    }
    check(await tauActive('Story'), 'Tau sellado → final verdadero (diapositivas)');
    check(sealMusic, 'música: el sellado de Tau suena con la suya, no con la del reencuentro');
    const tauSave = await tauPage.evaluate(() => JSON.parse(localStorage.getItem('kerana.save.v1') ?? '{}'));
    check(tauSave.freed?.includes('tau'), 'guardado: Tau sellado (el mapa recupera sus colores)');
    check(tauSave.playTimeMs > 0, `guardado: tiempo de juego (${tauSave.playTimeMs} ms)`);
    // Diapositivas del final con fondo (S13a): Asunción sanada, noche con Eichu y el manantial con Eichu.
    // Pulsa hasta llegar a la diapositiva `index` con el texto entero (sin contar pulsaciones a ciegas).
    const storyState = () =>
      tauPage.evaluate(() => {
        const s = window.__KERANA_GAME__.scene.getScene('Story');
        return { index: s.index, done: s.shownChars >= s.fullText.length, imageKey: s.slides[s.index]?.imageKey };
      });
    for (const [index, name] of [
      [1, 'healed'],
      [2, 'night'],
      [3, 'spring'],
    ]) {
      for (let i = 0; i < 30; i++) {
        const st = await storyState();
        if (st.index === index && st.done) break;
        await tauPage.keyboard.press('Space');
        await sleep(200);
      }
      await sleep(300);
      await tauPage.screenshot({ path: join(SHOTS, `ending-${name}.png`) });
    }
    const slideKey = (await storyState()).imageKey;
    check(slideKey === 'bg_final' && (await tauPage.evaluate(() => window.__KERANA_GAME__.textures.exists('bg_final'))), 'final: el manantial con su imagen (bg_final)');
    await tauPage.keyboard.down('Escape');
    for (let t = 0; t < 5000 && !(await tauActive('Credits')); t += 100) await sleep(100);
    await tauPage.keyboard.up('Escape');
    check(await tauActive('Credits'), 'final → créditos');
    await sleep(300);
    await tauPage.screenshot({ path: join(SHOTS, 'credits.png') });
    await tauPage.close();

    // 1m) Vitrina de S18: plataformas móviles que llevan a Kerana, Switch con el sable y con la onda tras una pared, hongos.
    const vPage = await open('/?debug=1&level=vitrina&gifts=all&god=1');
    await vPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const vInfo = await vPage.evaluate(() => {
      const s = window.__KERANA_DEBUG__.scene;
      return { movers: s.movers.length, gates: s.gates.length, switches: s.switches.length, bouncers: s.bouncers.map((b) => b.motor.state).join(',') };
    });
    check(
      vInfo.movers === 3 && vInfo.gates === 1 && vInfo.switches === 3 && vInfo.bouncers === 'ready,asleep',
      `vitrina: plataformas móviles, reja, Switch y hongos (${JSON.stringify(vInfo)})`,
    );
    // Sobre una plataforma (pies y cara de arriba, y corrimiento respecto de ella).
    const vRide = (tileX) =>
      vPage.evaluate((tx) => {
        const d = window.__KERANA_DEBUG__;
        const m = d.scene.movers.find((mv) => mv.zone.x === tx * 16);
        const p = d.player.body;
        return { gap: Math.abs(p.bottom - m.body.top), rel: p.center.x - m.body.x, off: m.motor.offsetX + m.motor.offsetY, down: p.blocked.down || p.touching.down };
      }, tileX);
    const vPut = (tileX) =>
      vPage.evaluate((tx) => {
        const d = window.__KERANA_DEBUG__;
        const m = d.scene.movers.find((mv) => mv.zone.x === tx * 16);
        m.reset();
        d.player.body.reset(m.block.x + 24, m.block.y);
      }, tileX);
    // Mirar a la derecha sin caminar (con la flecha, en un headless lento llegaba a moverse varios px).
    const vFaceRight = () => vPage.evaluate(() => (window.__KERANA_DEBUG__.player.motor.facing = 1));
    // Horizontal, sobre el pozo: avanza con ella.
    await vPut(16);
    await sleep(300);
    const h0 = await vRide(16);
    for (let t = 0; t < 8000 && (await vRide(16)).off < 64; t += 50) await sleep(50);
    const h1 = await vRide(16);
    check(h1.off >= 64 && Math.abs(h1.rel - h0.rel) < 2 && h1.gap < 2 && h1.down, `vitrina: la plataforma horizontal lleva a Kerana (${JSON.stringify(h1)})`);
    // Vertical: sube y baja sin que Kerana la atraviese ni se despegue.
    await vPut(36);
    // El cuerpo se sincroniza en el próximo paso de la física: se mide desde ahí.
    await sleep(300);
    let vMaxGap = 0;
    let vTop = 0;
    for (let t = 0; t < 15000 && vTop > -100; t += 50) {
      const r = await vRide(36);
      vMaxGap = Math.max(vMaxGap, r.gap);
      vTop = Math.min(vTop, r.off);
      await sleep(50);
    }
    let vBack = vTop;
    for (let t = 0; t < 15000 && vBack < -16; t += 50) {
      const r = await vRide(36);
      vMaxGap = Math.max(vMaxGap, r.gap);
      vBack = r.off;
      await sleep(50);
    }
    check(vTop <= -100 && vBack >= -16 && vMaxGap < 3, `vitrina: la plataforma vertical sube y baja con Kerana encima (separación máx. ${vMaxGap.toFixed(1)} px)`);
    // Switch con el sable: abre la reja.
    await vPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(50 * 16 + 8, 27 * 16));
    await sleep(300);
    await vFaceRight();
    await vPage.keyboard.press('KeyX');
    for (let t = 0; t < 3000 && !(await vPage.evaluate(() => window.__KERANA_DEBUG__.scene.gates[0].isOpen)); t += 50) await sleep(50);
    check(await vPage.evaluate(() => window.__KERANA_DEBUG__.scene.gates[0].isOpen), 'vitrina: el sable enciende el Switch y la reja se abre');
    // Switch encerrado en la pared: solo la onda del tajo cargado lo enciende y el ascensor sube.
    await vPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(70 * 16 + 4, 27 * 16));
    await sleep(300);
    await vFaceRight();
    await vPage.keyboard.down('KeyX');
    for (let t = 0; t < 10000 && (await vPage.evaluate(() => window.__KERANA_DEBUG__.player.motor.chargeFraction)) < 1; t += 50) await sleep(50);
    await sleep(100);
    await vPage.keyboard.up('KeyX');
    const ascOn = () => vPage.evaluate(() => window.__KERANA_DEBUG__.scene.switchBoard.isPowered('ascensor'));
    for (let t = 0; t < 3000 && !(await ascOn()); t += 50) await sleep(50);
    check(await ascOn(), 'vitrina: la onda atraviesa la pared, enciende el Switch y el ascensor arranca');
    await vPage.screenshot({ path: join(SHOTS, 'vitrina.png') });
    // Hongo de un solo uso: rebota y se desinfla. Hongo dormido: no rebota hasta el tajo cargado.
    const bState = (i) => vPage.evaluate((k) => window.__KERANA_DEBUG__.scene.bouncers[k].motor.state, i);
    await vPage.evaluate(() => {
      const d = window.__KERANA_DEBUG__;
      d.player.body.reset(76 * 16 + 8, 14 * 16 - 20);
    });
    for (let t = 0; t < 5000 && (await bState(0)) !== 'deflated'; t += 50) await sleep(50);
    check((await bState(0)) === 'deflated', 'vitrina: el hongo de un solo uso se desinfla al rebotar');
    await vPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(81 * 16 + 4, 14 * 16));
    await sleep(300);
    await vFaceRight();
    const asleep = (await bState(1)) === 'asleep';
    await vPage.keyboard.down('KeyX');
    for (let t = 0; t < 10000 && (await vPage.evaluate(() => window.__KERANA_DEBUG__.player.motor.chargeFraction)) < 1; t += 50) await sleep(50);
    await sleep(100);
    await vPage.keyboard.up('KeyX');
    for (let t = 0; t < 3000 && (await bState(1)) !== 'ready'; t += 50) await sleep(50);
    check(asleep && (await bState(1)) === 'ready', 'vitrina: el hongo dormido despierta con el tajo cargado');
    await vPage.close();

    // 1m2) Red de seguridad (S24) con lo que hace una persona encerrada: en el pozo F de la vitrina (pared de 7, con
    // salto doble no se sale) Kerana no se queda quieta: corre de pared a pared, salta, usa el salto doble y ataca sin
    // parar. La red la saca igual a los GAMEPLAY.trap.waitMs (4000) de juego, a la torre y con un corazón menos.
    // (S23 lo probaba con Kerana quieta y sin salto doble; con salto doble el modelo daba por salida la pared de 7.)
    const netPage = await open('/?debug=1&level=vitrina&gifts=all');
    await netPage.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    // Primero en la torre (último suelo firme), después adentro del pozo.
    await netPage.evaluate(() => window.__KERANA_DEBUG__.player.body.reset(84.5 * 16, 14 * 16));
    await sleep(600);
    const net = await netPage.evaluate(
      () =>
        new Promise((resolve) => {
          const d = window.__KERANA_DEBUG__;
          const s = d.scene;
          const b = d.player.body;
          const kb = s.input.keyboard;
          const keys = { left: kb.addKey(37), right: kb.addKey(39), jump: kb.addKey(32), attack: kb.addKey(88) };
          const set = (k, on) => {
            if (k.isDown === on) return;
            k.isDown = on;
            k.isUp = !on;
            k.emit(on ? 'down' : 'up', k);
          };
          const out = { hearts0: d.player.health.current, marked: !!s.trapCells, traps: 0, ms: 0, jumps: 0, doubles: 0, attacks: 0, topFeet: 99, x0: 99, x1: 0 };
          const orig = s.respawn;
          s.respawn = function (reason) {
            if (reason === 'trap') out.traps++;
            return orig.call(this, reason);
          };
          b.reset(88.5 * 16, 27 * 16);
          let f = 0;
          let after = -1;
          let phase = 'ground';
          const tick = (_time, delta) => {
            f++;
            if (out.traps > 0) {
              for (const k of Object.values(keys)) set(k, false);
              // Unos cuadros después de la red (reaparece un poco arriba y cae), para leer dónde quedó.
              if (++after < 40) return;
              s.events.off('preupdate', tick);
              Object.assign(out, { x: +(b.center.x / 16).toFixed(1), feet: +(b.bottom / 16).toFixed(1), hearts: d.player.health.current });
              resolve(out);
              return;
            }
            out.ms += delta;
            out.topFeet = Math.min(out.topFeet, +(b.bottom / 16).toFixed(2));
            out.x0 = Math.min(out.x0, +(b.center.x / 16).toFixed(2));
            out.x1 = Math.max(out.x1, +(b.center.x / 16).toFixed(2));
            // De pared a pared, cambiando cada 25 cuadros.
            const right = Math.floor(f / 25) % 2 === 0;
            set(keys.right, right);
            set(keys.left, !right);
            // Salta apenas pisa; cerca del ápice suelta y vuelve a apretar (salto doble).
            if (phase === 'ground' && b.blocked.down) {
              set(keys.jump, true);
              out.jumps++;
              phase = 'rise';
            } else if (phase === 'rise' && b.velocity.y > -60) {
              set(keys.jump, false);
              phase = 'double';
            } else if (phase === 'double') {
              set(keys.jump, true);
              out.doubles++;
              phase = 'fall';
            } else if (phase === 'fall' && b.blocked.down) {
              set(keys.jump, false);
              phase = 'ground';
            }
            // Un tajo cada 23 cuadros.
            if (f % 23 === 0) out.attacks++;
            set(keys.attack, f % 23 === 0);
            if (out.ms > 12000) {
              s.events.off('preupdate', tick);
              for (const k of Object.values(keys)) set(k, false);
              resolve(out);
            }
          };
          s.events.on('preupdate', tick);
        }),
    );
    check(
      net.marked &&
        net.traps === 1 &&
        net.ms >= 3900 &&
        net.ms <= 4400 &&
        net.jumps >= 4 &&
        net.doubles >= 3 &&
        net.attacks >= 5 &&
        net.topFeet > 20 &&
        net.x >= 71 &&
        net.x <= 87 &&
        Math.abs(net.feet - 14) < 0.2 &&
        net.hearts === net.hearts0 - 1,
      `red de seguridad: Kerana encerrada que corre, salta, usa el salto doble y ataca sale a los 4 s, a la torre y con un corazón menos (${JSON.stringify(net)})`,
    );
    await netPage.close();

    // 2) Nivel directo con depuración: correr, saltar, pozo, agua y espinas.
    const page = await open('/?debug=1&level=test');
    await page.waitForFunction(() => window.__KERANA_READY__ === true, { timeout: 10000 });
    await sleep(500);
    const pos = () =>
      page.evaluate(() => {
        const d = window.__KERANA_DEBUG__;
        return { x: d.player.x, y: d.player.y, state: d.player.motor.state, safeX: d.safeGround.x, safeY: d.safeGround.y };
      });
    const start = await pos();
    await page.keyboard.down('ArrowRight');
    // S36: por estado (con 500 ms fijos fallaba con la máquina cargada: 22 px en vez de 30).
    let running = await pos();
    for (let t = 0; t < 4000 && !(running.x > start.x + 30 && running.state === 'run'); t += 100) {
      await sleep(100);
      running = await pos();
    }
    await page.keyboard.up('ArrowRight');
    check(running.x > start.x + 30 && running.state === 'run', `corre (x ${Math.round(start.x)} → ${Math.round(running.x)}, ${running.state})`);
    await page.keyboard.down('Space');
    let jumping = await pos();
    for (let t = 0; t < 2000 && !(jumping.y < start.y - 10 && jumping.state === 'jump'); t += 50) {
      await sleep(50);
      jumping = await pos();
    }
    await page.keyboard.up('Space');
    check(jumping.y < start.y - 10 && jumping.state === 'jump', `salta (y ${Math.round(start.y)} → ${Math.round(jumping.y)}, ${jumping.state})`);
    await sleep(1000);
    await page.screenshot({ path: join(SHOTS, 'debug.png') });

    const teleport = (tx, ty) =>
      page.evaluate(
        (x, y) => {
          const p = window.__KERANA_DEBUG__.player;
          p.body.reset(x, y);
        },
        tx,
        ty,
      );
    for (const [name, tx, ty] of [
      ['pozo', 33 * TILE, 20 * TILE],
      ['agua', 61 * TILE, 25 * TILE],
      ['espinas', 47 * TILE, 24 * TILE],
    ]) {
      const before = await pos();
      await teleport(tx, ty);
      await sleep(2000);
      const after = await pos();
      check(
        Math.abs(after.x - before.safeX) < 2 && Math.abs(after.y - before.safeY) < 2,
        `${name}: vuelve al último suelo firme (${Math.round(after.x)}, ${Math.round(after.y)})`,
      );
    }
    // Vista de la pileta y las plataformas para revisar tiles.
    await teleport(60 * TILE, 23 * TILE);
    await sleep(1500);
    await page.screenshot({ path: join(SHOTS, 'water.png') });
    await page.close();
  } catch (err) {
    errors.push(String(err));
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }

  // S37: ningún error de audio (los avisa AudioManager con "[audio]" o "[MÚSICA FALTANTE]").
  const audioWarnings = warnings.filter((w) => w.startsWith('[audio]') || w.includes('[MÚSICA FALTANTE]'));
  if (audioWarnings.length) errors.push(`audio: ${[...new Set(audioWarnings)].join(' · ')}`);
  else console.log('✓ sin errores de audio en consola');
  const missing = warnings.filter((w) => w.includes('[ASSET FALTANTE]'));
  if (missing.length) console.log(`Assets faltantes (placeholders): ${[...new Set(missing)].join(', ')}`);
  if (errors.length) {
    console.error(`✗ smoke: ${errors.length} error(es):\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`✓ smoke OK (capturas en tmp/screenshots/)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
