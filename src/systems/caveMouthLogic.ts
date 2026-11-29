import { cellHash } from './terrainDetailLogic';
import { clamp, smoothstep } from './pixelArt';

// Las bocas de cueva de l1 (S122): la luz del día que entra por la boca y se apaga hacia adentro, medida sobre la roca
// del mapa (no sobre el borde de los rect `Cave`), y dónde están las bocas. Lógica pura: la usan LevelScene,
// LevelBackdrop y los tests.

/** El mapa visto por la luz: qué celda es roca y cuál cae dentro de una zona `Cave` (su centro). */
export interface CaveGrid {
  width: number;
  height: number;
  solid: (x: number, y: number) => boolean;
  inCave: (x: number, y: number) => boolean;
}

export interface CaveLightConfig {
  /** Tiles de aire (camino por el aire desde el cielo) en que la luz sigue entera. */
  full: number;
  /** Tiles de aire en que la luz del día ya se apagó del todo (como la cueva de antes). */
  reach: number;
  /**
   * Radio (tiles) con que la luz del aire de alrededor se reparte en la roca, y cuánto crece con la distancia al aire
   * (así una esquina siempre ve aire de varios lados y la luz no salta entre dos vecinas).
   */
  sigma: number;
  sigmaGrow: number;
  /**
   * En la roca honda, lejos del aire, cuánto pesa de qué lado del borde de los rect `Cave` está (por tile de distancia al
   * aire). Ese lado se mide difuminado (`priorBlur` × la distancia al aire): el borde del rect nunca se ve como recta.
   */
  prior: number;
  priorBlur: number;
  /** Ruido de baja frecuencia en la transición (amplitud 0-1 y período en tiles), para que no siga una recta. */
  noise: number;
  noiseScale: number;
  seed: number;
}

/** Celda de aire alcanzada por el cielo con su camino (tiles); `Infinity` si no hay camino. */
const SQRT2 = Math.SQRT2;

/** Montículo binario mínimo de (prioridad, índice), sin asignar por elemento. */
class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(k: number, v: number): void {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(k);
    vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = k;
    vals[i] = v;
  }
  /** Saca el mínimo; devuelve su índice (la prioridad queda en `lastKey`). */
  pop(): number {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    this.lastKey = keys[0];
    const k = keys.pop()!;
    const v = vals.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= k) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = k;
      vals[i] = v;
    }
    return top;
  }
  lastKey = 0;
}

const DIRS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Camino más corto (tiles, en 8 direcciones) desde las celdas `source` por las celdas que deja `pass`. En diagonal solo
 * si las dos celdas de al lado también se pueden pasar (la luz no se cuela por la esquina de dos rocas).
 */
export function pathDistance(
  width: number,
  height: number,
  source: (x: number, y: number) => boolean,
  pass: (x: number, y: number) => boolean,
): Float64Array {
  // En doble precisión: con Float32 el redondeo hacía que un nodo ya visto pareciera mejor y se repitiera.
  const dist = new Float64Array(width * height).fill(Infinity);
  const heap = new MinHeap();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (source(x, y)) {
        dist[y * width + x] = 0;
        heap.push(0, y * width + x);
      }
    }
  }
  const ok = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && pass(x, y);
  while (heap.size > 0) {
    const i = heap.pop();
    const d = heap.lastKey;
    if (d > dist[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    for (const [dx, dy, cost] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!ok(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && !(ok(x + dx, y) && ok(x, y + dy))) continue;
      const nd = d + cost;
      const j = ny * width + nx;
      if (nd < dist[j]) {
        dist[j] = nd;
        heap.push(nd, j);
      }
    }
  }
  return dist;
}

/** Luz del día en el aire a `a` tiles de camino del cielo: 1 hasta `full`, 0 desde `reach`. */
export function daylight(a: number, cfg: Pick<CaveLightConfig, 'full' | 'reach'>): number {
  if (!Number.isFinite(a)) return 0;
  return 1 - smoothstep(cfg.full, cfg.reach, a);
}

/**
 * Luz de cada celda (`y * width + x`): -1 en la roca; 1 en el aire de afuera (el que no cae en una zona `Cave`); en el
 * aire de la cueva, la luz del día según el camino por el aire desde afuera (`daylight`), 0 si no se llega.
 */
export function caveAirLight(grid: CaveGrid, cfg: CaveLightConfig): Float32Array {
  const { width, height } = grid;
  const air = (x: number, y: number) => !grid.solid(x, y);
  const sky = (x: number, y: number) => air(x, y) && !grid.inCave(x, y);
  const path = pathDistance(width, height, sky, air);
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      out[i] = grid.solid(x, y) ? -1 : sky(x, y) ? 1 : daylight(path[i], cfg);
    }
  }
  return out;
}

