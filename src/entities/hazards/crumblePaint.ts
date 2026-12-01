import { alphaAt, bayer, colorAt, hash, makePixels, put, type Pixels } from '../../systems/pixelArt';

// La rama que se quiebra de la selva, en pixel art por código (S128). Lógica pura, sin Phaser: la sube `Crumble`.
// Al lado del tablón con musgo de las plataformas seguras (S113, `tools/lib/selva-art.mjs`) tiene que leerse "esta se
// rompe": corteza seca, más clara y gris, sin musgo, con grietas que se abren a medida que cruje. Filas: 0 a 5 el cuerpo
// (el alto de la colisión), 6 el canto, 7 y 8 la sombra; lo que cuelga (una hoja seca, un muñón) llega hasta la 9.
// S129: el mismo dibujo con la paleta de cada bioma (`CrumbleLook`): la rama de la montaña (l6) y el tablón podrido de
// la ciudad (l7). La de la selva sale idéntica a la de S128.

/** Corteza seca, del canto oscuro a la cara con sol (más clara y gris que la corteza del tablón, sin verde). */
export const DRY_BARK = [0x2b2119, 0x45372b, 0x62503f, 0x806c56, 0x9d8970, 0xb8a58b, 0xd0c0a5];
/** Madera de adentro (los cortes y las astillas). */
export const DRY_WOOD = [0x8a6a45, 0xb48c5c, 0xd6b07a, 0xeccf9a];
/** Hoja seca (la hojarasca de la selva). */
export const DRY_LEAF = [0x462c16, 0x64401f, 0x83592a, 0xa37437, 0xc3934c];
/** Fondo de una grieta. */
export const CRACK_DEEP = 0x1a130e;
const SHADOW = 0x050705;

/** Cómo se ve la rama de cada bioma: la forma, las paletas y lo que cuelga. */
export interface CrumbleLook {
  /** `branch`: rama redonda con nudos (selva, montaña); `plank`: tablón chato con clavos (ciudad). */
  shape: 'branch' | 'plank';
  /** Corteza o tabla, 7 tonos del canto oscuro a la cara con luz. */
  bark: readonly number[];
  /** Madera de adentro (cortes y astillas), 4 tonos. */
  wood: readonly number[];
  /** Lo que va prendido o cuelga: hoja seca (selva), liquen (montaña) o la mancha de podrido (ciudad); 5 tonos. */
  leaf: readonly number[];
  /** Fondo de una grieta. */
  crackDeep: number;
  shadow: number;
}

/** La selva (S128). */
export const SELVA_LOOK: CrumbleLook = { shape: 'branch', bark: DRY_BARK, wood: DRY_WOOD, leaf: DRY_LEAF, crackDeep: CRACK_DEEP, shadow: SHADOW };
/**
 * La montaña (l6): una rama muerta de arbusto, lavada por la lluvia y el sol (gris plata con la tierra colorada metida
 * en la veta, como la madera de `tools/lib/montana-art.mjs`), con liquen del cerro en vez de hojas.
 */
export const MONTANA_LOOK: CrumbleLook = {
  shape: 'branch',
  bark: [0x2a1912, 0x432c25, 0x5e463b, 0x7a6152, 0x957d6c, 0xad9883, 0xc4b39d],
  wood: [0x8e5432, 0xb4744a, 0xd29a69, 0xe9c08e],
  leaf: [0x4a4c36, 0x666c50, 0x838a6a, 0x9ea584, 0xc8952f],
  crackDeep: 0x1d0d08,
  shadow: 0x0a0505,
};
/**
 * La ciudad (l7): un tablón viejo, pardo gris de intemperie, con manchas de podrido, clavos oxidados y astillas. Más
 * claro que el adoquín de alrededor: l7 es de noche (`Darkness`) y la luz de la escena lo apaga como al resto.
 */
export const CIUDAD_LOOK: CrumbleLook = {
  shape: 'plank',
  bark: [0x2a201a, 0x45362b, 0x63503f, 0x806a54, 0x9c846a, 0xb59d80, 0xcdb698],
  wood: [0x8a6440, 0xae8758, 0xcfa872, 0xe6c894],
  leaf: [0x1c1d14, 0x2b2c1d, 0x3d3c27, 0x4f5233, 0x67703f],
  crackDeep: 0x100d0c,
  shadow: 0x040404,
};
/** Clavo: cabeza (oscura, clara) y óxido. */
const NAIL = [0x4c4f55, 0x9aa0a8, 0xcfd4da];
const RUST = [0x5b2a17, 0x80401f];

