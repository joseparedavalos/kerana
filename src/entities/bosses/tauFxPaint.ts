import { GAMEPLAY } from '../../config/gameplay';
import { type AtlasFrame, bayer, clamp, hash, makePixels, mix, put, type Pixels } from '../../systems/pixelArt';

// El dibujo de los ataques de Tau (S132), pintado una vez a `fx.detail` píxeles por unidad: notas, rayos, el rayo de la
// estrella, el aro de la hipnosis, el humo de la fase 3, bocanadas y jirones, el halo de la forma real, y las sombras de
// los ecos y el borde de luz de `tau_true` (estas dos, a partir de los píxeles de los sprites). Lógica pura: TauFx.ts
// sube las texturas y mueve las piezas. Ninguna de estas medidas cambia una caja de daño.
const CFG = GAMEPLAY.tau;
const FX = CFG.fx;
const D = FX.detail;

export const FX_FRAMES = {
  quarter: 'note_quarter',
  eighth: 'note_eighth',
  noteGlow: 'note_glow',
  noteTrail: 'note_trail',
  bolt: (i: number) => `bolt_${i}`,
  boltGlow: 'bolt_glow',
  beam: (i: number) => `beam_${i}`,
  dash: (i: number) => `ring_dash_${i}`,
  spark: (family: SparkFamily, i: number) => `spark_${family}_${i}`,
  puff: (i: number) => `puff_${i}`,
  wisp: (i: number) => `wisp_${i}`,
  trueHalo: 'true_halo',
} as const;

export type SparkFamily = 'note' | 'bolt' | 'beam';
export const SPARK_KINDS = 3;
export const WISP_KINDS = 3;

/** Dónde cae el centro de la cabeza de la nota en su cuadro (píxeles): ahí va la caja de daño. */
export const NOTE_PIVOT = { x: 7, y: 19, width: 17, height: 25 } as const;

/** Rellena con contorno: `shape` marca los píxeles del dibujo; el contorno va por fuera (4 vecinos) en `outline`. */
function outlineShape(p: Pixels, shape: Uint8Array, outline: number): void {
  const { width: w, height: h } = p;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (shape[y * w + x]) continue;
      const n =
        (x > 0 && shape[y * w + x - 1]) || (x < w - 1 && shape[y * w + x + 1]) || (y > 0 && shape[(y - 1) * w + x]) || (y < h - 1 && shape[(y + 1) * w + x]);
      if (n) put(p, x, y, outline);
    }
  }
}

/**
 * Nota musical (negra o corchea) en el cian de las notas: cabeza ovalada inclinada con la luz arriba a la izquierda,
 * plica a la derecha y, la corchea, el corchete que baja curvo. Contorno oscuro. El centro de la cabeza, en `NOTE_PIVOT`.
 */
export function paintNote(kind: 'quarter' | 'eighth', ramp: readonly number[] = FX.note.ramp): Pixels {
  const { width: w, height: h, x: hx, y: hy } = NOTE_PIVOT;
  const p = makePixels(w, h);
  const shape = new Uint8Array(w * h);
  const tone = new Int8Array(w * h).fill(-1);
  const set = (x: number, y: number, t: number) => {
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return;
    shape[y * w + x] = 1;
    tone[y * w + x] = t;
  };
  // Cabeza: óvalo de 9 × 6 inclinado unos 22°.
  const tilt = (-22 * Math.PI) / 180;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  for (let y = hy - 5; y <= hy + 5; y++) {
    for (let x = hx - 6; x <= hx + 6; x++) {
      const dx = x + 0.5 - (hx + 0.5);
      const dy = y + 0.5 - (hy + 0.5);
      const u = (dx * c + dy * s) / 4.6;
      const v = (-dx * s + dy * c) / 3.1;
      const d = u * u + v * v;
      if (d > 1) continue;
      // Luz arriba a la izquierda: la cara clara, el brillo y la sombra abajo a la derecha.
      const lit = -(dx * 0.7 + dy * 0.7) / 4;
      let t = lit > 0.35 ? 4 : lit > -0.05 ? 3 : 2;
      if (d < 0.35 && lit > 0.2) t = 5;
      set(x, y, t);
    }
  }
  // Plica: dos píxeles de ancho, del costado derecho de la cabeza hasta arriba (la izquierda, más clara).
  const sx = hx + 3;
  for (let y = 2; y <= hy - 1; y++) {
    set(sx, y, 4);
    set(sx + 1, y, 3);
  }
  if (kind === 'eighth') {
    // Corchete: baja curvo hacia la derecha y vuelve, de dos píxeles de grueso.
    const flag: [number, number][] = [
      [sx + 2, 3], [sx + 2, 4], [sx + 3, 4], [sx + 3, 5], [sx + 4, 5], [sx + 4, 6], [sx + 5, 6], [sx + 5, 7], [sx + 5, 8],
      [sx + 6, 7], [sx + 6, 8], [sx + 6, 9], [sx + 6, 10], [sx + 5, 10], [sx + 5, 11], [sx + 5, 12], [sx + 4, 12], [sx + 4, 13],
    ];
    flag.forEach(([x, y], i) => set(x, y, i < 4 ? 4 : 3));
  }
  for (let i = 0; i < w * h; i++) if (shape[i]) put(p, i % w, Math.floor(i / w), ramp[clamp(tone[i], 0, ramp.length - 1)]);
  outlineShape(p, shape, ramp[0]);
  return p;
}