/** Ruido de valor suave (0..1) con período ≈ `scale` tiles, fijo por semilla. */
export function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const h = (i: number, j: number) => cellHash(i, j, seed, 122);
  const a = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx;
  const b = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
  return a + (b - a) * sy;
}

/**
 * Luz en cada esquina de la grilla (`cy * (width + 1) + cx`, de 0 a 1). Promedio de la luz del aire de alrededor con un
 * peso gaussiano (más ancho lejos del aire, así la roca maciza se funde despacio), más un ruido suave solo en la
 * transición. Donde el núcleo no alcanza ningún aire de cueva, 1 (la roca de afuera no cambia). Las esquinas son las de
 * las casillas: el tinte se interpola entre ellas y no se ven los bloques de 16 px.
 */
export function cornerLight(grid: CaveGrid, airLight: Float32Array, cfg: CaveLightConfig): Float32Array {
  const { width, height } = grid;
  const cw = width + 1;
  const out = new Float32Array(cw * (height + 1)).fill(1);
  const isAir = (x: number, y: number) => airLight[y * width + x] >= 0;
  // Distancia de cada celda al aire, y al aire de cueva (en tiles de camino por cualquier celda).
  const toAir = pathDistance(width, height, isAir, () => true);
  const toCave = pathDistance(width, height, (x, y) => isAir(x, y) && grid.inCave(x, y), () => true);
  const cellAt = (field: Float64Array, cx: number, cy: number) => {
    let m = Infinity;
    for (let y = cy - 1; y <= cy; y++) {
      for (let x = cx - 1; x <= cx; x++) {
        if (x >= 0 && y >= 0 && x < width && y < height) m = Math.min(m, field[y * width + x]);
      }
    }
    return m;
  };
  // Qué tanto queda afuera de los rect `Cave` la roca alrededor de cada esquina (tabla de sumas: cajas en O(1)).
  const sat = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += grid.inCave(x, y) ? 0 : 1;
      sat[(y + 1) * cw + x + 1] = sat[y * cw + x + 1] + row;
    }
  }
  const outsideShare = (cx: number, cy: number, half: number) => {
    const x0 = clamp(Math.round(cx - half), 0, width);
    const x1 = clamp(Math.round(cx + half), 0, width);
    const y0 = clamp(Math.round(cy - half), 0, height);
    const y1 = clamp(Math.round(cy + half), 0, height);
    const area = (x1 - x0) * (y1 - y0);
    if (area <= 0) return 0.5;
    return (sat[y1 * cw + x1] - sat[y0 * cw + x1] - sat[y1 * cw + x0] + sat[y0 * cw + x0]) / area;
  };
  // Una esquina que toca el aire de afuera va con la luz entera: la cara de afuera del cerro es la de afuera.
  const touchesSky = (cx: number, cy: number) => {
    for (let y = cy - 1; y <= cy; y++) {
      for (let x = cx - 1; x <= cx; x++) {
        if (x >= 0 && y >= 0 && x < width && y < height && airLight[y * width + x] >= 0 && !grid.inCave(x, y)) return true;
      }
    }
    return false;
  };
  for (let cy = 0; cy <= height; cy++) {
    for (let cx = 0; cx <= width; cx++) {
      if (touchesSky(cx, cy)) continue;
      const dCave = cellAt(toCave, cx, cy);
      const dAir = cellAt(toAir, cx, cy) + 0.5;
      const sigma = Math.max(cfg.sigma, cfg.sigmaGrow * dAir);
      const r = Math.ceil(3 * sigma);
      // El núcleo no llega a ninguna cueva: roca de afuera. (El camino en 8 direcciones mide hasta un 8 % más que la recta.)
      if (!(dCave < r * 1.09)) continue;
      const inv = 1 / (2 * sigma * sigma);
      // La luz de la cueva cerca (promedio con peso gaussiano) y las distancias al cielo y a la cueva más cercanos: el
      // cielo pesa por lo cerca que está, no por cuánto hay (si no, el cielo abierto aclara toda la roca honda).
      let sw = 0;
      let sl = 0;
      let dSky = Infinity;
      let dCav = Infinity;
      for (let y = Math.max(0, cy - r); y < Math.min(height, cy + r); y++) {
        const dy = y + 0.5 - cy;
        for (let x = Math.max(0, cx - r); x < Math.min(width, cx + r); x++) {
          const l = airLight[y * width + x];
          if (l < 0) continue;
          const dx = x + 0.5 - cx;
          const d2 = dx * dx + dy * dy;
          if (!grid.inCave(x, y)) {
            if (d2 < dSky) dSky = d2;
            continue;
          }
          if (d2 < dCav) dCav = d2;
          const w = Math.exp(-d2 * inv);
          sw += w;
          sl += w * l;
        }
      }
      if (sw <= 1e-9) continue;
      const lc = sl / sw;
      // Lejos del aire, el lado del rect inclina la balanza (difuminado: en el borde del rect no pesa nada).
      const bias = cfg.prior * dAir * (2 * outsideShare(cx, cy, Math.max(1, cfg.priorBlur * dAir)) - 1);
      const ds = Math.max(0, Math.sqrt(dSky) - bias);
      const dc = Math.max(0, Math.sqrt(dCav) + bias);
      const ws = Number.isFinite(dSky) ? Math.exp(-ds * ds * inv) : 0;
      // La cueva pesa menos cuando queda cerca del borde del núcleo: la luz llega a 1 sin saltos donde ya no la ve.
      const wc = Math.exp(-dc * dc * inv) * (1 - smoothstep(0.7 * r, r, Math.sqrt(dCav)));
      if (ws + wc <= 1e-12) continue;
      const light = (ws + wc * lc) / (ws + wc);
      // Ruido solo donde hay transición (0 y 1 quedan quietos).
      // Cerca del aire (lo que se ve junto a las bocas); en la roca muy honda, un degradado liso (sin manchas).
      const n = (smoothNoise(cx, cy, cfg.noiseScale, cfg.seed) * 2 - 1) * (1 - smoothstep(4, 10, dAir));
      out[cy * cw + cx] = clamp(light + cfg.noise * n * 4 * light * (1 - light), 0, 1);
    }
  }
  return out;
}