/** El aspecto de cada bioma con ramas dibujadas. */
export const CRUMBLE_LOOKS: Readonly<Record<string, CrumbleLook>> = { selva: SELVA_LOOK, montana: MONTANA_LOOK, ciudad: CIUDAD_LOOK };

/** Filas del cuerpo (= `branchHeight`), el canto y la sombra. */
export const BODY_ROWS = 6;
const EDGE_ROW = BODY_ROWS;
const SHADOW_ROWS = [110, 45];
/** Tono de cada fila del cuerpo y el canto (redonda: luz arriba, sombra abajo). */
const ROW_TONE = [6, 5, 4, 4, 3, 2, 1];
/** Cuántas tandas de grietas hay (0 = la rama quieta, ya algo agrietada; 3 = a punto de partirse). */
export const CRACK_LEVELS = 4;

interface Crack {
  /** Columna, como fracción del ancho. */
  at: number;
  /** Desde dónde nace: el tope (la cara de arriba) o el canto (la de abajo, la que se estira al cargarla). */
  from: 'top' | 'bottom';
  /** Largo (filas) en cada tanda. */
  len: readonly number[];
}

/** Grietas de través. La del medio es la del quiebre: nace abajo y en la última tanda cruza la rama entera. */
const CRACKS: readonly Crack[] = [
  { at: 0.17, from: 'top', len: [2, 3, 4, 5] },
  { at: 0.64, from: 'top', len: [2, 3, 4, 6] },
  { at: 0.86, from: 'bottom', len: [0, 2, 3, 4] },
  { at: 0.33, from: 'bottom', len: [0, 2, 4, 5] },
  { at: 0.76, from: 'top', len: [0, 0, 3, 4] },
  { at: 0.07, from: 'bottom', len: [0, 0, 2, 3] },
];
/** Rajaduras a lo largo de la veta que se alargan al crujir: [fila, desde (fracción), largo en cada tanda (px)]. */
const SPLITS: readonly [number, number, readonly number[]][] = [
  [2, 0.22, [3, 4, 6, 8]],
  [4, 0.55, [0, 3, 5, 7]],
  [3, 0.8, [2, 3, 4, 5]],
  [1, 0.4, [0, 0, 3, 5]],
];
/** Zigzag de una grieta (columna extra por fila). */
const JAG = [0, 1, 1, 0, -1, 0, 1, 0];

/** Columna del quiebre (el medio, corrido un píxel para que las mitades no sean iguales). */
export const breakColumn = (width: number): number => Math.round(width / 2) + 1;

/** ¿El color es de algo prendido (hoja, liquen, clavo)? Las grietas no lo cruzan. Siempre false en la selva (S128). */
const isHanger = (look: CrumbleLook, c: number): boolean => look !== SELVA_LOOK && (NAIL.includes(c) || RUST.includes(c));