/**
 * Brillo redondo del radio de la caja de daño (`radius` unidades): adentro en escalones de alfa tramados (más claro al
 * centro) y un aro claro justo en el borde que daña; por fuera, apenas un píxel tenue.
 */
export function paintGlow(radius: number, colors: readonly number[], alphas: readonly number[], rimAlpha: number): Pixels {
  const r = radius * D;
  const size = Math.ceil(r) * 2 + 3;
  const c = size / 2;
  const p = makePixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d > r + 1) continue;
      if (d > r) {
        // Por fuera del borde: un píxel suelto tramado, para que el aro no quede recortado.
        if (bayer(x, y) > 0.1) put(p, x, y, colors[0], Math.round(alphas[0] * 255));
        continue;
      }
      if (d > r - 1) {
        put(p, x, y, colors[1], Math.round(rimAlpha * 255));
        continue;
      }
      const t = 1 - d / r;
      const v = t + bayer(x, y) * 0.12;
      const level = v > 0.55 ? 2 : v > 0.25 ? 1 : 0;
      put(p, x, y, mix(colors[0], colors[1], clamp(t * 1.3, 0, 1)), Math.round(alphas[level] * 255));
    }
  }
  return p;
}

/** Estela de una nota: una lengua que se afina hacia atrás y se apaga en escalones tramados (la cabeza, a la derecha). */
export function paintTrail(length: number, ramp: readonly number[], alpha: number): Pixels {
  const w = Math.round(length * D);
  const h = 7;
  const p = makePixels(w, h);
  const mid = (h - 1) / 2;
  for (let x = 0; x < w; x++) {
    const t = (x + 0.5) / w; // 0 atrás, 1 en la cabeza
    const half = 0.4 + t * 2.6;
    for (let y = 0; y < h; y++) {
      const dy = Math.abs(y - mid);
      if (dy > half) continue;
      const a = alpha * Math.pow(t, 1.2) * (1 - (dy / (half + 0.5)) * 0.6);
      // Escalones de alfa con tramado (pixel art, no un degradado liso).
      const v = a + bayer(x, y) * 0.2;
      const level = v > 0.55 ? 0.7 : v > 0.3 ? 0.42 : v > 0.1 ? 0.2 : 0;
      if (level === 0) continue;
      const tone = dy < 0.6 ? 4 : dy < 1.6 ? 3 : 2;
      put(p, x, y, ramp[tone], Math.round(level * 255));
    }
  }
  return p;
}

/** Puntos de un segmento (Bresenham). */
function line(x0: number, y0: number, x1: number, y1: number, plot: (x: number, y: number) => void): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/**
 * Pinta un relámpago sobre `p`: el camino quebrado `path` con el núcleo claro, el cuerpo del color y el borde oscuro.
 * `fade(x, y)` (0..1) apaga la punta de atrás. `ramp`: de lo oscuro a lo caliente (al menos 6 tonos).
 */