/** Una boca: donde el aire de afuera toca el aire de la cueva, de costado. */
export interface CaveMouth {
  /** Columna de borde (tiles): la línea entre la última columna de un lado y la primera del otro. */
  edge: number;
  /** Primera y última fila del aire abierto. */
  top: number;
  bottom: number;
  /** De qué lado está la cueva. */
  cave: 'left' | 'right';
  /**
   * Filas, debajo o arriba de la abertura, en que la roca de afuera da a la cueva justo en el borde (la pared de la boca
   * sigue de un lado): ahí el marco de la boca también tapa.
   */
  wallTop: number;
  wallBottom: number;
}

/** Las bocas del mapa (de izquierda a derecha y de arriba abajo). */
export function findMouths(grid: CaveGrid): CaveMouth[] {
  const { width, height } = grid;
  const air = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && !grid.solid(x, y);
  const caveAir = (x: number, y: number) => air(x, y) && grid.inCave(x, y);
  const skyAir = (x: number, y: number) => air(x, y) && !grid.inCave(x, y);
  const mouths: CaveMouth[] = [];
  for (let edge = 1; edge < width; edge++) {
    for (const cave of ['left', 'right'] as const) {
      const inside = cave === 'left' ? edge - 1 : edge;
      const outside = cave === 'left' ? edge : edge - 1;
      let y = 0;
      while (y < height) {
        if (!(caveAir(inside, y) && skyAir(outside, y))) {
          y++;
          continue;
        }
        const top = y;
        while (y < height && caveAir(inside, y) && skyAir(outside, y)) y++;
        const bottom = y - 1;
        // La pared de afuera que da a la cueva (roca afuera, aire de cueva adentro), pegada a la abertura.
        const wall = (row: number) => grid.solid(outside, row) && caveAir(inside, row);
        let wallTop = top;
        while (wallTop > 0 && wall(wallTop - 1)) wallTop--;
        let wallBottom = bottom;
        while (wallBottom < height - 1 && wall(wallBottom + 1)) wallBottom++;
        mouths.push({ edge, top, bottom, cave, wallTop, wallBottom });
      }
    }
  }
  return mouths.sort((a, b) => a.edge - b.edge || a.top - b.top);
}

