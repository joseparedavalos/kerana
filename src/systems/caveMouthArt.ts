import { cellHash } from './terrainDetailLogic';
import type { CaveGrid, CaveMouth } from './caveMouthLogic';
import { bayer, clamp, makePixels, mix, put, type Pixels } from './pixelArt';

// Arte de las bocas de cueva de l1 (S122), por código y siempre igual (semilla por boca). Tres piezas por boca, en el
// mundo (no se mueven con el fondo):
// - el marco (`paintMouthFrame`): el borde de roca de la boca en el plano del fondo, una franja dentada que tapa el
//   corte del fondo de cueva en la abertura; del lado del cielo, el filo con luz; del lado de la cueva, la sombra;
// - el arco (`paintMouthArch`): la ceja de roca que cuelga en la esquina de la entrada con su borde dentado, salientes
//   con musgo y pasto en la cara de afuera, piedras al pie, raíces y lianas colgando;
// - la luz (`mouthGlowPixels`): la luz del día sobre el fondo de cueva cerca de la boca (se dibuja en modo pantalla).
// La roca del marco y del arco se tiñe con la misma luz que la roca del mapa (`light`). Lógica pura: devuelve píxeles.

export interface MouthPalette {
  rock: readonly string[];
  glow: readonly string[];
  moss: readonly string[];
  soil: readonly string[];
}

export interface MouthEdgeConfig {
  /** Lo que el fondo de cueva asoma más allá del borde en la abertura (unidades), y su dentado. */
  outMin: number;
  outJag: number;
  /** Lo que asoma arriba (bajo la ceja) y abajo (sobre el piso) de la abertura. */
  outTop: number;
  outBottom: number;
  /** Qué parte del alto de la abertura ocupa cada ensanche (0-1). */
  endSpan: number;
  /** Largo de cada diente del borde (unidades, mínimo y máximo). */
  stepMin: number;
  stepMax: number;
  /** En la pared que sigue la boca (roca afuera, cueva adentro), lo que el fondo se mete en esa roca (sus muescas). */
  wallIn: number;
  /** Ancho del filo oscuro del lado de la cueva (unidades, 1 o 2 según el tramo). */
  rim: number;
}

export interface MouthArchConfig {
  /** Salientes en la cara de afuera: hasta dónde suben (unidades sobre la abertura) y cuánto asoman como mucho. */
  faceHigh: number;
  faceOut: number;
  /** La ceja de la esquina: cuánto asoma afuera, cuánto entra bajo el techo, cuánto cuelga y cuánto sube por la cara. */
  browOut: number;
  /** Lo que la ceja y las salientes tapan del filo de la casilla (unidades): el filo recto queda debajo. */
  cover: number;
  browIn: number;
  browDown: number;
  browUp: number;
  /** Dientes bajo la ceja y el techo: hasta dónde (unidades hacia adentro), ancho y largo cerca y lejos del borde. */
  teethReach: number;
  teethWidthMin: number;
  teethWidthMax: number;
  teethLongMax: number;
  teethShortMax: number;
  /** Piedras al pie de la boca: cuántas y hasta dónde afuera (unidades). */
  stones: number;
  stoneOut: number;
  /** Raíces: cuántas, de dónde a dónde (unidades hacia adentro) y largo. */
  roots: number;
  rootFrom: number;
  rootTo: number;
  rootLongMin: number;
  rootLongMax: number;
  /** Lianas: cuántas, desde dónde (unidades hacia afuera desde el borde; negativo es adentro), largo. */
  lianas: number;
  lianaFrom: number;
  lianaTo: number;
  lianaLongMin: number;
  lianaLongMax: number;
  /** Margen del lienzo (unidades). */
  pad: number;
}

/** Un dibujo en el mundo: píxeles, esquina (unidades) y px por unidad. */
export interface Placed {
  px: Pixels;
  x: number;
  y: number;
  detail: number;
}