function paintLightning(p: Pixels, path: readonly [number, number][], ramp: readonly number[], fade: (x: number, y: number) => number, thick = 2.5): void {
  const { width: w, height: h } = p;
  const dist = new Float32Array(w * h).fill(99);
  const mark = (x: number, y: number) => {
    for (let j = -3; j <= 3; j++) {
      for (let i = -3; i <= 3; i++) {
        const xx = x + i;
        const yy = y + j;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const d = Math.max(Math.abs(i), Math.abs(j)) + (Math.abs(i) + Math.abs(j)) * 0.01;
        if (d < dist[yy * w + xx]) dist[yy * w + xx] = d;
      }
    }
  };
  for (let k = 1; k < path.length; k++) line(path[k - 1][0], path[k - 1][1], path[k][0], path[k][1], mark);
  const n = ramp.length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = dist[y * w + x];
      if (d > thick) continue;
      const f = fade(x, y);
      if (f <= 0) continue;
      // Núcleo (d 0) casi blanco, cuerpo (1) claro y (2) el color; sin borde oscuro (se embarraba contra la noche).
      let tone: number;
      let a: number;
      if (d < 0.5) [tone, a] = [n - 2, 1];
      else if (d < 1.5) [tone, a] = [n - 3, 1];
      else if (d < 2.5) [tone, a] = [n - 4, 0.8];
      else continue;
      a *= f;
      if (a < 0.08) continue;
      const v = a + bayer(x + 1, y) * 0.15;
      const step = v > 0.7 ? 1 : v > 0.4 ? 0.6 : 0.3;
      put(p, x, y, ramp[clamp(tone, 0, n - 1)], Math.round(step * 255));
    }
  }
}

/** Camino quebrado de (x0, y0) a (x1, y1) en `segs` tramos, con desvíos de hasta `amp` píxeles (semilla fija). */
function zigzag(x0: number, y0: number, x1: number, y1: number, segs: number, amp: number, seed: number): [number, number][] {
  const out: [number, number][] = [[x0, y0]];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  let side = hash(seed, 1) > 0.5 ? 1 : -1;
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const off = side * amp * (0.45 + 0.55 * hash(seed + i, 3));
    side = -side;
    out.push([x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off]);
  }
  out.push([x1, y1]);
  return out;
}

/** Alto del cuadro del rayo (píxeles): la cabeza y lugar para que el relámpago se quiebre arriba y abajo. */
const boltHeight = (): number => CFG.noteRadius * D * 2 + 11;

/**
 * Rayo rojo: relámpago quebrado de `length` unidades que apunta a la derecha (tres quiebres bien marcados, como un ⚡),
 * con la cabeza caliente adelante: una bola del radio de la caja de daño (`noteRadius`), blanca al centro y roja en el
 * borde que daña. Lo de atrás se apaga. El centro de la cabeza, en `boltHead()`.
 */
export function paintBolt(variant: number, ramp: readonly number[] = FX.bolt.ramp): Pixels {
  const r = CFG.noteRadius * D;
  const w = Math.round(FX.bolt.length * D);
  const h = boltHeight();
  const p = makePixels(w, h);
  const cx = w - r - 1;
  const cy = (h - 1) / 2;
  const seed = 17 + variant * 31;
  const s = variant % 2 === 0 ? 1 : -1;
  const amp = (h - 1) / 2 - 2;
  const j = (i: number) => (hash(seed, i) - 0.5) * 2;
  const path: [number, number][] = [
    [1, cy + s * amp * 0.3],
    [w * 0.2 + j(1), cy - s * amp * 0.9],
    [w * 0.4 + j(2), cy + s * amp * 0.8],
    [w * 0.58 + j(3), cy - s * amp * 0.65],
    [w * 0.72 + j(4), cy + s * amp * 0.35],
    [cx - r + 1, cy],
  ];
  paintLightning(p, path, ramp, (x) => clamp((x / w) * 2.4 - 0.1, 0, 1));
  // Una rama corta que sale de un quiebre.
  const [bx, by] = path[2];
  paintLightning(p, [[bx, by], [bx - 3, by + s * 1.5], [bx - 7, by + s * 1]], ramp, (x) => clamp((x / w) * 2, 0, 1), 1.5);
  // La cabeza: bola caliente; el aro de afuera, en el borde de la caja de daño.
  const n = ramp.length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5));
      if (d > r) continue;
      const tone = d < r * 0.35 ? n - 1 : d < r * 0.6 ? n - 2 : d < r * 0.82 ? n - 3 : d < r - 0.9 ? n - 4 : n - 5;
      put(p, x, y, ramp[tone]);
    }
  }
  return p;
}

