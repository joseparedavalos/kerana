import { bayer, hash, makePixels, mix, put, smoothstep, type AtlasFrame, type Pixels } from '../../systems/pixelArt';

// Lo que rodea a Luisón (S134), en pixel art por código y a 2 píxeles por unidad (como su sprite y su hueso): la tumba
// de piedra gastada donde aúlla y las velas que se encienden al liberarlo. Lógica pura, sin Phaser (la sube `Luison` y
// `LevelScene.lightCandles`).

/** Piedra de la tumba (de la sombra a la luz): gris frío, como los mausoleos del fondo de l7. */
export const TOMB_STONE = [0x2a2832, 0x423f4a, 0x5a5862, 0x74727c, 0x8e8c96, 0xaaa8b0, 0xc8c6cc];
/** Musgo y liquen. */
export const TOMB_MOSS = [0x1d2a1c, 0x2f4429, 0x47603a, 0x6a7f4a, 0x9aa05e];
/** Cera (sombra a luz) y su charco. */
export const CANDLE_WAX = [0x5e4e3e, 0x8f7c62, 0xbfae8e, 0xe2d6b8, 0xfff4dc];
/** Llama: base azul, cuerpo naranja, corazón amarillo y blanco. */
export const FLAME = [0x4a5ec0, 0xd8642a, 0xf2a84e, 0xffd66a, 0xfff6d8];

/**
 * La lápida: `w` × `h` píxeles (unidades × 2). Arco arriba (plano en el medio: Luisón se para encima), una cruz
 * tallada en la cara (hundida: sombra arriba e izquierda, luz abajo y derecha), un zócalo al pie, grietas, el borde
 * gastado y mordido, musgo que sube del piso y liquen.
 */
export function paintTomb(w: number, h: number, seed = 1): Pixels {
  const p = makePixels(w, h);
  const plinth = Math.max(4, Math.round(h * 0.14));
  const inset = 2; // la losa es más angosta que el zócalo
  const arch = Math.round(w * 0.32); // filas que ocupa el arco de arriba
  const cx = (w - 1) / 2;
  const half = (w - inset * 2) / 2;
  const inside = (x: number, y: number): boolean => {
    if (y >= h - plinth) return x >= 0 && x < w;
    if (x < inset || x >= w - inset) return false;
    if (y < arch) {
      // Arco rebajado: un tercio del ancho arriba es plano.
      const dx = Math.max(0, Math.abs(x - cx) - half * 0.34) / (half * 0.66);
      const top = arch * (1 - Math.sqrt(Math.max(0, 1 - dx * dx)));
      return y >= top;
    }
    return true;
  };
  // Mordidas del borde: piedra gastada.
  const bitten = (x: number, y: number): boolean => {
    const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1);
    return edge && hash(x * 1.3 + seed, y * 0.7) < 0.16;
  };
  // La cruz: brazo vertical y travesaño, en el tercio de arriba de la losa.
  const crossW = Math.max(3, Math.round(w * 0.13));
  const cTop = arch - 1;
  const cBot = Math.round(h * 0.68);
  const barY = cTop + Math.round((cBot - cTop) * 0.25);
  const barH = crossW;
  const barHalf = Math.round(w * 0.24);
  const inCross = (x: number, y: number): boolean =>
    (Math.abs(x - cx) <= crossW / 2 && y >= cTop && y <= cBot) || (Math.abs(x - cx) <= barHalf && y >= barY && y < barY + barH);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y) || bitten(x, y)) continue;
      // Volumen: luz de arriba a la izquierda, más oscuro y húmedo hacia el pie.
      const lx = 1 - (x - inset) / Math.max(1, w - inset * 2);
      const ly = 1 - y / h;
      let k = 2.2 + lx * 1.4 + ly * 1.2 + (hash(x * 0.9 + seed, y * 1.1) - 0.5) * 1.1 + bayer(x, y) * 0.6;
      // Bordes: arista de luz arriba e izquierda, sombra a la derecha y abajo.
      if (!inside(x, y - 1)) k += 1.4;
      if (!inside(x - 1, y)) k += 0.8;
      if (!inside(x + 1, y)) k -= 1.3;
      // El zócalo: un escalón con su arista y su sombra.
      if (y === h - plinth) k += 1.2;
      if (y === h - plinth - 1 && x >= inset && x < w - inset) k -= 0.9;
      if (y >= h - plinth) k -= 0.4;
      // La cruz hundida.
      if (inCross(x, y)) {
        k = 1.2 + (hash(x, y + seed) - 0.5) * 0.5;
        if (!inCross(x, y - 1) || !inCross(x - 1, y)) k = 0.4; // sombra del borde de arriba
        if (!inCross(x + 1, y) || !inCross(x, y + 1)) k = 3.6; // luz del borde de abajo
      }
      const idx = Math.max(0, Math.min(TOMB_STONE.length - 1, Math.round(k)));
      put(p, x, y, TOMB_STONE[idx]);
    }
  }
  // Grietas: una que baja del arco a la derecha y una chica abajo a la izquierda.
  crack(p, Math.round(cx + half * 0.55), Math.round(arch * 0.5), 1, Math.round(h * 0.45), seed, inside);
  crack(p, inset + 2, h - plinth - 2, -1, Math.round(h * 0.18), seed + 5, inside);
  // Musgo: sube del pie por los costados y se junta en el zócalo; algo arriba, en el arco.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y) || bitten(x, y) || inCross(x, y)) continue;
      const fromFoot = (h - 1 - y) / h;
      const side = Math.min(x - inset, w - inset - 1 - x) / w;
      const n = hash(x * 0.37 + seed * 3, y * 0.53) * 0.6 + hash(Math.floor(x / 3), Math.floor(y / 3) + seed) * 0.4;
      const foot = smoothstep(0.42, 0.0, fromFoot + side * 0.9) * 1.25;
      const top = !inside(x, y - 2) && x < cx ? 0.55 : 0;
      if (n < foot * 0.75 || n < top * 0.5) {
        const k = Math.min(TOMB_MOSS.length - 1, Math.max(0, Math.round(1 + n * 3 - (inside(x, y - 1) ? 0 : -1))));
        put(p, x, y, TOMB_MOSS[k]);
      } else if (hash(x * 2.1 + seed, y * 3.7) < 0.025) {
        // Liquen: puntos amarillentos.
        put(p, x, y, mix(TOMB_MOSS[4], 0xc8b86a, 0.5));
      }
    }
  }
  // Matas de pasto al pie, contra la piedra.
  for (let x = 0; x < w; x += 2) {
    const len = Math.floor(hash(x, seed + 9) * 3);
    for (let k = 0; k < len; k++) put(p, x + (k === 2 ? 1 : 0), h - 1 - k, TOMB_MOSS[1 + k]);
  }
  return p;
}