/** Luz (0-1) en un punto del mundo (unidades) y el tinte de la roca sin luz. */
export interface MouthLight {
  at: (x: number, y: number) => number;
  dark: number;
}

const hex = (s: string): number => parseInt(s.replace('#', ''), 16);

/** `c` multiplicado por la luz: de `dark` (luz 0) a sin cambio (luz 1), como el tinte de la roca del mapa. */
export function litColor(c: number, light: number, dark: number): number {
  const t = mix(dark, 0xffffff, clamp(light, 0, 1));
  const ch = (k: number) => Math.round((((c >> k) & 255) * ((t >> k) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Dentado: un valor por tramos de largo `min`..`max` (unidades), de -1 a 1, fijo por semilla. */
export function jag(v: number, seed: number, salt: number, min: number, max: number): number {
  let at = -256;
  let k = 0;
  for (;;) {
    const len = min + Math.floor(cellHash(k, salt, seed, 1) * (max - min + 1));
    if (v < at + len) return cellHash(k, salt, seed, 2) * 2 - 1;
    at += len;
    k++;
    if (k > 8192) return 0;
  }
}

/**
 * Hasta dónde se ve el fondo de cueva en la fila `y` (unidades del mundo), medido hacia el cielo desde el borde de la
 * boca: en la abertura, un borde dentado que se abre arriba (bajo la ceja) y abajo (sobre las piedras); en la pared que
 * sigue la boca, `wallIn` dentro de esa roca (sus muescas muestran la cueva). Fuera de esas filas, null.
 */
export function mouthEdge(m: CaveMouth, tile: number, cfg: MouthEdgeConfig, seed: number, y: number): number | null {
  const top = m.top * tile;
  const bottom = (m.bottom + 1) * tile;
  if (y < m.wallTop * tile || y >= (m.wallBottom + 1) * tile) return null;
  if (y < top || y >= bottom) return cfg.wallIn;
  const t = clamp((y + 0.5 - top) / (bottom - top), 0, 1);
  const upper = Math.max(0, 1 - t / cfg.endSpan);
  const lower = Math.max(0, (t - (1 - cfg.endSpan)) / cfg.endSpan);
  const j = jag(y, seed, 11, cfg.stepMin, cfg.stepMax);
  const out = cfg.outMin + (cfg.outTop - cfg.outMin) * upper * upper + (cfg.outBottom - cfg.outMin) * lower * lower + cfg.outJag * j;
  return Math.max(1, Math.round(out));
}

/** Un tramo del fondo de cueva: de `y0` a `y1` y de `x0` a `x1` (unidades del mundo). */
export interface MouthBand {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Los tramos que el fondo de cueva suma más allá de su corte (`crop`: la línea del recorte del rect, unidades) para
 * llegar al borde dentado de la boca. Filas seguidas con el mismo borde van en un solo tramo.
 */
export function mouthBands(m: CaveMouth, tile: number, cfg: MouthEdgeConfig, seed: number, crop: number): MouthBand[] {
  const s = m.cave === 'left' ? 1 : -1;
  const edge = m.edge * tile;
  const bands: MouthBand[] = [];
  for (let y = m.wallTop * tile; y < (m.wallBottom + 1) * tile; y++) {
    const u = mouthEdge(m, tile, cfg, seed, y);
    if (u === null) continue;
    const xb = edge + s * u;
    const x0 = Math.min(crop, xb);
    const x1 = Math.max(crop, xb);
    if (x1 <= x0) continue;
    const last = bands.at(-1);
    if (last && last.y1 === y && last.x0 === x0 && last.x1 === x1) last.y1 = y + 1;
    else bands.push({ x0, x1, y0: y, y1: y + 1 });
  }
  return bands;
}

/**
 * El filo de la boca: una línea fina y oscura de roca del lado de la cueva, sobre el borde dentado del fondo de cueva
 * (el canto de la pared de atrás, en sombra). 1 px por unidad, como las casillas; solo en la abertura.
 */
export function paintMouthRim(m: CaveMouth, tile: number, cfg: MouthEdgeConfig, pal: MouthPalette, seed: number, light: MouthLight): Placed {
  const rock = pal.rock.map(hex);
  const s = m.cave === 'left' ? 1 : -1;
  const edge = m.edge * tile;
  const y0 = m.top * tile;
  const y1 = (m.bottom + 1) * tile;
  const reach = Math.ceil(Math.max(cfg.outTop, cfg.outBottom) + cfg.outJag + 1);
  const deep = cfg.rim + 2;
  const x0 = s === 1 ? edge - deep : edge - reach;
  const w = deep + reach;
  const px = makePixels(w, y1 - y0);
  for (let y = y0; y < y1; y++) {
    const ub = mouthEdge(m, tile, cfg, seed, y)!;
    const prev = mouthEdge(m, tile, cfg, seed, y - 1) ?? ub;
    const width = cellHash(Math.floor(y / 3), 0, seed, 13) < 0.5 ? cfg.rim : Math.max(1, cfg.rim - 1);
    for (let k = 1; k <= width; k++) {
      const u = ub - k;
      const x = s === 1 ? edge + u : edge - 1 - u;
      // El canto en sombra; donde el borde da un paso hacia afuera, el escalón lleva el tono de la roca con luz.
      const c = k === 1 ? rock[1] : ub > prev ? rock[3] : rock[2];
      put(px, x - x0, y - y0, litColor(c, light.at(x + 0.5, y + 0.5), light.dark));
    }
  }
  return { px, x: x0, y: y0, detail: 1 };
}

/** Dibuja un rectángulo lleno en px (sin salirse). */
function fill(px: Pixels, x: number, y: number, w: number, h: number, c: number, a = 255): void {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(px, x + i, y + j, c, a);
}

/** Rocas del arco: 1 roca, 0 nada; en unidades, columnas por u (hacia el cielo desde el borde). */
class RockMask {
  readonly cells: Uint8Array;
  constructor(readonly u0: number, readonly u1: number, readonly y0: number, readonly y1: number) {
    this.cells = new Uint8Array((u1 - u0) * (y1 - y0));
  }
  has(u: number, y: number): boolean {
    if (u < this.u0 || u >= this.u1 || y < this.y0 || y >= this.y1) return false;
    return this.cells[(y - this.y0) * (this.u1 - this.u0) + (u - this.u0)] === 1;
  }
  set(u: number, y: number): void {
    if (u < this.u0 || u >= this.u1 || y < this.y0 || y >= this.y1) return;
    this.cells[(y - this.y0) * (this.u1 - this.u0) + (u - this.u0)] = 1;
  }
}

/**
 * El arco de la boca, 2 px por unidad (la roca en bloques de 2 × 2, como la de las casillas; las raíces y las lianas,
 * finas como los props). Va detrás del terreno (lo que cae dentro de una casilla no se ve: sale de la roca) y de Kerana.
 */
export function paintMouthArch(
  grid: CaveGrid,
  m: CaveMouth,
  tile: number,
  cfg: MouthArchConfig,
  pal: MouthPalette,
  seed: number,
  light: MouthLight,
  /** Tramos (unidades del mundo, x) donde no cuelga nada: la liana que se corta, otros props. */
  keepClear: readonly (readonly [number, number])[] = [],
): Placed {
  const D = 2;
  const rock = pal.rock.map(hex);
  const glow = pal.glow.map(hex);
  const moss = pal.moss.map(hex);
  const soil = pal.soil.map(hex);
  const s = m.cave === 'left' ? 1 : -1;
  const edge = m.edge * tile;
  const ceil = m.top * tile; // la cara de abajo del techo
  const floor = (m.bottom + 1) * tile; // el piso de la abertura
  const inside = m.cave === 'left' ? m.edge - 1 : m.edge;
  const outside = m.cave === 'left' ? m.edge : m.edge - 1;
  const uMin = -cfg.teethReach - cfg.pad;
  const uMax = Math.max(cfg.browOut, cfg.stoneOut, cfg.lianaTo) + cfg.pad + 4;
  const top = Math.max(0, ceil - cfg.faceHigh - cfg.pad);
  const bottom = Math.min(grid.height * tile, Math.max(floor + cfg.pad, ceil + cfg.lianaLongMax + cfg.browDown + cfg.pad));
  const left = s === 1 ? edge + uMin : edge - uMax;
  const px = makePixels((uMax - uMin) * D, (bottom - top) * D);
  /** x del mundo de la unidad u (la que cubre de x a x + 1). */
  const xOf = (u: number) => (s === 1 ? edge + u : edge - 1 - u);
  const cellOf = (u: number, y: number) => ({ cx: Math.floor(xOf(u) / tile), cy: Math.floor(y / tile) });
  const solidAt = (u: number, y: number) => {
    const { cx, cy } = cellOf(u, y);
    return cx >= 0 && cy >= 0 && cx < grid.width && cy < grid.height && grid.solid(cx, cy);
  };
  const cleared = (u: number) => keepClear.some(([a, b]) => xOf(u) >= a && xOf(u) <= b);
  const h = (a: number, b: number, salt: number) => cellHash(a, b, seed, salt);
  const rockMask = new RockMask(uMin, uMax, top, bottom);
  const fillRock = (u: number, ya: number, yb: number) => {
    for (let y = ya; y < yb; y++) rockMask.set(u, y);
  };
  const faceAt = (y: number) => {
    const cy = Math.floor(y / tile);
    return cy >= 0 && cy < grid.height && grid.solid(inside, cy) && !grid.solid(outside, cy);
  };
  // 1. Salientes en la cara de afuera, sobre la ceja: lajas chicas (más anchas que altas) que tapan el filo y asoman.
  {
    let y = ceil - cfg.browUp - 2;
    let k = 0;
    while (y > top + 3) {
      const gap = 4 + Math.floor(h(k, 0, 61) * 9);
      const tall = 2 + Math.floor(h(k, 3, 64) * 3);
      if (faceAt(y - 1) && faceAt(y - tall) && h(k, 1, 62) < 0.75) {
        const out = 1 + Math.floor(h(k, 2, 63) * cfg.faceOut);
        for (let u = -cfg.cover; u < out; u++) fillRock(u, y - tall, y - (u === out - 1 && tall > 2 ? 1 : 0));
      }
      y -= gap + tall;
      k++;
    }
  }
  // 2. La ceja: tapa la esquina del techo (el filo de la cara y el de abajo) y cuelga redondeada, con el borde dentado.
  const browBottom = new Map<number, number>();
  for (let u = -cfg.browIn; u < cfg.browOut; u++) {
    const t = u >= 0 ? (u + 1) / cfg.browOut : -u / cfg.browIn;
    const hang = u >= 0 ? 1 - 0.7 * t * t : Math.exp(-((t * 1.5) ** 2));
    const yb = ceil + Math.round(cfg.browDown * hang + 1.5 * jag(u, seed, 21, 1, 3));
    // Por la cara sube cada vez menos hacia afuera; bajo el techo, solo el filo de la casilla.
    const yt =
      u >= 0
        ? ceil - Math.round(cfg.browUp * (1 - Math.pow(t, 0.8)) + 1.5 * jag(u, seed, 22, 1, 2))
        : u >= -cfg.cover
          ? ceil - cfg.browUp
          : ceil - cfg.cover;
    if (u < 0 && !solidAt(u, ceil - 1)) continue;
    fillRock(u, yt, Math.max(yt + 1, yb));
    browBottom.set(u, Math.max(ceil, yb));
  }
  // 3. Dientes bajo la ceja y el techo: más largos cerca del borde, cortos hacia adentro; solo bajo roca.
  {
    let u = cfg.browOut - 2;
    let k = 0;
    while (u > -cfg.teethReach) {
      const wdt = cfg.teethWidthMin + Math.floor(h(k, 0, 51) * (cfg.teethWidthMax - cfg.teethWidthMin + 1));
      const near = Math.exp(-(((u + 3) / 12) ** 2));
      const long = Math.round(1 + (cfg.teethShortMax - 1) * h(k, 1, 52) + (cfg.teethLongMax - cfg.teethShortMax) * near * (0.4 + 0.6 * h(k, 2, 53)));
      const tip = u - Math.floor(wdt / 2);
      const base = (q: number) => browBottom.get(q) ?? (solidAt(q, ceil - 1) ? ceil : -1);
      for (let q = tip - Math.floor(wdt / 2); q <= tip + Math.floor(wdt / 2); q++) {
        const b = base(q);
        if (b < 0) continue;
        // Ancho que se afina hacia la punta (forma de cuña con un escalón).
        const reachQ = Math.round(long * (1 - Math.abs(q - tip) / (wdt / 2 + 0.5)) + (h(k, q, 55) < 0.25 ? -1 : 0));
        fillRock(q, b, b + Math.max(0, reachQ));
      }
      u -= wdt + Math.floor(h(k, 4, 56) * 3);
      k++;
    }
  }
  // 4. Piedras al pie, sobre el piso de la abertura (solo donde hay piso debajo).
  for (let n = 0; n < cfg.stones; n++) {
    const uc = Math.round(-3 + h(n, 0, 91) * (cfg.stoneOut + 3));
    const w = 3 + Math.floor(h(n, 1, 92) * 4);
    const ht = 2 + Math.floor(h(n, 2, 93) * 3);
    for (let q = uc - Math.floor(w / 2); q < uc - Math.floor(w / 2) + w; q++) {
      if (!solidAt(q, floor)) continue;
      const e = Math.abs(q - uc) / (w / 2 + 0.5);
      const hh = Math.max(1, Math.round(ht * Math.sqrt(Math.max(0, 1 - e * e))));
      fillRock(q, floor - hh, floor + 1);
    }
  }
  // Sombreado de la roca: arriba con luz (y musgo afuera), el filo de afuera claro, abajo y adentro en sombra.
  const air = (u: number, y: number) => !rockMask.has(u, y) && !solidAt(u, y);
  for (let y = top; y < bottom; y++) {
    for (let u = uMin; u < uMax; u++) {
      if (!rockMask.has(u, y)) continue;
      const upOpen = air(u, y - 1);
      const downOpen = air(u, y + 1);
      const outOpen = air(u + 1, y);
      const inOpen = air(u - 1, y);
      const d = bayer(u, y);
      // Lo que cuelga bajo la línea del techo va en sombra (la panza de la ceja y los dientes); el filo de afuera, claro.
      const hanging = y >= ceil;
      let c: number;
      if (upOpen) c = u >= -2 ? glow[0] : rock[3];
      else if (downOpen) c = hanging ? rock[0] : rock[1];
      else if (outOpen) c = rock[4];
      else if (inOpen) c = rock[1];
      else if (air(u + 2, y) || air(u, y - 2)) c = rock[3];
      else if (hanging) c = air(u, y + 2) || air(u, y + 3) || d > 0.35 ? rock[1] : rock[2];
      else if (air(u, y + 2) || air(u - 2, y)) c = d > 0.3 ? rock[1] : rock[2];
      else c = rock[2];
      const g = h(u, y, 57);
      if (!upOpen && !outOpen) {
        if (g < 0.07) c = mix(c, rock[1], 0.7);
        else if (g > 0.95) c = rock[3];
      }
      // Musgo sobre lo que mira arriba, afuera de la boca.
      if (upOpen && u >= -1 && h(u, y, 43) < 0.8) c = h(u, y, 44) < 0.5 ? moss[3] : moss[4];
      fill(px, (xOf(u) - left) * D, (y - top) * D, D, D, litColor(c, light.at(xOf(u) + 0.5, y + 0.5), light.dark));
    }
  }
  const fine = (xu: number, yu: number, c: number) => {
    const ix = Math.round((xu - left) * D);
    const iy = Math.round((yu - top) * D);
    put(px, ix, iy, litColor(c, light.at(xu, yu), light.dark));
  };
  // Matas de pasto sobre el musgo (finas, a 2 px por unidad).
  for (let y = top + 1; y < bottom; y++) {
    for (let u = -1; u < uMax; u++) {
      if (!rockMask.has(u, y) || !air(u, y - 1) || h(u, y, 45) > 0.45) continue;
      const tall = 2 + Math.floor(h(u, y, 46) * 4);
      const lean = h(u, y, 47) < 0.5 ? -1 : 1;
      for (let j = 1; j <= tall; j++) fine(xOf(u) + 0.5 + (j > tall / 2 ? lean / D : 0), y - j / D, j <= 1 ? moss[3] : j < tall ? moss[4] : moss[5]);
    }
  }
  // 5. Raíces que cuelgan del techo, adentro de la boca: torcidas, más gruesas arriba, con raicillas.
  for (let n = 0; n < cfg.roots; n++) {
    const ru = -Math.round(cfg.rootFrom + h(n, 0, 71) * (cfg.rootTo - cfg.rootFrom));
    if (cleared(ru) || !solidAt(ru, ceil - 1)) continue;
    let y0 = browBottom.get(ru) ?? ceil;
    while (rockMask.has(ru, y0)) y0++;
    const long = cfg.rootLongMin + h(n, 1, 72) * (cfg.rootLongMax - cfg.rootLongMin);
    const phase = h(n, 2, 73) * Math.PI * 2;
    const x0 = xOf(ru) + 0.5;
    for (let j = 0; j < long * D; j++) {
      const yu = y0 - 0.5 + j / D;
      const t = j / (long * D);
      const xu = x0 + Math.sin(phase + t * 5) * 1.2 * t;
      fine(xu, yu, t > 0.85 ? soil[1] : j % 5 === 0 ? soil[3] : soil[2]);
      if (t < 0.4) fine(xu + 1 / D, yu, t < 0.15 ? soil[3] : soil[1]);
      if (j > 4 && h(n, j, 74) < 0.07) {
        const dir = h(n, j, 75) < 0.5 ? -1 : 1;
        for (let q = 1; q <= 3; q++) fine(xu + (dir * q) / D, yu + q / D, soil[1]);
      }
    }
  }
  // 6. Lianas que caen de la ceja, por delante de la boca: un tallo fino con hojas alternadas.
  for (let n = 0; n < cfg.lianas; n++) {
    const lu = Math.round(cfg.lianaFrom + h(n, 0, 81) * (cfg.lianaTo - cfg.lianaFrom));
    if (cleared(lu)) continue;
    let y0 = browBottom.get(lu) ?? (solidAt(lu, ceil - 1) ? ceil : -1);
    if (y0 < 0) continue;
    while (rockMask.has(lu, y0)) y0++;
    const long = cfg.lianaLongMin + h(n, 1, 82) * (cfg.lianaLongMax - cfg.lianaLongMin);
    const phase = h(n, 2, 83) * Math.PI * 2;
    const x0 = xOf(lu) + 0.5;
    let side = h(n, 3, 84) < 0.5 ? -1 : 1;
    for (let j = 0; j < long * D; j++) {
      const yu = y0 - 0.5 + j / D;
      const t = j / (long * D);
      const xu = x0 + Math.sin(phase + t * 3.2) * 1.4 * t;
      // Tallo de 2 px arriba y de 1 en la punta.
      fine(xu, yu, t < 0.4 ? moss[1] : moss[2]);
      if (t < 0.7) fine(xu + 1 / D, yu, moss[3]);
      if (j > 3 && j % 6 === 0) {
        // Hoja: un óvalo chico que sale de costado y cae, con su lado claro.
        const lx = xu + (side > 0 ? 2 : -1) / D;
        fine(lx, yu, moss[4]);
        fine(lx + side / D, yu, moss[4]);
        fine(lx, yu + 1 / D, moss[3]);
        fine(lx + side / D, yu + 1 / D, moss[4]);
        fine(lx + (2 * side) / D, yu + 1 / D, moss[5]);
        fine(lx + side / D, yu + 2 / D, moss[3]);
        side = -side;
      }
    }
  }
  return { px, x: left, y: top, detail: D };
}

/**
 * La luz del día sobre el fondo de cueva cerca de la boca, un texel cada `res` unidades (la escena lo agranda con filtro
 * lineal), con la luz del aire de cueva (`airLight`, interpolada entre los centros de las celdas) en el color dado. En la
 * roca y en el aire de afuera pegado a la cueva, la luz del aire de cueva de al lado (así no se apaga al acercarse al
 * borde); más allá del borde dentado de la boca (`mouthEdge`) y en el resto del aire de afuera, nada.
 */
export function mouthGlowPixels(
  grid: CaveGrid,
  airLight: Float32Array,
  m: CaveMouth,
  tile: number,
  edgeCfg: MouthEdgeConfig,
  seed: number,
  reach: number,
  color: number,
  strength: number,
  res: number,
): { px: Pixels; x: number; y: number; res: number } {
  const { width, height } = grid;
  const s = m.cave === 'left' ? 1 : -1;
  const edge = m.edge * tile;
  const span = Math.ceil(reach) + 2;
  const cx0 = Math.max(0, m.cave === 'left' ? m.edge - span : m.edge - 1);
  const cx1 = Math.min(width, m.cave === 'left' ? m.edge + 1 : m.edge + span);
  const cy0 = Math.max(0, m.top - span);
  const cy1 = Math.min(height, m.bottom + 1 + span);
  const cave = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && airLight[y * width + x] >= 0 && grid.inCave(x, y);
  // Luz por celda: la del aire de cueva; en la roca y en el aire de afuera, la más alta del aire de cueva de al lado.
  const cell = (x: number, y: number) => {
    x = clamp(x, 0, width - 1);
    y = clamp(y, 0, height - 1);
    if (cave(x, y)) return airLight[y * width + x];
    let l = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (cave(x + dx, y + dy)) l = Math.max(l, airLight[(y + dy) * width + x + dx]);
    return l;
  };
  const w = ((cx1 - cx0) * tile) / res;
  const hgt = ((cy1 - cy0) * tile) / res;
  const px = makePixels(w, hgt);
  for (let ty = 0; ty < hgt; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const wx = cx0 * tile + (tx + 0.5) * res;
      const wy = cy0 * tile + (ty + 0.5) * res;
      const fx = wx / tile - 0.5;
      const fy = wy / tile - 0.5;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const ax = fx - ix;
      const ay = fy - iy;
      let l = (cell(ix, iy) * (1 - ax) + cell(ix + 1, iy) * ax) * (1 - ay) + (cell(ix, iy + 1) * (1 - ax) + cell(ix + 1, iy + 1) * ax) * ay;
      // Del lado del cielo: solo hasta el borde dentado de la boca.
      const u = s === 1 ? wx - edge : edge - wx;
      if (u > 0) {
        const ub = mouthEdge(m, tile, edgeCfg, seed, Math.floor(wy));
        const sky = !grid.solid(Math.floor(wx / tile), Math.floor(wy / tile));
        if (ub === null ? sky : u >= ub && sky) l = 0;
      }
      if (tx === 0 || ty === 0 || tx === w - 1 || ty === hgt - 1) l = 0;
      const k = clamp(l * strength, 0, 1);
      const r = Math.round(((color >> 16) & 255) * k);
      const g = Math.round(((color >> 8) & 255) * k);
      const b = Math.round((color & 255) * k);
      put(px, tx, ty, (r << 16) | (g << 8) | b, 255);
    }
  }
  return { px, x: cx0 * tile, y: cy0 * tile, res };
}