/** Píxel de la cabeza del rayo en su cuadro (para el origen) y el tamaño del cuadro. */
export const boltHead = (): { x: number; y: number; width: number; height: number } => {
  const r = CFG.noteRadius * D;
  const w = Math.round(FX.bolt.length * D);
  const h = boltHeight();
  return { x: w - r - 1 + 0.5, y: h / 2, width: w, height: h };
};

/**
 * Rayo de la estrella encendida: relámpago vertical quebrado de arriba (y 0) abajo (la estrella), del oro de la
 * estrella al blanco, con ramas cortas y un fogonazo donde llega. Se recorta desde arriba según la estrella.
 */
export function paintBeam(variant: number): Pixels {
  const B = FX.beam;
  const w = Math.round(B.width * D);
  const h = Math.round(B.height * D);
  const p = makePixels(w, h);
  const cx = (w - 1) / 2;
  const seed = 101 + variant * 57;
  const segs = Math.round(h / 22);
  const path = zigzag(cx, 0, cx, h - 2, segs, 4.2, seed);
  paintLightning(p, path, B.ramp, () => 1);
  for (let k = 2; k < path.length - 1; k += 3) {
    const [x0, y0] = path[k];
    const s = hash(seed + k, 5) > 0.5 ? 1 : -1;
    paintLightning(p, [[x0, y0], [x0 + s * 3, y0 + 5], [x0 + s * 6, y0 + 12]], B.ramp, () => 1, 1.5);
  }
  // El fogonazo donde llega (abajo): un óvalo claro.
  const n = B.ramp.length;
  for (let y = h - 9; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot((x + 0.5 - (cx + 0.5)) / 1.6, y + 0.5 - (h - 1));
      if (d > 5.5) continue;
      const tone = d < 2 ? n - 1 : d < 3.5 ? n - 2 : n - 3;
      const a = d < 4.5 ? 1 : bayer(x, y) > 0 ? 0.6 : 0;
      if (a > 0) put(p, x, y, B.ramp[tone], Math.round(a * 255));
    }
  }
  return p;
}

/** Chispa de pixel art: 0 una cruz de 3 × 3 con el centro blanco, 1 un punto de 2 × 2, 2 un píxel. */
export function paintSpark(kind: number, ramp: readonly number[]): Pixels {
  const n = ramp.length;
  if (kind === 0) {
    const p = makePixels(3, 3);
    put(p, 1, 1, ramp[n - 1]);
    for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) put(p, x, y, ramp[n - 3]);
    return p;
  }
  if (kind === 1) {
    const p = makePixels(2, 2);
    put(p, 0, 0, ramp[n - 2]);
    put(p, 1, 0, ramp[n - 3]);
    put(p, 0, 1, ramp[n - 3]);
    put(p, 1, 1, ramp[n - 4]);
    return p;
  }
  const p = makePixels(1, 1);
  put(p, 0, 0, ramp[n - 2]);
  return p;
}

/**
 * Trazo del aro de la hipnosis (horizontal: se gira tangente al aro), de 8 × 3 unidades: dos filas claras al centro,
 * el color a los lados y las puntas afinadas y tramadas. 0 lila claro (el aro que hipnotiza), 1 rosa (las ondas).
 */
export function paintDash(variant: number, ramp: readonly number[] = FX.ring.ramp): Pixels {
  const w = 16;
  const h = 6;
  const p = makePixels(w, h);
  const core = variant === 0 ? ramp[5] : ramp[4];
  const body = variant === 0 ? ramp[4] : ramp[3];
  const edge = variant === 0 ? ramp[2] : ramp[1];
  for (let x = 0; x < w; x++) {
    const t = Math.abs(x + 0.5 - w / 2) / (w / 2); // 0 al centro, 1 en las puntas
    if (t > 0.8 && bayer(x, 2) + 0.5 < (t - 0.8) * 5) continue;
    put(p, x, 2, core);
    put(p, x, 3, core);
    if (t < 0.85) {
      put(p, x, 1, body);
      put(p, x, 4, body);
    }
    if (t < 0.6) {
      put(p, x, 0, edge, 170);
      put(p, x, 5, edge, 170);
    }
  }
  return p;
}