/** Grieta que baja zigzagueando: el fondo oscuro con el labio de abajo claro. */
function crack(p: Pixels, x0: number, y0: number, dir: number, len: number, seed: number, inside: (x: number, y: number) => boolean): void {
  let x = x0;
  for (let i = 0; i < len; i++) {
    const y = y0 + i;
    if (hash(i + seed, 3) < 0.35) x += dir * (hash(i, seed) < 0.7 ? 1 : -1);
    if (!inside(x, y)) break;
    put(p, x, y, TOMB_STONE[0]);
    if (inside(x + 1, y)) put(p, x + 1, y, TOMB_STONE[4]);
  }
}

/** Alto (px) de la vela `i`: de `min` a `max`, estable. */
export const candleHeight = (i: number, min: number, max: number): number => Math.round(min + (max - min) * hash(i, 41));

/**
 * Una vela de `h` px de cera (2 px por unidad): cuerpo cilíndrico (luz a la izquierda, sombra a la derecha, más clara
 * arriba, junto a la llama), el borde de arriba derretido con un labio, chorreaduras por los costados que terminan en
 * gota, el charco de cera al pie y el pabilo. Mide `CANDLE_W` de ancho; el pie (el charco) es la última fila.
 */
export const CANDLE_W = 12;
export function paintCandle(h: number, seed: number): Pixels {
  const W = CANDLE_W;
  const wick = 3;
  const H = h + wick + 2;
  const p = makePixels(W, H);
  const left = 3;
  const right = 8; // cuerpo de 6 px
  const top = wick;
  const bottom = H - 1;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x <= right; x++) {
      const u = (x - left) / (right - left);
      const t = (y - top) / Math.max(1, bottom - top);
      // Cilindro: luz del lado de la llama (arriba) y a la izquierda.
      let k = 2.6 - Math.abs(u - 0.3) * 2.2 + (1 - t) * 1.1 + bayer(x, y) * 0.5;
      if (x === right) k -= 0.8;
      if (x === left) k -= 0.3;
      put(p, x, y, CANDLE_WAX[Math.max(0, Math.min(CANDLE_WAX.length - 1, Math.round(k)))]);
    }
  }
  // El borde de arriba: hundido en el medio (se derritió), con el labio claro.
  for (let x = left; x <= right; x++) {
    const rim = x === left || x === right || hash(x, seed) < 0.3;
    put(p, x, top, rim ? CANDLE_WAX[4] : CANDLE_WAX[1]);
  }
  // Chorreaduras: dos o tres, de largo distinto, que bajan por la cara y terminan en una gota.
  const drips = 3 + Math.floor(hash(seed, 7) * 2);
  for (let i = 0; i < drips; i++) {
    const x = left + Math.floor(hash(seed + i * 3.1, 11) * (right - left + 1));
    const len = 2 + Math.floor(hash(seed + i, 13) * Math.max(2, h * 0.6));
    // La gota: más gorda al final (un píxel de cada lado) y con su sombra debajo.
    for (let k = 0; k <= len && top + k < bottom; k++) put(p, x, top + k, k === len ? CANDLE_WAX[3] : CANDLE_WAX[4]);
    if (top + len + 1 < bottom) put(p, x, top + len + 1, CANDLE_WAX[1]);
    if (x > left) put(p, x - 1, top + len, CANDLE_WAX[3]);
    // Las de los costados sobresalen del cilindro.
    if (x === left || x === right) put(p, x + (x === left ? -1 : 1), top + len, CANDLE_WAX[2]);
  }
  // El charco de cera al pie: más ancho que la vela, con luz arriba.
  const poolL = 1 + Math.floor(hash(seed, 17) * 2);
  const poolR = W - 2 - Math.floor(hash(seed, 19) * 2);
  for (let x = poolL; x <= poolR; x++) {
    put(p, x, bottom, x === poolL || x === poolR ? CANDLE_WAX[1] : CANDLE_WAX[2]);
    if (x > poolL && x < poolR && (x < left || x > right)) put(p, x, bottom - 1, x === poolL + 1 || x === poolR - 1 ? CANDLE_WAX[2] : CANDLE_WAX[4]);
  }
  put(p, poolL + 1, bottom, CANDLE_WAX[3]);
  // El pabilo: negro, apenas torcido, con la punta encendida.
  const wx = 5 + (hash(seed, 23) < 0.5 ? 0 : 1);
  put(p, wx, top - 1, 0x2a2018);
  put(p, wx, top - 2, 0x2a2018);
  put(p, wx + (hash(seed, 29) < 0.5 ? 1 : 0), top - 3, 0xff8a3a);
  return p;
}