/** Pinta una rama seca de `width` píxeles; `level`: tanda de grietas (0 a 3). `shadow`: la sombra de abajo. */
export function paintCrumbleBranch(width: number, rows: number, level: number, shadow = true, look: CrumbleLook = SELVA_LOOK): Pixels {
  if (look.shape === 'plank') return paintPlank(width, rows, level, shadow, look);
  const p = makePixels(width, rows);
  const last = width - 1;
  const DRY_BARK = look.bark;
  const DRY_WOOD = look.wood;
  const SHADOW = look.shadow;
  // El cuerpo, con alguna variación de tono tramada (la corteza no es lisa).
  for (let x = 0; x <= last; x++) {
    for (let y = 0; y <= EDGE_ROW; y++) {
      let tone = y === EDGE_ROW ? 0 : ROW_TONE[y];
      const n = hash(x * 0.71, y * 1.3) + bayer(x, y) * 0.4;
      if (y > 0 && y < EDGE_ROW - 1 && n > 0.9) tone -= 1;
      else if (y > 0 && y < 3 && n < 0.08) tone += 1;
      put(p, x, y, DRY_BARK[tone]);
    }
    if (shadow) SHADOW_ROWS.forEach((a, k) => put(p, x, EDGE_ROW + 1 + k, SHADOW, a));
  }
  // Veta: líneas finas a lo largo, con su labio claro arriba.
  for (let i = 0; i < 6; i++) {
    const y = 2 + (i % 3);
    const x0 = Math.floor(hash(i, width) * (width - 8)) + 3;
    const len = 3 + Math.floor(hash(i, 7) * 5);
    for (let x = x0; x < x0 + len && x < last - 1; x++) {
      put(p, x, y, DRY_BARK[Math.max(0, ROW_TONE[y] - 1)]);
      if ((x + i) % 3 !== 0) put(p, x, y - 1, DRY_BARK[Math.min(6, ROW_TONE[y - 1] + 1)]);
    }
  }
  // Corteza que se pela: manchas claras arriba.
  for (const [fx, y, w] of [[0.27, 1, 3], [0.52, 2, 2], [0.92, 1, 2]] as const) {
    const x0 = Math.round(fx * width);
    for (let k = 0; k < w; k++) put(p, x0 + k, y, DRY_BARK[6]);
    put(p, x0, y + 1, DRY_BARK[ROW_TONE[y + 1] - 1]);
  }
  // Dos nudos: el centro oscuro, la luz arriba y la sombra abajo.
  for (const fx of [0.24, 0.7]) {
    const x = Math.round(fx * width);
    put(p, x, 3, DRY_BARK[0]);
    put(p, x + 1, 3, DRY_BARK[1]);
    put(p, x - 1, 3, DRY_BARK[2]);
    put(p, x, 2, DRY_BARK[6]);
    put(p, x + 1, 2, DRY_BARK[5]);
    put(p, x + 1, 4, DRY_BARK[1]);
    put(p, x - 1, 4, DRY_BARK[2]);
  }
  paintCracks(p, level, look);
  // Los extremos: la rama quebrada de antes, redondeada, con la madera clara del corte.
  for (const [x, inner, dir] of [[0, 1, 1], [last, last - 1, -1]] as const) {
    p.data[(0 * width + x) * 4 + 3] = 0;
    p.data[(EDGE_ROW * width + x) * 4 + 3] = 0;
    for (let y = 1; y < EDGE_ROW; y++) put(p, x, y, DRY_WOOD[y === 1 ? 2 : y >= 4 ? 0 : 1]);
    for (let y = 1; y < EDGE_ROW; y++) put(p, inner, y, DRY_WOOD[y === 3 ? 1 : 3]);
    put(p, inner + dir, 3, DRY_WOOD[2]);
    put(p, inner, 0, DRY_BARK[5]);
    if (shadow) for (let k = 0; k < SHADOW_ROWS.length; k++) p.data[((EDGE_ROW + 1 + k) * width + x) * 4 + 3] = 0;
  }
  if (look === SELVA_LOOK) paintHangers(p);
  else paintLichen(p, look);
  return p;
}

function paintCracks(p: Pixels, level: number, look: CrumbleLook): void {
  const w = p.width;
  const DRY_BARK = look.bark;
  const DRY_WOOD = look.wood;
  const CRACK_DEEP = look.crackDeep;
  const inBody = (p: Pixels, x: number, y: number): boolean => y >= 0 && y <= EDGE_ROW && alphaAt(p, x, y) === 255 && !isHanger(look, colorAt(p, x, y));
  for (const [y, fx, lens] of SPLITS) {
    const x0 = Math.round(fx * w);
    for (let k = 0; k < lens[level]; k++) {
      put(p, x0 + k, y, DRY_BARK[0]);
      if (k % 2 === 0) put(p, x0 + k, y - 1, DRY_BARK[6]);
    }
  }
  const main: Crack = { at: breakColumn(w) / w, from: 'bottom', len: [1, 3, 5, BODY_ROWS + 1] };
  for (const c of [...CRACKS, main]) {
    const len = c.len[level];
    const x0 = Math.round(c.at * w);
    const wide = c === main && level >= 2;
    for (let k = 0; k < len; k++) {
      const y = c.from === 'top' ? k : EDGE_ROW - k;
      const x = x0 + JAG[(k + x0) % JAG.length];
      if (!inBody(p, x, y)) continue;
      put(p, x, y, k < len - 1 || wide ? CRACK_DEEP : DRY_BARK[0]);
      if (wide) put(p, x + 1, y, k === len - 1 && level < 3 ? DRY_BARK[0] : CRACK_DEEP);
      // Labio: claro del lado del sol (derecha), en sombra del otro.
      const lip = x + (wide ? 2 : 1);
      if (y < EDGE_ROW && colorAt(p, lip, y) !== CRACK_DEEP) put(p, lip, y, DRY_BARK[Math.min(6, ROW_TONE[y] + 2)]);
      if (y < EDGE_ROW && colorAt(p, x - 1, y) !== CRACK_DEEP) put(p, x - 1, y, DRY_BARK[Math.max(0, ROW_TONE[y] - 2)]);
    }
    // Abierta de lado a lado: la madera clara asoma en el fondo de la del quiebre.
    if (wide && level >= 3) put(p, x0 + JAG[(2 + x0) % JAG.length], EDGE_ROW - 2, DRY_WOOD[1]);
  }
}