/** Densidad (0..1) de una bocanada grumosa de radio `r` píxeles (forma `seed`): siete lóbulos de tamaños distintos. */
function puffDensity(r: number, seed: number): (x: number, y: number) => number {
  const lobes = [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i / 7) * Math.PI * 2 + hash(seed, i) * 0.9;
    const far = i === 0 ? 0 : 0.42 + hash(i, seed + 3) * 0.2;
    return { x: Math.cos(a) * r * far, y: Math.sin(a) * r * far * 0.85, r: r * (i === 0 ? 0.62 : 0.3 + hash(i, seed) * 0.18) };
  });
  return (x, y) => {
    let d = 0;
    for (const b of lobes) {
      const q = 1 - ((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r);
      if (q > 0) d = Math.max(d, q);
    }
    return d;
  };
}

/**
 * Bocanada de humo de Tau: grumos en tres escalones de alfa con el borde tramado (Bayer, como la bruma de S103); cada
 * grumo con su luz arriba a la izquierda (no una sola pelota con un brillo).
 */
export function paintPuff(sizeUnits: number, seed: number, ramp: readonly number[] = FX.puff.ramp): Pixels {
  const r = (sizeUnits * D) / 2;
  const size = Math.ceil(r * 2) + 2;
  const c = size / 2;
  const p = makePixels(size, size);
  const dens = puffDensity(r * 0.95, seed);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const d0 = dens(dx, dy);
      if (d0 <= 0) continue;
      const v = d0 + bayer(x, y) * 0.3;
      if (v < 0.1) continue;
      const a = v > 0.6 ? 0.8 : v > 0.32 ? 0.5 : 0.24;
      // La luz de cada grumo: lo que está arriba a la izquierda del grumo (la densidad sube hacia abajo a la derecha).
      const up = dens(dx - 1.2, dy - 1.2);
      const tone = v > 0.6 && up < v - 0.06 ? 3 : v > 0.32 ? 2 : 1;
      put(p, x, y, ramp[clamp(tone + (dy < -r * 0.3 ? 1 : 0), 0, ramp.length - 1)], Math.round(a * 255));
    }
  }
  return p;
}

/** Jirón que sube: grumos chicos en una hebra que se tuerce, más finos y tenues hacia arriba, con huecos tramados. */
export function paintWisp(seed: number, ramp: readonly number[] = FX.puff.ramp): Pixels {
  const w = 12;
  const h = 22;
  const p = makePixels(w, h);
  const bend = (hash(seed, 2) - 0.5) * 6;
  const blobs = [0, 1, 2, 3, 4].map((i) => {
    const t = i / 4; // 0 abajo, 1 arriba
    return { x: w / 2 + Math.sin(t * 3.4 + seed) * 2 + bend * t, y: h - 3.5 - t * (h - 6), r: 3.4 - t * 2.1, a: 0.85 - t * 0.55 };
  });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = 0;
      let alpha = 0;
      for (const b of blobs) {
        const q = 1 - Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) / b.r;
        if (q > best) {
          best = q;
          alpha = b.a;
        }
      }
      if (best <= 0) continue;
      const v = best + bayer(x, y) * 0.35;
      if (v < 0.15) continue;
      const level = v > 0.55 ? 1 : 0.55;
      put(p, x, y, ramp[v > 0.55 ? 3 : 2], Math.round(alpha * level * 255));
    }
  }
  return p;
}

/** Ruido periódico (0..1) a lo ancho de una tira de `w` píxeles: suma de senos de frecuencias enteras. */
function periodic(x: number, w: number, seed: number): number {
  let v = 0;
  let norm = 0;
  const freqs = [1, 2, 3, 5, 8];
  freqs.forEach((f, i) => {
    const amp = 1 / (1 + i * 0.6);
    v += Math.sin((x / w) * Math.PI * 2 * f + hash(seed, i) * 6.283) * amp;
    norm += amp;
  });
  return 0.5 + (v / norm) * 0.5;
}