/** Medidas de la llama (px a 2 por unidad). */
export const FLAME_W = 7;
export const FLAME_H = 12;

/**
 * Cuadro `f` de la llama: una gota que se estira y se tuerce. `stretch` (0.85..1.15) y `lean` (−1..1) cambian por
 * cuadro; base azul, cuerpo naranja, corazón amarillo y un núcleo casi blanco. El pie de la llama es la última fila.
 */
export function paintFlame(f: number): Pixels {
  const p = makePixels(FLAME_W, FLAME_H);
  const stretch = 0.82 + hash(f, 51) * 0.3;
  const lean = (hash(f, 53) - 0.5) * 2;
  const cx = (FLAME_W - 1) / 2;
  const hh = (FLAME_H - 1) * stretch;
  for (let y = 0; y < FLAME_H; y++) {
    const t = (FLAME_H - 1 - y) / hh; // 0 en el pie, 1 en la punta
    if (t > 1) continue;
    // Gota: ancha abajo, afilada arriba; la punta se tuerce.
    const r = 2.9 * Math.sin(Math.PI * Math.pow(t, 0.62)) * (1 - t * 0.25);
    const c = cx + lean * t * t * 1.6;
    for (let x = 0; x < FLAME_W; x++) {
      const d = Math.abs(x - c) / Math.max(0.6, r);
      if (d > 1) continue;
      const heat = (1 - d) * (1 - t * 0.7);
      let color = heat > 0.62 ? FLAME[4] : heat > 0.4 ? FLAME[3] : heat > 0.18 ? FLAME[2] : FLAME[1];
      // La base, azul.
      if (t < 0.12 && d > 0.35) color = FLAME[0];
      put(p, x, y, color, d > 0.85 ? 190 : 255);
    }
  }
  return p;
}

/** Halo cálido de la llama: un disco tramado que se apaga hacia afuera (se suma a la noche). Radio `r` px. */
export function paintCandleGlow(r: number, color: number): Pixels {
  const size = r * 2 + 1;
  const p = makePixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - r, (y - r) * 1.15) / r;
      if (d >= 1) continue;
      // Bandas de luz (el pixel art no tiene degradé liso): seis escalones tramados que caen rápido, sin anillo.
      const a = Math.pow(1 - d, 2.4) + bayer(x, y) * 0.1;
      const step = Math.floor(Math.max(0, a) * 6) / 6;
      if (step <= 0) continue;
      put(p, x, y, mix(color, 0xfff0c0, 0.3 + step * 0.6), Math.round(step * 230));
    }
  }
  return p;
}

/** Cuadros de la vela: `variants` velas (por alto), `flames` llamas y el halo. */
export function candleFrames(variants: number, minH: number, maxH: number, flames: number, glowR: number, glowColor: number): AtlasFrame[] {
  const out: AtlasFrame[] = [];
  for (let v = 0; v < variants; v++) out.push({ name: `candle_${v}`, px: paintCandle(candleHeight(v, minH, maxH), v + 1) });
  for (let f = 0; f < flames; f++) out.push({ name: `flame_${f}`, px: paintFlame(f) });
  out.push({ name: 'glow', px: paintCandleGlow(glowR, glowColor) });
  return out;
}