/** Lo que cuelga: una hoja seca prendida de la corteza, otra que cuelga del canto y un muñón de ramita. */
function paintHangers(p: Pixels): void {
  const w = p.width;
  // Hoja prendida en la cara de la rama (cubre la corteza).
  const lx = Math.round(0.44 * w);
  for (const [dx, dy, t] of [[0, 1, 3], [1, 1, 4], [2, 1, 3], [1, 2, 2], [2, 2, 3], [3, 2, 1], [0, 2, 1]] as const) put(p, lx + dx, dy, DRY_LEAF[t]);
  // Hoja que cuelga del canto por su pecíolo.
  const hx = Math.round(0.12 * w) + 2;
  const hang: readonly [number, number, number][] = [[0, 7, 1], [0, 8, 3], [1, 8, 4], [-1, 8, 2], [0, 9, 2], [1, 9, 1]];
  for (const [dx, y, t] of hang) if (y < p.height) put(p, hx + dx, y, DRY_LEAF[t]);
  // Muñón de una ramita quebrada, abajo a la derecha.
  const sx = Math.round(0.81 * w);
  put(p, sx, 7, DRY_BARK[2]);
  put(p, sx + 1, 7, DRY_BARK[1]);
  if (p.height > 8) put(p, sx + 1, 8, DRY_WOOD[1]);
}

/**
 * S129, montaña: en vez de hojas, una costra de liquen del cerro prendida en la cara y una barba de liquen que cuelga
 * del canto; abajo, la tierra colorada que salpicó la lluvia; el mismo muñón de ramita.
 */
function paintLichen(p: Pixels, look: CrumbleLook): void {
  const w = p.width;
  const L = look.leaf;
  // Salpicado de barro colorado en las dos filas de abajo (el cuerpo, no las puntas).
  for (let x = 2; x < w - 2; x++) {
    if (hash(x * 0.53, 9) < 0.22) put(p, x, BODY_ROWS - 1, look.wood[0]);
    if (hash(x * 0.37, 4) < 0.12) put(p, x, BODY_ROWS - 2, look.wood[0]);
  }
  // Costra de liquen en la cara, del lado de la luz, con un punto anaranjado.
  const lx = Math.round(0.42 * w);
  const crust: readonly [number, number, number][] = [[0, 1, 2], [1, 1, 3], [2, 1, 3], [3, 1, 2], [-1, 2, 1], [1, 2, 1], [2, 2, 2], [4, 2, 1], [1, 0, 3]];
  for (const [dx, dy, t] of crust) put(p, lx + dx, dy, L[t]);
  put(p, lx + 2, 1, L[4]);
  const lx2 = Math.round(0.9 * w);
  for (const [dx, dy, t] of [[0, 1, 2], [-1, 1, 3], [0, 2, 1]] as const) put(p, lx2 + dx, dy, L[t]);
  // Barba de liquen que cuelga del canto: hebras finas de largos distintos.
  const hx = Math.round(0.14 * w) + 2;
  for (const [dx, len] of [[-1, 1], [0, 3], [1, 2], [2, 3]] as const) {
    for (let k = 0; k < len; k++) if (EDGE_ROW + 1 + k < p.height) put(p, hx + dx, EDGE_ROW + 1 + k, L[k === 0 ? 1 : k === len - 1 ? 3 : 2]);
  }
  // Muñón de una ramita quebrada, abajo a la derecha.
  const sx = Math.round(0.81 * w);
  put(p, sx, 7, look.bark[2]);
  put(p, sx + 1, 7, look.bark[1]);
  if (p.height > 8) put(p, sx + 1, 8, look.wood[1]);
}

/** Tono de cada fila del tablón: el filo de arriba gastado y con luz, la cara pareja, el canto en sombra. */
const PLANK_TONE = [6, 4, 4, 3, 3, 2, 1];
/** Cuántos píxeles le faltan a la punta astillada del tablón en cada fila (de la fila 0 al canto). */
const PLANK_END = [1, 0, 2, 1, 0, 3, 1];