/** Alto pintado de una tira de humo (píxeles): el cuerpo que daña más lo deshilachado de arriba. */
export const smokeStripHeight = (fringe: number): number => Math.round((CFG.smokeTiles * 16 + fringe) * D);

/** Lomos del borde de arriba: círculos con el centro en la cresta, repartidos a lo ancho (se repiten con la tira). */
function billows(w: number, fringePx: number, seed: number): { x: number; r: number }[] {
  const out: { x: number; r: number }[] = [];
  let x = 0;
  let i = 0;
  while (x < w - fringePx * 0.8) {
    const r = fringePx * (0.55 + hash(seed, i) * 0.45);
    out.push({ x: x + r, r });
    x += r * (1.3 + hash(i, seed) * 0.5);
    i++;
  }
  return out;
}

/**
 * Tira de humo que se repite a lo ancho (`tileWidth` unidades). De abajo a la fila de la cresta (justo el alto que
 * daña) es el cuerpo espeso, con remolinos; la cresta, en el frente, una línea clara; arriba, lo deshilachado: lomos
 * redondos con su luz arriba y hebras sueltas, en tres escalones de alfa tramados (no daña). `front`: la tira de
 * adelante (cresta clara); la de atrás, con lomos más altos y más oscura.
 */
export function paintSmokeStrip(front: boolean): Pixels {
  const S = FX.smoke;
  const fringe = front ? S.fringeFront : S.fringeBack;
  const w = Math.round(S.tileWidth * D);
  const h = smokeStripHeight(fringe);
  const line = Math.round(fringe * D); // fila de la cresta: el borde que daña
  const p = makePixels(w, h);
  const R = S.ramp;
  const seed = front ? 7 : 23;
  const bodyA = front ? S.bodyAlpha[1] : S.bodyAlpha[0];
  const fa = S.fringeAlphas;
  const lumps = billows(w, line, seed);
  for (let x = 0; x < w; x++) {
    // Hebras sueltas que suben más que los lomos.
    const strand = hash(x * 0.37 + seed, 4) < 0.08 ? line * (0.5 + hash(x, seed) * 0.5) : 0;
    for (let y = 0; y < h; y++) {
      if (y < line) {
        let v = 0;
        let lit = 0;
        for (const b of lumps) {
          for (const dx of [x - b.x, x - b.x - w, x - b.x + w]) {
            const q = 1 - Math.hypot(dx, (y - line) * 1.15) / b.r;
            if (q > v) {
              v = q;
              // La luz del lomo: arriba a la izquierda.
              lit = (-dx * 0.5 - (y - line)) / b.r;
            }
          }
        }
        const u = line - y;
        if (strand > 0 && u < strand) v = Math.max(v, 0.3 * (1 - u / strand));
        if (v <= 0) continue;
        v += bayer(x, y) * 0.3;
        if (v <= 0.06) continue;
        const level = v > 0.5 ? 2 : v > 0.25 ? 1 : 0;
        const tone = (front ? 4 : 3) + (level === 2 && lit > 0.5 ? 1 : 0) - (level === 0 ? 1 : 0);
        put(p, x, y, R[tone], Math.round(fa[level] * (front ? 1 : 0.8) * 255));
        continue;
      }
      if (front && y < line + 2) {
        // La cresta: la línea clara justo en el alto que daña, más clara donde la toca la luz de un lomo.
        const glint = y === line && periodic(x * 2, w, seed + 9) > 0.62;
        put(p, x, y, R[glint ? 5 : 4], Math.round(Math.min(1, bodyA + (y === line ? 0.2 : 0.1)) * 255));
        continue;
      }
      // El cuerpo: más claro arriba y más hondo abajo, con remolinos que lo cruzan.
      const depth = (y - line) / (h - line);
      const swirl = periodic(x + Math.sin(y * 0.35 + seed) * 10, w, seed + Math.floor(y / 6)) - 0.5;
      const t = 3.6 - depth * 3.1 + swirl * 1.6 + bayer(x, y) * 0.5;
      put(p, x, y, R[clamp(Math.round(t), 0, front ? 4 : 3)], Math.round(bodyA * 255));
    }
  }
  return p;
}

