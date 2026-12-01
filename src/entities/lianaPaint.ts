import { alphaAt, colorAt, hash, makePixels, put, type Pixels } from '../systems/pixelArt';

// La liana que se corta de l1 (S129), en pixel art por código. Lógica pura, sin Phaser: la sube `BreakableLook`.
// Con la paleta del cerro de la cueva (S109; las lianas de las bocas de cueva de S122, `GAMEPLAY.caveMouth.palette`):
// dos tallos leñosos trenzados, nudos de donde salen las hojas, raíces que se agarran al techo (arriba del cuerpo de la
// liana: suben `rootRows` dentro de la roca) y puntas deshilachadas abajo. Al cortarla queda el muñón colgando del techo
// y el resto cae.

/** Musgo y hojas (oscuro a claro): `caveMouth.palette.moss`. */
export const LIANA_LEAF = [0x1b2b26, 0x2a4130, 0x3d5b37, 0x55753f, 0x738f48, 0x98ab58];
/** Tallo leñoso y raíces (oscuro a claro): `caveMouth.palette.soil`, con un tono verdoso de corteza. */
export const LIANA_BARK = [0x22191b, 0x3a2a27, 0x574034, 0x75573f, 0x94744f];
/** La corteza del tallo de adelante, verdosa (la liana está viva). */
export const LIANA_STEM = [0x2c3326, 0x4f5435, 0x7d7a4c];
/** Madera clara del corte. */
export const LIANA_CUT = [0xa88a5c, 0xd2b483];

/** Medidas del dibujo: ancho (el de la zona), alto del cuerpo, raíces arriba y fila del corte (desde el tope del cuerpo). */
export interface LianaSize {
  width: number;
  height: number;
  rootRows: number;
  cutAt: number;
}

/** Columna (relativa al centro) de cada tallo en la fila y del cuerpo: dos tallos que se enroscan uno en el otro. */
export function strandX(y: number, strand: 0 | 1): number {
  return Math.round(2.2 * Math.sin(y / 5 + (strand ? Math.PI : 0)));
}

/** ¿Qué tallo va adelante en la fila y? (el que está pasando hacia la derecha). */
const front = (y: number): 0 | 1 => (Math.cos(y / 5) > 0 ? 0 : 1);

/** Pinta la liana entera: raíces, tallos, nudos y hojas. El cuerpo empieza en la fila `rootRows`. */
export function paintLiana(s: LianaSize): Pixels {
  const p = makePixels(s.width, s.rootRows + s.height);
  const cx = Math.floor(s.width / 2) - 1;
  const top = s.rootRows;
  const bottom = top + s.height;
  paintRoots(p, cx, top);
  // Los dos tallos: 2 px cada uno (luz a la izquierda), el de atrás más oscuro; se afinan en la punta.
  for (let y = top - 1; y < bottom; y++) {
    const yy = y - top;
    const thin = yy > s.height - 7;
    const order: (0 | 1)[] = front(yy) === 0 ? [1, 0] : [0, 1];
    for (const k of order) {
      const back = k !== front(yy);
      const x = cx + strandX(yy, k);
      // El tallo de atrás se corta antes: la punta es una sola hebra.
      if (thin && k === 1 && yy > s.height - 4) continue;
      put(p, x, y, back ? LIANA_BARK[2] : LIANA_STEM[2]);
      if (!thin) put(p, x + 1, y, back ? LIANA_BARK[1] : LIANA_STEM[1]);
      // Musgo sobre el tallo, a manchas.
      if (!back && hash(yy * 0.9, k) < 0.18) put(p, x + 1, y, LIANA_LEAF[2]);
    }
  }
  // Nudos cada tantas filas: un engrosamiento con luz arriba, de donde salen las hojas.
  let side = 1;
  for (let yy = 4; yy < s.height - 5; yy += 5) {
    const y = top + yy;
    const x = cx + strandX(yy, front(yy));
    put(p, x - 1, y, LIANA_BARK[2]);
    put(p, x, y, LIANA_BARK[4]);
    put(p, x + 1, y, LIANA_BARK[3]);
    put(p, x + 2, y, LIANA_BARK[1]);
    put(p, x, y + 1, LIANA_BARK[3]);
    put(p, x + 1, y + 1, LIANA_BARK[1]);
    paintLeaf(p, side > 0 ? x + 3 : x - 2, y, side, yy % 10 === 4 ? 'big' : 'small');
    if (yy % 15 === 9) paintLeaf(p, side > 0 ? x - 2 : x + 3, y + 2, -side, 'small');
    side = -side;
  }
  // Abajo, raicillas aéreas que cuelgan deshilachadas.
  for (const [dx, len] of [[-2, 3], [3, 2], [0, 4]] as const) {
    for (let k = 0; k < len; k++) put(p, cx + dx + (k > 1 ? Math.sign(dx) : 0), bottom - len + k, LIANA_BARK[k === len - 1 ? 1 : 2]);
  }
  return p;
}