/**
 * S129, ciudad: un tablón viejo y podrido. Chato (sin la luz redonda de la rama), con veta larga de madera aserrada, un
 * nudo, manchas de podrido verdinegras y un mordisco en el canto, dos clavos oxidados en cada punta (el óxido chorrea),
 * las puntas astilladas y, colgando, un clavo doblado y una astilla.
 */
function paintPlank(width: number, rows: number, level: number, shadow: boolean, look: CrumbleLook): Pixels {
  const p = makePixels(width, rows);
  const last = width - 1;
  const B = look.bark;
  const W = look.wood;
  const R = look.leaf;
  for (let x = 0; x <= last; x++) {
    for (let y = 0; y <= EDGE_ROW; y++) {
      let tone = PLANK_TONE[y];
      const n = hash(x * 0.61, y * 1.7) + bayer(x, y) * 0.4;
      if (y > 0 && y < EDGE_ROW && n > 0.88) tone -= 1;
      else if (y > 0 && y < EDGE_ROW - 1 && n < 0.07) tone += 1;
      put(p, x, y, B[tone]);
    }
    if (shadow) SHADOW_ROWS.forEach((a, k) => put(p, x, EDGE_ROW + 1 + k, look.shadow, a));
  }
  // Veta aserrada: hebras largas y finas, cortadas, en las filas de la cara.
  for (let i = 0; i < 9; i++) {
    const y = 1 + (i % 4);
    const x0 = Math.floor(hash(i, width + 3) * (width - 12)) + 2;
    const len = 6 + Math.floor(hash(i, 11) * 10);
    for (let x = x0; x < x0 + len && x < last - 1; x++) if ((x + i) % 7 !== 0) put(p, x, y, B[PLANK_TONE[y] - 1]);
  }
  // Un nudo, con la veta que lo rodea.
  const kx = Math.round(0.63 * width);
  for (const [dx, dy, t] of [[0, 2, 0], [1, 2, 1], [0, 3, 1], [1, 3, 0], [-1, 2, 2], [2, 3, 2], [-1, 1, 5], [2, 4, 2], [0, 1, 5], [1, 4, 2]] as const) {
    put(p, kx + dx, dy, B[t]);
  }
  // Podrido: manchas verdinegras que comen la cara y el canto cerca de la punta izquierda y al medio.
  for (const [fx, y0, w, h] of [[0.1, 3, 5, 3], [0.47, 4, 4, 2], [0.8, 4, 3, 2]] as const) {
    const x0 = Math.round(fx * width);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const y = y0 + dy;
        if (y > EDGE_ROW || hash(x0 + dx, y * 3.1) < 0.25) continue;
        const edge = dx === 0 || dx === w - 1 || dy === 0;
        put(p, x0 + dx, y, edge ? R[2] : R[(dx + dy) % 2]);
      }
    }
    put(p, x0 + 1, y0, R[4]);
  }
  // El mordisco del podrido: le falta un pedazo del canto.
  const bite = Math.round(0.28 * width);
  for (let dx = 0; dx < 4; dx++) p.data[(EDGE_ROW * width + bite + dx) * 4 + 3] = 0;
  for (let dx = 1; dx < 3; dx++) p.data[((EDGE_ROW - 1) * width + bite + dx) * 4 + 3] = 0;
  put(p, bite, EDGE_ROW - 1, R[1]);
  put(p, bite + 3, EDGE_ROW - 1, R[1]);
  for (let dx = 1; dx < 3; dx++) put(p, bite + dx, EDGE_ROW - 2, R[1]);
  if (shadow) for (let dx = 0; dx < 4; dx++) put(p, bite + dx, EDGE_ROW + 1, look.shadow, 70);
  paintCracks(p, level, look);
  // Dos clavos en cada punta: la cabeza con su brillo y el óxido que chorrea por la tabla.
  for (const x of [3, 5, last - 5, last - 3]) {
    const y = x === 3 || x === last - 5 ? 1 : 3;
    put(p, x, y, NAIL[1]);
    put(p, x, y - 1, NAIL[2]);
    put(p, x + 1, y, NAIL[0]);
    put(p, x, y + 1, RUST[1]);
    if (y + 2 < EDGE_ROW) put(p, x, y + 2, RUST[0]);
  }
  // Las puntas astilladas: dientes de largo distinto, con la madera clara del corte.
  for (const side of [0, 1]) {
    for (let y = 0; y <= EDGE_ROW; y++) {
      const miss = PLANK_END[side ? EDGE_ROW - y : y];
      for (let k = 0; k < miss; k++) p.data[(y * width + (side ? last - k : k)) * 4 + 3] = 0;
      const x = side ? last - miss : miss;
      if (y > 0 && y < EDGE_ROW) put(p, x, y, W[(y + side) % 2 === 0 ? 2 : 1]);
    }
    if (shadow) for (let k = 0; k < SHADOW_ROWS.length; k++) p.data[((EDGE_ROW + 1 + k) * width + (side ? last : 0)) * 4 + 3] = 0;
  }
  // Cuelga un clavo doblado (abajo a la izquierda) y una astilla a medio soltarse (a la derecha).
  const nx = Math.round(0.22 * width);
  put(p, nx, EDGE_ROW + 1, NAIL[0]);
  put(p, nx, EDGE_ROW + 2, NAIL[1]);
  put(p, nx + 1, EDGE_ROW + 2, NAIL[1]);
  if (rows > EDGE_ROW + 3) put(p, nx + 2, EDGE_ROW + 3, NAIL[0]);
  const sx = Math.round(0.74 * width);
  put(p, sx, EDGE_ROW + 1, W[1]);
  put(p, sx + 1, EDGE_ROW + 1, W[2]);
  put(p, sx + 1, EDGE_ROW + 2, W[1]);
  if (rows > EDGE_ROW + 3) put(p, sx + 2, EDGE_ROW + 3, W[0]);
  return p;
}