/**
 * La tira de humo repetida `periods` veces a lo ancho, para dibujarla como imagen recortada (no TileSprite: va en el
 * mismo lote que el resto). `rows`: cuántas filas de arriba quedan (la de atrás es solo su borde y un poco de cuerpo,
 * que la de adelante tapa; así se rellena menos pantalla).
 */
export function repeatStrip(strip: Pixels, periods: number, rows = strip.height): Pixels {
  const h = Math.min(rows, strip.height);
  const out = makePixels(strip.width * periods, h);
  const rowBytes = strip.width * 4;
  for (let y = 0; y < h; y++) {
    const row = strip.data.subarray(y * rowBytes, (y + 1) * rowBytes);
    for (let k = 0; k < periods; k++) out.data.set(row, (y * out.width + k * strip.width) * 4);
  }
  return out;
}

/** Halo redondo de luz fría (radio en unidades), en escalones de alfa con el tramado solo entre escalones. */
export function paintSoftHalo(radius: number, colors: readonly number[], alphas: readonly number[]): Pixels {
  const r = Math.round(radius * D);
  const size = r * 2 + 1;
  const p = makePixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = 1 - Math.hypot(x - r, y - r) / r;
      if (d <= 0) continue;
      const v = d + bayer(x, y) * 0.07;
      const level = v > 0.55 ? 2 : v > 0.25 ? 1 : v > 0.04 ? 0 : -1;
      if (level < 0) continue;
      put(p, x, y, mix(colors[0], colors[1], clamp(d * 1.5, 0, 1)), Math.round(alphas[level] * 255));
    }
  }
  return p;
}

export interface SilhouetteRing {
  color: number;
  alpha: number;
}

/**
 * Sombra de una hoja de sprites (`src`, cuadros de `fw` × `fh`): cada píxel del dibujo pasa a la rampa `fill` según su
 * luz (si `fill` está vacía, el dibujo queda transparente) y por fuera, anillos de 1 píxel (`rings`, del más cercano al
 * más lejano: distancia en 4 vecinos). No cruza de un cuadro a otro. Sirve para los ecos (sombra con borde de color) y
 * para el borde de luz de `tau_true` (solo los anillos).
 */
export function paintSilhouette(src: Pixels, fw: number, fh: number, fill: readonly number[], rings: readonly SilhouetteRing[]): Pixels {
  const { width: w, height: h, data } = src;
  const out = makePixels(w, h);
  const n = w * h;
  // Distancia (en 4 vecinos) al dibujo, hasta la cantidad de anillos; 0 = dibujo.
  let mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = data[i * 4 + 3] > 127 ? 1 : 0;
  const dist = new Uint8Array(n).fill(255);
  for (let i = 0; i < n; i++) if (mask[i]) dist[i] = 0;
  for (let k = 1; k <= rings.length; k++) {
    const next = new Uint8Array(mask);
    for (let i = 0; i < n; i++) {
      if (mask[i]) continue;
      const x = i % w;
      const y = (i - x) / w;
      const lx = x % fw;
      const ly = y % fh;
      if ((lx > 0 && mask[i - 1]) || (lx < fw - 1 && mask[i + 1]) || (ly > 0 && mask[i - w]) || (ly < fh - 1 && mask[i + w])) {
        next[i] = 1;
        dist[i] = k;
      }
    }
    mask = next;
  }
  for (let i = 0; i < n; i++) {
    const d = dist[i];
    if (d === 255) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (d === 0) {
      if (fill.length === 0) continue;
      const lum = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.55 + data[i * 4 + 2] * 0.15) / 255;
      // La luz del original, en pocos tonos (el tramado mezcla los bordes entre tono y tono).
      const t = clamp(Math.floor(Math.pow(lum, 0.8) * fill.length * 1.1 + bayer(x, y) * 0.6), 0, fill.length - 1);
      put(out, x, y, fill[t]);
      continue;
    }
    const ring = rings[d - 1];
    if (ring.alpha < 1 && ring.alpha < 0.5 && bayer(x, y) < -0.25) continue;
    put(out, x, y, ring.color, Math.round(ring.alpha * 255));
  }
  return out;
}