/** Hoja de corazón que sale del nudo hacia `side` y cae un poco: borde oscuro, cara clara, la nervadura. */
function paintLeaf(p: Pixels, x: number, y: number, side: number, size: 'big' | 'small'): void {
  const shape: readonly [number, number, number][] =
    size === 'big'
      ? [[0, 0, 3], [1, 0, 4], [0, 1, 3], [1, 1, 5], [2, 1, 4], [0, 2, 2], [1, 2, 4], [2, 2, 3], [3, 2, 2], [1, 3, 3], [2, 3, 2], [2, 4, 1]]
      : [[0, 0, 3], [1, 0, 4], [0, 1, 2], [1, 1, 4], [2, 1, 3], [1, 2, 2], [2, 2, 1]];
  for (const [dx, dy, t] of shape) put(p, x + side * dx, y + dy, LIANA_LEAF[t]);
  // La nervadura: una línea oscura en diagonal.
  put(p, x + side, y + 1, LIANA_LEAF[size === 'big' ? 2 : 1]);
}

/** Raíces que se agarran al techo: se abren en abanico hacia arriba desde un bulbo oscuro. */
function paintRoots(p: Pixels, cx: number, top: number): void {
  const roots: readonly [number, number][] = [[-5, 3], [-3, 4], [-1, 5], [1, 5], [3, 4], [5, 2], [6, 3]];
  roots.forEach(([dx, len], i) => {
    for (let k = 0; k <= len; k++) {
      const t = k / len;
      const x = cx + Math.round(dx * t) + (i % 2 && k > 2 ? 1 : 0);
      put(p, x, top - k, LIANA_BARK[k < 2 ? 3 : k === len ? 1 : 2]);
    }
  });
  // El bulbo donde se juntan, apenas bajo el techo.
  for (let dx = -2; dx <= 3; dx++) put(p, cx + dx, top, LIANA_BARK[Math.abs(dx - 0.5) > 2 ? 1 : dx < 1 ? 3 : 2]);
  for (let dx = -1; dx <= 2; dx++) put(p, cx + dx, top + 1, LIANA_BARK[dx < 1 ? 2 : 1]);
  // Musgo que cuelga del bulbo.
  put(p, cx - 2, top + 1, LIANA_LEAF[2]);
  put(p, cx + 3, top + 1, LIANA_LEAF[3]);
  put(p, cx + 3, top + 2, LIANA_LEAF[1]);
}

export interface LianaCut {
  /** Lo que queda colgando del techo: las raíces y el muñón (desde la fila 0 del dibujo). */
  stub: Pixels;
  /** Lo que cae (empieza en la fila `pieceY` del dibujo). */
  piece: Pixels;
  pieceY: number;
}

/** Corta la liana en la fila `cutAt` del cuerpo: el muñón con el corte claro arriba y el pedazo que cae. */
export function cutLiana(s: LianaSize): LianaCut {
  const whole = paintLiana(s);
  const cutY = s.rootRows + s.cutAt;
  const stub = makePixels(s.width, cutY + 1);
  const pieceY = cutY + 1;
  const piece = makePixels(s.width, whole.height - pieceY);
  for (let y = 0; y < whole.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const a = alphaAt(whole, x, y);
      if (!a) continue;
      const c = colorAt(whole, x, y);
      if (y <= cutY) put(stub, x, y, c, a);
      else put(piece, x, y - pieceY, c, a);
    }
  }
  // Los cortes: la madera clara en la punta de cada tallo (abajo del muñón, arriba del pedazo).
  for (const k of [0, 1] as const) {
    const x = Math.floor(s.width / 2) - 1 + strandX(s.cutAt, k);
    put(stub, x, cutY, LIANA_CUT[1]);
    put(stub, x + 1, cutY, LIANA_CUT[0]);
    put(piece, x, 0, LIANA_CUT[0]);
    put(piece, x + 1, 0, LIANA_CUT[1]);
  }
  return { stub, piece, pieceY };
}

/** Las hojas que se sueltan al cortarla (solo con «Destellos»): dos formas chicas. */
export function paintLeafChips(): Pixels[] {
  return [
    [[0, 0, 4], [1, 0, 3], [1, 1, 2]],
    [[0, 0, 5], [0, 1, 3], [1, 1, 4]],
  ].map((shape) => {
    const p = makePixels(2, 2);
    for (const [x, y, t] of shape) put(p, x, y, LIANA_LEAF[t]);
    return p;
  });
}