/** Un rect `Cave` en tiles. */
export interface CaveRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Dónde se corta el fondo de cueva a cada lado de cada rect (unidades). El corte no va en el borde del rect sino
 * metido `inset` unidades dentro de la roca: así las muescas de la cara de una casilla muestran el fondo del lado al que
 * da. Hacia adentro de la cueva si la roca está adentro en alguna fila (la boca la tapa el marco); hacia afuera si solo
 * está afuera. Contra otro rect, se pasa una casilla (los dos dibujan lo mismo ahí). Sin roca en el borde, el borde.
 */
export function caveCropEdges(
  grid: CaveGrid,
  rects: readonly CaveRect[],
  tile: number,
  inset: number,
): { left: number; right: number }[] {
  const { width, height } = grid;
  const solid = (x: number, y: number) => x < 0 || x >= width || grid.solid(x, y);
  const covered = (x: number, y: number) =>
    rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  return rects.map((r) => {
    const side = (edge: number, inward: 1 | -1) => {
      const inside = inward === 1 ? edge : edge - 1;
      const outside = inward === 1 ? edge - 1 : edge;
      const rows: number[] = [];
      for (let y = r.y; y < Math.min(height, r.y + r.height); y++) rows.push(y);
      if (edge <= 0 || edge >= width) return edge * tile;
      if (rows.every((y) => covered(outside, y))) return edge * tile - inward * tile;
      const inSolid = rows.some((y) => solid(inside, y) && !solid(outside, y));
      const outSolid = rows.some((y) => solid(outside, y) && !solid(inside, y));
      if (inSolid) return edge * tile + inward * inset;
      if (outSolid) return edge * tile - inward * inset;
      return edge * tile;
    };
    return { left: side(r.x, 1), right: side(r.x + r.width, -1) };
  });
}

/** Luz (0-1) en un punto del mundo (unidades), interpolada entre las cuatro esquinas de su casilla. */
export function lightAt(corners: Float32Array, width: number, height: number, tile: number, x: number, y: number): number {
  const fx = clamp(x / tile, 0, width);
  const fy = clamp(y / tile, 0, height);
  const cx = Math.min(width - 1, Math.floor(fx));
  const cy = Math.min(height - 1, Math.floor(fy));
  const tx = fx - cx;
  const ty = fy - cy;
  const cw = width + 1;
  const a = corners[cy * cw + cx];
  const b = corners[cy * cw + cx + 1];
  const c = corners[(cy + 1) * cw + cx];
  const d = corners[(cy + 1) * cw + cx + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