/** Fila más baja con dibujo en alguno de los cuadros de alto `fh` (para apoyar los pies del eco en su lugar). */
export function lowestOpaqueRow(src: Pixels, fh: number): number {
  let low = 0;
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (src.data[(y * src.width + x) * 4 + 3] > 127) low = Math.max(low, y % fh);
    }
  }
  return Math.min(low, fh - 1);
}

/** Todos los cuadros chicos del atlas de los ataques (las tiras de humo y los ecos van en texturas propias). */
export function fxAtlasFrames(): AtlasFrame[] {
  const N = FX.note;
  const B = FX.bolt;
  const frames: AtlasFrame[] = [
    { name: FX_FRAMES.quarter, px: paintNote('quarter') },
    { name: FX_FRAMES.eighth, px: paintNote('eighth') },
    { name: FX_FRAMES.noteGlow, px: paintGlow(CFG.noteRadius, N.glow.colors, N.glow.alphas, N.glow.rim) },
    { name: FX_FRAMES.noteTrail, px: paintTrail(N.trail.length, N.ramp, N.trail.alpha) },
    { name: FX_FRAMES.boltGlow, px: paintGlow(CFG.noteRadius + 1, B.glow.colors, B.glow.alphas, B.glow.rim) },
    { name: FX_FRAMES.dash(0), px: paintDash(0) },
    { name: FX_FRAMES.dash(1), px: paintDash(1) },
    { name: FX_FRAMES.trueHalo, px: paintSoftHalo(FX.trueGlow.radius, FX.trueGlow.colors, FX.trueGlow.alphas) },
  ];
  for (let i = 0; i < B.variants; i++) frames.push({ name: FX_FRAMES.bolt(i), px: paintBolt(i) });
  const families: [SparkFamily, readonly number[]][] = [
    ['note', N.ramp],
    ['bolt', B.ramp],
    ['beam', FX.beam.ramp],
  ];
  for (const [fam, ramp] of families) for (let i = 0; i < SPARK_KINDS; i++) frames.push({ name: FX_FRAMES.spark(fam, i), px: paintSpark(i, ramp) });
  FX.puff.sizes.forEach((s, i) => frames.push({ name: FX_FRAMES.puff(i), px: paintPuff(s, 11 + i * 7) }));
  for (let i = 0; i < WISP_KINDS; i++) frames.push({ name: FX_FRAMES.wisp(i), px: paintWisp(3 + i * 5) });
  for (let i = 0; i < FX.beam.variants; i++) frames.push({ name: FX_FRAMES.beam(i), px: paintBeam(i) });
  return frames;
}

/**
 * Banda de humo que arrastra la barrida del eco de Mbói Tu'i: exactamente la caja que daña (`width` × `height`
 * unidades), espesa, con la cresta del color del hijo en la fila de arriba y las puntas redondeadas y tramadas.
 */
export function paintSweepBand(width: number, height: number, crest: number, ramp: readonly number[] = FX.echo.shadow): Pixels {
  const w = Math.round(width * D);
  const h = Math.round(height * D);
  const p = makePixels(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Las puntas: medio círculo tramado.
      const end = Math.min(x + 0.5, w - x - 0.5);
      const round = end < h / 2 ? Math.hypot(h / 2 - end, Math.max(0, h / 2 - (y + 0.5))) / (h / 2) : 0;
      if (round > 1 || (round > 0.8 && bayer(x, y) > 0)) continue;
      if (y < 3) {
        // La cresta del color del hijo: el borde de arriba de la caja que daña.
        put(p, x, y, y === 0 ? mix(crest, 0xffffff, 0.25) : y === 1 ? crest : mix(crest, ramp[2], 0.55), 245);
        continue;
      }
      const swirl = periodic(x + Math.sin(y * 0.5) * 6, w, 41 + Math.floor(y / 5)) - 0.5;
      const t = 3.2 - (y / h) * 2.6 + swirl * 1.4 + bayer(x, y) * 0.5;
      put(p, x, y, ramp[clamp(Math.round(t), 0, ramp.length - 1)], bayer(x, y) > 0.3 ? 150 : 205);
    }
  }
  return p;
}