export interface BranchHalves {
  left: Pixels;
  right: Pixels;
  /** Columna de la rama donde empieza la mitad derecha. */
  rightX: number;
}

/**
 * Parte la rama (la última tanda, sin sombra: la sombra no cae) en la grieta del quiebre: dos mitades con el borde
 * astillado, la madera clara asomando.
 */
export function splitCrumbleBranch(width: number, rows: number, look: CrumbleLook = SELVA_LOOK): BranchHalves {
  const whole = paintCrumbleBranch(width, rows, CRACK_LEVELS - 1, false, look);
  const DRY_WOOD = look.wood;
  const CRACK_DEEP = look.crackDeep;
  const bx = breakColumn(width);
  const cut = (y: number): number => bx + JAG[(EDGE_ROW - y + bx) % JAG.length];
  const rightX = bx - 2;
  const left = makePixels(bx + 3, rows);
  const right = makePixels(width - rightX, rows);
  for (let y = 0; y < rows; y++) {
    const c = cut(Math.min(y, EDGE_ROW));
    for (let x = 0; x < width; x++) {
      if (alphaAt(whole, x, y) === 0) continue;
      let color = colorAt(whole, x, y);
      const a = alphaAt(whole, x, y);
      if (color === CRACK_DEEP && Math.abs(x - c) <= 1) color = DRY_WOOD[y % 2 === 0 ? 2 : 1];
      if (x < c) put(left, x, y, x === c - 1 && y <= EDGE_ROW ? DRY_WOOD[3 - (y % 2)] : color, a);
      else put(right, x - rightX, y, x === c && y <= EDGE_ROW ? DRY_WOOD[2 + (y % 2)] : color, a);
    }
    // Astillas que quedan colgando del borde.
    if (y === 2) put(left, c, y, DRY_WOOD[3]);
    if (y === 4) put(right, c - 1 - rightX, y, DRY_WOOD[2]);
  }
  return { left, right, rightX };
}

/** Las astillas que saltan al partirse (madera clara y corteza): 2 × 1, 1 × 2 y 3 × 1. */
export function paintChips(look: CrumbleLook = SELVA_LOOK): Pixels[] {
  const DRY_WOOD = look.wood;
  const DRY_BARK = look.bark;
  const shapes: readonly (readonly [number, number, number][])[] = [
    [[0, 0, DRY_WOOD[3]], [1, 0, DRY_WOOD[1]]],
    [[0, 0, DRY_BARK[5]], [0, 1, DRY_WOOD[2]]],
    [[0, 0, DRY_WOOD[2]], [1, 0, DRY_WOOD[3]], [2, 0, DRY_BARK[3]]],
  ];
  return shapes.map((s) => {
    const p = makePixels(Math.max(...s.map(([x]) => x)) + 1, Math.max(...s.map(([, y]) => y)) + 1);
    for (const [x, y, c] of s) put(p, x, y, c);
    return p;
  });
}

/** Curva de una astilla: sube un poco y después cae (0 al salir, 1 al final; algo menos de 0 al principio). */
export const chipArc = (t: number): number => 1.8 * t * t - 0.8 * t;
