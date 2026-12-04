import { alphaAt, bayer, clamp, colorAt, hash, makePixels, mix, put, smoothstep, type Pixels } from '../systems/pixelArt';

// S133: los rompibles en pixel art por código. Lógica pura, sin Phaser: la sube `BreakableLook`.
// - El fardo (tajo normal): un atado de paja parada, apretado con cuerdas, con las puntas que se abren donde da al aire,
//   briznas sueltas encima y la sombra al pie. El mismo objeto en todo el juego; cambia el tono de la paja por bioma.
// - La roca agrietada (tajo cargado): la piedra del bioma partida en facetas, con grietas hondas que atraviesan el bloque
//   y una luz dorada (la del tajo cargado) que late por adentro (cuadro aparte, `glow`).
// Un bloque de varias casillas se pinta de una vez: los bordes solo donde da al aire y nada se repite por casilla (todo
// sale de la posición en el bloque y de una semilla fija). Los pedazos al romperse son las facetas o las matas del mismo
// dibujo (`cutPieces`).

export const TILE = 16;

/** Qué hay en una casilla respecto del bloque: el bloque, suelo que no se rompe (u otro rompible) o aire. */
export type BlockSide = 'block' | 'solid' | 'air';

/** La forma del bloque: su caja en casillas y qué hay en cada casilla (relativa a la esquina; puede caer afuera). */
export interface BlockShape {
  cols: number;
  rows: number;
  at(c: number, r: number): BlockSide;
}

/** Arma la forma con las casillas del bloque (relativas a la esquina de su caja) y `filled` (hay suelo en esa casilla). */
export function blockShape(cells: readonly (readonly [number, number])[], filled: (c: number, r: number) => boolean): BlockShape {
  const own = new Set(cells.map(([c, r]) => `${c},${r}`));
  const cols = Math.max(1, ...cells.map(([c]) => c + 1));
  const rows = Math.max(1, ...cells.map(([, r]) => r + 1));
  return { cols, rows, at: (c, r) => (own.has(`${c},${r}`) ? 'block' : filled(c, r) ? 'solid' : 'air') };
}

/** El fardo de un bioma. */
export interface BaleLook {
  /** Paja, 7 tonos de la sombra entre las hebras a la punta con sol. */
  straw: readonly number[];
  /** Cuerda, 4 tonos. */
  rope: readonly number[];
  /** Contorno hacia el aire. */
  outline: number;
  /** Humedad: cuánto se oscurece la mitad de abajo hacia `dampColor` (0 = seca). */
  damp: number;
  dampColor: number;
  /** Musgo o verdín prendido (3 tonos) y cuánto (0..1); null sin musgo. */
  moss: readonly number[] | null;
  mossAmount: number;
}

/** La roca de un bioma. */
export interface RockLook {
  /** Piedra, 7 tonos del fondo de una veta a la arista con luz. */
  stone: readonly number[];
  /** Contorno y fondo de las grietas. */
  outline: number;
  /** La textura de la piedra: picada (itakurú), en capas (arenisca), de grano (basalto) o lisa. */
  texture: 'pitted' | 'layered' | 'basalt' | 'plain';
  /** Lo que lleva prendido (liquen, óxido), 3 tonos, y un punto de color; null sin nada. */
  accent: readonly number[] | null;
  accentDot: number | null;
  /** La luz de las grietas: halo, medio, brillo y el corazón casi blanco. */
  glow: readonly number[];
}

export interface BreakableBiomeLook {
  bale: BaleLook;
  rock: RockLook;
}

/** La luz de las grietas: el dorado del tajo cargado (`rockGlowColor`, 0xf2c14e) del halo anaranjado al corazón. */
export const CRACK_GLOW = [0xb4581e, 0xe08b2c, 0xf2c14e, 0xfff0b4];

/** Fardo seco y dorado (el de siempre, para los biomas sin aspecto propio). */
const DRY_BALE: BaleLook = {
  straw: [0x5c4318, 0x7f5e22, 0x9f7c2e, 0xbb983c, 0xd2b04e, 0xe4c766, 0xf2dc8c],
  rope: [0x3b2410, 0x63401d, 0x8d6331, 0xb48b4e],
  outline: 0x2e1d0b,
  damp: 0,
  dampColor: 0x3a2a14,
  moss: null,
  mossAmount: 0,
};

/** Roca gris azulada (la de siempre). */
const GREY_ROCK: RockLook = {
  stone: [0x2c2e40, 0x41445a, 0x565a70, 0x6e7487, 0x868c9f, 0xa3a9bd, 0xc3c8d8],
  outline: 0x181a28,
  texture: 'plain',
  accent: null,
  accentDot: null,
  glow: CRACK_GLOW,
};

/**
 * El aspecto de cada bioma. La paja: húmeda y oscura en el estero y en la selva, seca y dorada en el campo, de siesta en
 * el pueblo, lavada por la lluvia en la montaña y vieja en la ciudad (de noche: un poco más clara, porque `Darkness` la
 * apaga como al resto). La roca, con la piedra de cada terreno: itakurú del campo (`ITAKURU` de `tools/lib/campo-art.mjs`),
 * arenisca con liquen de la montaña (`SAND` y `LICHEN` de `montana-art.mjs`) y la piedra oscura del empedrado de la
 * ciudad (medida en `ciudad.png`). En el estero, el pueblo y la selva la roca es la casilla del tileset (S110, S112 y S113),
 * así que de ellos solo cuenta el fardo.
 */
export const BREAKABLE_LOOKS: Readonly<Record<string, BreakableBiomeLook>> = {
  estero: {
    bale: {
      straw: [0x2e2414, 0x4a3a1e, 0x665228, 0x806a34, 0x998243, 0xb09a58, 0xc6b274],
      rope: [0x1e140a, 0x3a2814, 0x584026, 0x76593a],
      outline: 0x17110a,
      damp: 0.5,
      dampColor: 0x2a2616,
      moss: [0x34461e, 0x4a6226, 0x667e34],
      mossAmount: 0.2,
    },
    rock: GREY_ROCK,
  },
  campo: {
    bale: DRY_BALE,
    rock: {
      stone: [0x1f0d0a, 0x33160f, 0x4a2015, 0x62301c, 0x7c3f24, 0x9a5230, 0xc27342],
      outline: 0x140806,
      texture: 'pitted',
      accent: [0x854722, 0xac6636, 0xc88a4e],
      accentDot: 0xdccab4,
      glow: CRACK_GLOW,
    },
  },
  pueblo: {
    bale: {
      straw: [0x5e3d19, 0x825a25, 0xa47832, 0xc19542, 0xd8af58, 0xe9c774, 0xf5dd9a],
      rope: [0x3a2010, 0x64391c, 0x8f5e30, 0xb5854a],
      outline: 0x2f1a0b,
      damp: 0,
      dampColor: 0x3a2a14,
      moss: null,
      mossAmount: 0,
    },
    rock: GREY_ROCK,
  },
  selva: {
    bale: {
      straw: [0x2c210f, 0x463517, 0x624c21, 0x7d652d, 0x957d3b, 0xab944e, 0xc1ab66],
      rope: [0x1c120a, 0x372414, 0x553a24, 0x735336],
      outline: 0x140e08,
      damp: 0.45,
      dampColor: 0x26281a,
      moss: [0x2c4a1a, 0x3f6a22, 0x5c8c2c],
      mossAmount: 0.6,
    },
    rock: GREY_ROCK,
  },
  montana: {
    bale: {
      straw: [0x3d3020, 0x5c4a30, 0x7d6842, 0x9c8656, 0xb59f6c, 0xcab585, 0xddcca2],
      rope: [0x2a1912, 0x4a3022, 0x6c4a34, 0x8e6a4c],
      outline: 0x1c140e,
      damp: 0.3,
      dampColor: 0x2c2622,
      moss: [0x4a4c36, 0x666c50, 0x838a6a],
      mossAmount: 0.12,
    },
    rock: {
      stone: [0x3a2620, 0x5a3a2a, 0x7f6656, 0x9d8878, 0xb8a796, 0xcfc2b2, 0xe2d9cc],
      outline: 0x22140e,
      texture: 'layered',
      accent: [0x666c50, 0x838a6a, 0x9ea584],
      accentDot: 0xc8952f,
      glow: CRACK_GLOW,
    },
  },
  ciudad: {
    bale: {
      straw: [0x3a2c1c, 0x57432a, 0x765c39, 0x93754a, 0xab8d5c, 0xc2a470, 0xd6bc8c],
      rope: [0x24180e, 0x43301c, 0x634a30, 0x836648],
      outline: 0x1a120a,
      damp: 0.15,
      dampColor: 0x262420,
      moss: null,
      mossAmount: 0,
    },
    rock: {
      stone: [0x2c2a2b, 0x433f3f, 0x5a5453, 0x726a67, 0x8b817c, 0xa79b94, 0xc4b8af],
      outline: 0x0f0f10,
      texture: 'basalt',
      accent: [0x2b2c1d, 0x3d3c27, 0x4f5233],
      accentDot: null,
      glow: CRACK_GLOW,
    },
  },
};

export const DEFAULT_BREAKABLE_LOOK: BreakableBiomeLook = { bale: DRY_BALE, rock: GREY_ROCK };

export const breakableLookFor = (biome: string): BreakableBiomeLook => BREAKABLE_LOOKS[biome] ?? DEFAULT_BREAKABLE_LOOK;

/** Un bloque pintado: el cuerpo (con `margin` px alrededor para lo que sale al aire), la luz de las grietas y las piezas. */
export interface PaintedBlock {
  margin: number;
  body: Pixels;
  glow: Pixels | null;
  /** Para cada píxel del cuerpo, la pieza en que se parte al romperse (-1 donde no hay nada). */
  labels: Int16Array;
}

/** Ruido de valor suave (0..1), estable. */
export function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const s = seed * 17.3;
  const a = hash(xi + s, yi);
  const b = hash(xi + 1 + s, yi);
  const c = hash(xi + s, yi + 1);
  const d = hash(xi + 1 + s, yi + 1);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const tone = (ramp: readonly number[], v: number, x: number, y: number, dither = 0.9): number =>
  ramp[clamp(Math.round(v * (ramp.length - 1) + bayer(x, y) * dither), 0, ramp.length - 1)];

/**
 * Las piezas: semillas en una grilla de `cell` px, corridas al azar fijo, y cada píxel a la más cercana con la distancia
 * ondulada (los bordes de las piezas no son rectas).
 */
export function pieceLabels(width: number, height: number, cell: number, seed: number, wobble: number): Int16Array {
  const gx = Math.max(1, Math.round(width / cell));
  const gy = Math.max(1, Math.round(height / cell));
  const cw = width / gx;
  const ch = height / gy;
  const seeds: [number, number][] = [];
  for (let j = 0; j < gy; j++)
    for (let i = 0; i < gx; i++) seeds.push([(i + 0.2 + 0.6 * hash(i + seed, j)) * cw, (j + 0.2 + 0.6 * hash(j + seed * 3.1, i + 7)) * ch]);
  const out = new Int16Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const wx = x + (valueNoise(x / 4, y / 4, seed + 1) - 0.5) * wobble;
      const wy = y + (valueNoise(x / 4, y / 4, seed + 2) - 0.5) * wobble;
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < seeds.length; k++) {
        const dx = wx - seeds[k][0];
        const dy = wy - seeds[k][1];
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      out[y * width + x] = best;
    }
  return out;
}

/** Las cuerdas del fardo: la fila de arriba de cada una (son de 2 px) y si baja o sube un píxel a lo ancho. */
export function baleCords(height: number, seed: number, gap: readonly [number, number] = [17, 23]): { y: number; slope: number }[] {
  const out: { y: number; slope: number }[] = [];
  if (height <= TILE) return [{ y: 6 + Math.floor(hash(seed, 3) * 3), slope: Math.floor(hash(seed, 4) * 3) - 1 }];
  let y = 4 + Math.floor(hash(seed, 1) * 4);
  for (let i = 0; y < height - 5; i++) {
    out.push({ y, slope: Math.floor(hash(seed + i, 4) * 3) - 1 });
    y += gap[0] + Math.floor(hash(seed + i, 5) * (gap[1] - gap[0] + 1));
  }
  return out;
}

/**
 * El fardo. Paja parada en hebras de largo y tono distintos (cada columna a su ritmo), redondeada (luz arriba a la
 * izquierda, sombra a la derecha y al pie), apretada por las cuerdas (la paja se hunde bajo cada una y se abomba entre
 * dos), con un nudo y sus puntas, briznas sueltas cruzadas encima y, donde da al aire, las puntas que se abren arriba,
 * cuelgan abajo y se escapan por los costados.
 */
export function paintBale(
  shape: BlockShape,
  look: BaleLook,
  seed: number,
  margin = 3,
  cordGap: readonly [number, number] = [17, 23],
  pieceCell = 10,
): PaintedBlock {
  const W = shape.cols * TILE;
  const H = shape.rows * TILE;
  const M = margin;
  const body = makePixels(W + 2 * M, H + 2 * M);
  const inBlock = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && shape.at(x >> 4, y >> 4) === 'block';
  const sideAt = (x: number, y: number): BlockSide => shape.at(Math.floor(x / TILE), Math.floor(y / TILE));
  const air = (x: number, y: number): boolean => !inBlock(x, y) && sideAt(x, y) === 'air';
  const set = (x: number, y: number, c: number): void => put(body, x + M, y + M, c);
  const straw = look.straw;
  const n = straw.length;
  const cords = baleCords(H, seed, cordGap);
  const cordY = (k: number, x: number): number => cords[k].y + (cords[k].slope === 0 ? 0 : Math.round((x / Math.max(1, W - 1) - 0.5) * cords[k].slope));
  // Distancia (con signo) a la cuerda más cercana: negativa arriba de la cuerda, positiva abajo; 0 en la cuerda.
  const cordDist = (x: number, y: number): number => {
    let best = 99;
    for (let k = 0; k < cords.length; k++) {
      const cy = cordY(k, x);
      const d = y < cy ? y - cy : y > cy + 1 ? y - cy - 1 : 0;
      if (Math.abs(d) < Math.abs(best)) best = d;
    }
    return best;
  };

  // La paja: primero el volumen (un campo de luz), después los trazos cortos de las hebras en todas direcciones (así se
  // lee heno y no duelas de barril), y al final el color.
  const field = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!inBlock(x, y)) continue;
      let v = 0.52 + (valueNoise(x / 3, y / 3, seed) - 0.5) * 0.22;
      // Redondo: luz arriba a la izquierda, sombra a la derecha.
      const u = (x + 0.5) / W;
      v += 0.18 * Math.exp(-(((u - 0.3) / 0.22) ** 2)) - 0.44 * smoothstep(0.55, 1, u) - 0.14 * (1 - smoothstep(0, 0.14, u)) - 0.02;
      // Las cuerdas aprietan: abajo de la cuerda la paja se hunde en sombra, entre dos se abomba.
      const d = cordDist(x, y);
      if (d === 1) v -= 0.4;
      else if (d === 2) v -= 0.18;
      else if (d === -1) v -= 0.16;
      else if (Math.abs(d) >= 3) v += 0.1 * Math.min(Math.abs(d) - 2, 5) / 5;
      // Las puntas con sol arriba y la sombra del pie.
      if (y < 2 && air(x, y - 1)) v += 0.14;
      if (y >= H - 3) v -= 0.1 * (y - H + 4);
      field[y * W + x] = v;
    }
  // Las hebras: trazos de 3 a 6 px, la mayoría parados o en diagonal, claros (la cara de la hebra) u oscuros (el hueco).
  const DIRS: readonly [number, number][] = [[0, 1], [0, 1], [1, 2], [-1, 2], [1, 1], [-1, 1], [2, 1]];
  const strokes = Math.round((W * H) / 5);
  for (let i = 0; i < strokes; i++) {
    const sx = Math.floor(hash(i * 1.37, seed + 61) * W);
    const sy = Math.floor(hash(i * 2.11, seed + 62) * H);
    const [dx, dy] = DIRS[Math.floor(hash(i, seed + 63) * DIRS.length)];
    const len = 3 + Math.floor(hash(i, seed + 64) * 4);
    const delta = hash(i, seed + 65) < 0.58 ? 0.2 : -0.24;
    for (let k = 0; k < len; k++) {
      // Un paso de la dirección cada `dy` píxeles de largo (la diagonal empinada avanza 1 de lado cada 2 de alto).
      const x = sx + Math.floor((k * dx) / dy);
      const y = sy + (dx === 2 ? Math.floor(k / 2) : k);
      if (!inBlock(x, y)) break;
      const f = y * W + x;
      field[f] += k === 0 || k === len - 1 ? delta * 0.6 : delta;
    }
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!inBlock(x, y)) continue;
      let c = tone(straw, field[y * W + x], x, y, 0.35);
      if (look.damp > 0) {
        const wet = look.damp * smoothstep(0.4, 1, (y + 0.5) / H) * (0.75 + 0.5 * valueNoise(x / 5, y / 5, seed + 3));
        if (wet > 0) c = mix(c, look.dampColor, clamp(wet, 0, 0.85));
      }
      set(x, y, c);
    }

  // Briznas sueltas cruzadas encima (lejos de las cuerdas), con su sombra.
  const cells = countBlock(shape);
  const strands = Math.max(1, Math.round(cells * 1.2));
  for (let i = 0; i < strands; i++) {
    const x0 = Math.floor(hash(seed + i, 11) * W);
    const y0 = Math.floor(hash(seed + i, 12) * H);
    const dir = hash(seed + i, 13) < 0.5 ? -1 : 1;
    const length = 4 + Math.floor(hash(seed + i, 14) * 4);
    for (let k = 0; k < length; k++) {
      const x = x0 + dir * Math.floor(k / 2);
      const y = y0 - k;
      if (!inBlock(x, y) || Math.abs(cordDist(x, y)) <= 1) break;
      set(x, y, straw[k === 0 ? n - 2 : n - 1]);
      if (inBlock(x + 1, y) && Math.abs(cordDist(x + 1, y)) > 1) set(x + 1, y, straw[Math.max(0, n - 6)]);
    }
  }

  // Musgo o verdín, en manchones (más abajo, donde guarda la humedad).
  if (look.moss && look.mossAmount > 0) {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!inBlock(x, y) || Math.abs(cordDist(x, y)) <= 1) continue;
        const m = valueNoise(x / 3.2, y / 3.2, seed + 7) + 0.25 * ((y + 0.5) / H) - 0.18;
        if (m > 1 - 0.3 * look.mossAmount) set(x, y, tone(look.moss, (m - 0.7) * 3, x, y, 0.6));
      }
  }

  // Las cuerdas: dos filas, torcidas (un tramo claro y uno oscuro en diagonal), y un nudo con las dos puntas que cuelgan.
  const rope = look.rope;
  for (let k = 0; k < cords.length; k++)
    for (let x = 0; x < W; x++) {
      const cy = cordY(k, x);
      for (let r = 0; r < 2; r++) {
        if (!inBlock(x, cy + r)) continue;
        // La luz de la cuerda sigue la del atado: clara a la izquierda, en sombra a la derecha.
        const lit = x < W * 0.6 ? 1 : 0;
        const twist = (x + r * 2 + k) % 3;
        set(x, cy + r, twist === 0 ? rope[0] : r === 0 ? rope[twist === 1 ? 2 + lit : 1 + lit] : rope[lit]);
      }
    }
  if (cords.length > 0) {
    const k = Math.floor(hash(seed, 21) * cords.length);
    const kx = 3 + Math.floor(hash(seed, 22) * Math.max(1, W - 8));
    const ky = cordY(k, kx);
    if (inBlock(kx + 1, ky)) {
      for (let j = -1; j <= 2; j++)
        for (let i = 0; i < 3; i++) if (inBlock(kx + i, ky + j)) set(kx + i, ky + j, j === -1 || i === 2 || j === 2 ? rope[0] : rope[3]);
      if (inBlock(kx + 1, ky)) set(kx + 1, ky, rope[2]);
      // Las puntas, una más larga, que se abren hacia abajo.
      const tails: [number, number, number][] = [[kx, ky + 3, 4], [kx + 2, ky + 3, 3]];
      tails.forEach(([tx, ty, tl], t) => {
        for (let s = 0; s < tl; s++) {
          const x = tx + (t === 0 ? -Math.floor(s / 2) : Math.floor(s / 2));
          if (inBlock(x, ty + s)) set(x, ty + s, s === tl - 1 ? rope[3] : rope[1 + (s % 2)]);
        }
      });
    }
  }

  // El contorno, donde da al aire: abajo y a la derecha el oscuro; arriba y a la izquierda, la paja en sombra.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!inBlock(x, y)) continue;
      if (air(x + 1, y) || air(x, y + 1)) set(x, y, look.outline);
      else if (air(x - 1, y) || air(x, y - 1)) set(x, y, mix(colorAt(body, x + M, y + M), look.outline, 0.55));
      else if (sideAt(x, y + 1) === 'solid' && !inBlock(x, y + 1)) set(x, y, mix(colorAt(body, x + M, y + M), look.outline, 0.45));
    }

  // Lo que sale al aire: puntas arriba, flecos abajo, el abombado entre cuerdas y alguna hebra suelta a los costados.
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; y++) {
      if (!inBlock(x, y)) continue;
      if (air(x, y - 1)) {
        const h = hash(x * 1.9, seed + 31);
        const len = h < 0.28 ? 0 : h < 0.62 ? 1 : h < 0.88 ? 2 : 3;
        const lean = hash(x, seed + 32) < 0.2 ? (hash(x, seed + 33) < 0.5 ? -1 : 1) : 0;
        for (let s = 1; s <= len; s++) {
          const tx = x + (s === len && len > 1 ? lean : 0);
          if (!inBlock(tx, y - s) && sideAt(tx, y - s) !== 'solid') set(tx, y - s, straw[s === len ? n - 1 : n - 3 + (x % 2)]);
        }
      }
      if (air(x, y + 1)) {
        const h = hash(x * 2.3, seed + 34);
        const len = h < 0.5 ? 0 : h < 0.85 ? 1 : 2;
        for (let s = 1; s <= len; s++) if (sideAt(x, y + s) !== 'solid') set(x, y + s, straw[s === len ? 2 : 1]);
      }
    }
  for (let y = 0; y < H; y++)
    for (const [x, dx] of [[0, -1], [W - 1, 1]] as const) {
      // El abombado entre cuerdas (un píxel afuera) y, cada tanto, una hebra que se escapa en diagonal.
      let xe = x;
      while (xe >= 0 && xe < W && !inBlock(xe, y)) xe -= dx;
      if (xe < 0 || xe >= W || !air(xe + dx, y)) continue;
      const d = Math.abs(cordDist(xe, y));
      if (d >= 3 && hash(y, seed + 40 + dx) < 0.8) set(xe + dx, y, dx < 0 ? straw[2] : look.outline);
      if (d >= 2 && hash(y * 1.7, seed + 42 + dx) < 0.2)
        for (let s = 1; s <= 3; s++) if (air(xe + dx * (s + 1), y - s)) set(xe + dx * (s + 1), y - s, straw[dx < 0 ? n - 2 : 3]);
    }

  // Al romperse, el fardo se deshace en matas de `pieceCell` px.
  const labels = labelOpaque(body, pieceLabels(body.width, body.height, pieceCell, seed + 5, 6));
  return { margin: M, body, glow: null, labels };
}

/** Una grieta: los puntos de la línea quebrada y el ancho (2 en el tramo del medio, el hondo). */
interface Crack {
  pts: [number, number][];
}

/**
 * Las grietas grandes: arrancan en un borde que da al aire (o en otra grieta) y cruzan el bloque quebrándose, con
 * alguna rama corta. Devuelve el mapa: 0 nada, 1 grieta fina, 2 grieta honda (la que lleva más luz).
 */
export function rockCracks(shape: BlockShape, seed: number): Uint8Array {
  const W = shape.cols * TILE;
  const H = shape.rows * TILE;
  const map = new Uint8Array(W * H);
  const inBlock = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && shape.at(x >> 4, y >> 4) === 'block';
  const cells = countBlock(shape);
  const count = clamp(1 + Math.round(cells * 0.55), 1, 6);
  const drawn: [number, number][] = [];
  const tall = H >= W;
  const line = (a: [number, number], b: [number, number], v: number, thick: boolean): void => {
    let [x0, y0] = a;
    const [x1, y1] = b;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      const mark = (x: number, y: number): void => {
        if (!inBlock(x, y)) return;
        const i = y * W + x;
        if (map[i] < v) map[i] = v;
        drawn.push([x, y]);
      };
      mark(x0, y0);
      // Lo hondo tiene dos de ancho: al costado si baja, abajo si corre de lado.
      if (thick) dx > -dy ? mark(x0, y0 + 1) : mark(x0 + 1, y0);
      if (x0 === x1 && y0 === y1) break;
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
  };
  // `through`: la grieta grande no se sale por el costado: rebota adentro hasta cruzar el bloque a lo largo.
  const walk = (start: [number, number], angle: number, length: number, deep: boolean, k: number, through = false): Crack => {
    const pts: [number, number][] = [start];
    let [x, y] = start;
    let a = angle;
    let s = 0;
    while (s < length) {
      const step = 3 + Math.floor(hash(seed + k, s * 1.3) * 3);
      a += (hash(seed + k * 2, s * 2.1) - 0.5) * 1.3;
      // Sin irse demasiado del rumbo: las grietas atraviesan, no dan vueltas.
      a = angle + clamp(a - angle, -0.7, 0.7);
      let nx = Math.round(x + Math.cos(a) * step);
      let ny = Math.round(y + Math.sin(a) * step);
      if (through && tall) nx = clamp(nx, 2, W - 3);
      if (through && !tall) ny = clamp(ny, 2, H - 3);
      if (!inBlock(clamp(nx, 0, W - 1), clamp(ny, 0, H - 1))) break;
      pts.push([nx, ny]);
      x = nx;
      y = ny;
      s += step;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) break;
    }
    const n = pts.length;
    for (let i = 1; i < n; i++) {
      const f = (i - 0.5) / n;
      line(pts[i - 1], pts[i], deep && f > 0.18 && f < 0.82 ? 2 : 1, deep && f > 0.18 && f < 0.82);
    }
    return { pts };
  };
  for (let k = 0; k < count; k++) {
    let start: [number, number];
    let angle: number;
    if (k === 0 || drawn.length === 0) {
      // La primera cruza el bloque a lo largo, de arriba abajo (o de lado si es más ancho que alto).
      start = tall ? [Math.floor(W * (0.3 + 0.4 * hash(seed, 50))), 0] : [0, Math.floor(H * (0.3 + 0.4 * hash(seed, 50)))];
      angle = tall ? Math.PI / 2 + (hash(seed, 51) - 0.5) * 0.6 : (hash(seed, 51) - 0.5) * 0.6;
      walk(start, angle, (tall ? H : W) + 12, true, k, true);
      continue;
    }
    // Las otras salen de una grieta hacia un costado, en diagonal.
    const from = drawn[Math.floor(hash(seed + k, 52) * drawn.length)];
    start = [from[0], from[1]];
    const toRight = from[0] < W / 2;
    angle = (toRight ? 0 : Math.PI) + (toRight ? 1 : -1) * (0.35 + hash(seed + k, 53) * 0.7) * (hash(seed + k, 54) < 0.5 ? -1 : 1);
    walk(start, angle, 8 + Math.floor(hash(seed + k, 55) * Math.max(W, H) * 0.6), k % 2 === 1, k);
  }
  // Ramitas finas, cortas.
  const twigs = Math.max(1, Math.round(cells * 0.7));
  for (let t = 0; t < twigs && drawn.length > 0; t++) {
    const from = drawn[Math.floor(hash(seed + t, 60) * drawn.length)];
    const a = hash(seed + t, 61) * Math.PI * 2;
    const len = 3 + Math.floor(hash(seed + t, 62) * 4);
    line(from, [Math.round(from[0] + Math.cos(a) * len), Math.round(from[1] + Math.sin(a) * len)], 1, false);
  }
  return map;
}

/**
 * La roca. La piedra del bioma partida en facetas (cada una con su tono, la arista de arriba a la izquierda con luz y la
 * de abajo en sombra, las juntas finas entre algunas), con su textura (los poros del itakurú, las capas y el liquen de la
 * arenisca, el grano del basalto), las grietas hondas con el labio de abajo iluminado, las esquinas al aire mordidas y
 * el contorno. Aparte (`glow`), la luz de adentro de las grietas, con un halo que se derrama sobre los labios.
 */
export function paintRock(shape: BlockShape, look: RockLook, seed: number, margin = 3, facet = 9): PaintedBlock {
  const W = shape.cols * TILE;
  const H = shape.rows * TILE;
  const M = margin;
  const body = makePixels(W + 2 * M, H + 2 * M);
  const glow = makePixels(W + 2 * M, H + 2 * M);
  const inBlock = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && shape.at(x >> 4, y >> 4) === 'block';
  const sideAt = (x: number, y: number): BlockSide => shape.at(Math.floor(x / TILE), Math.floor(y / TILE));
  const air = (x: number, y: number): boolean => !inBlock(x, y) && sideAt(x, y) === 'air';
  const stone = look.stone;
  const n = stone.length;
  const facets = pieceLabels(W + 2 * M, H + 2 * M, facet, seed, 7);
  const lab = (x: number, y: number): number => facets[(y + M) * (W + 2 * M) + x + M];
  const cracks = rockCracks(shape, seed);
  const crack = (x: number, y: number): number => (x >= 0 && y >= 0 && x < W && y < H ? cracks[y * W + x] : 0);

  // Esquinas y bordes al aire mordidos: lo que se saca queda transparente (el contorno lo sigue).
  const bitten = new Uint8Array(W * H);
  const bite = (x: number, y: number): void => {
    if (inBlock(x, y)) bitten[y * W + x] = 1;
  };
  for (let r = 0; r < shape.rows; r++)
    for (let c = 0; c < shape.cols; c++) {
      if (shape.at(c, r) !== 'block') continue;
      const x0 = c * TILE;
      const y0 = r * TILE;
      const up = shape.at(c, r - 1) === 'air';
      const down = shape.at(c, r + 1) === 'air';
      const left = shape.at(c - 1, r) === 'air';
      const right = shape.at(c + 1, r) === 'air';
      const corner = (cx: number, cy: number, sx: number, sy: number, size: number): void => {
        for (let j = 0; j < size; j++) for (let i = 0; i < size - j; i++) bite(cx + sx * i, cy + sy * j);
      };
      const h = hash(c + seed, r);
      if (up && left) corner(x0, y0, 1, 1, 2 + Math.floor(h * 2));
      if (up && right) corner(x0 + TILE - 1, y0, -1, 1, 2 + Math.floor(hash(c, r + seed) * 2));
      if (down && left) corner(x0, y0 + TILE - 1, 1, -1, 1 + Math.floor(h * 2));
      if (down && right) corner(x0 + TILE - 1, y0 + TILE - 1, -1, -1, 2);
      // Una muesca por borde al aire, a veces.
      const notch = (horizontal: boolean, fixed: number, k: number): void => {
        if (hash(c * 3 + k, r * 5 + seed) > 0.55) return;
        const at = 4 + Math.floor(hash(c + k, r + seed * 2) * 7);
        const w = 2 + Math.floor(hash(c + k * 2, r + seed) * 2);
        for (let i = 0; i < w; i++) horizontal ? bite(x0 + at + i, fixed) : bite(fixed, y0 + at + i);
      };
      if (up) notch(true, y0, 1);
      if (down) notch(true, y0 + TILE - 1, 2);
      if (left) notch(false, x0, 3);
      if (right) notch(false, x0 + TILE - 1, 4);
    }
  const solid = (x: number, y: number): boolean => inBlock(x, y) && bitten[y * W + x] === 0;
  const open = (x: number, y: number): boolean => !solid(x, y) && (air(x, y) || (inBlock(x, y) && bitten[y * W + x] === 1));

  // Las juntas finas: algunas de las fronteras entre facetas.
  const seam = (x: number, y: number): boolean => {
    const a = lab(x, y);
    const b = x + 1 < W ? lab(x + 1, y) : a;
    const c = y + 1 < H ? lab(x, y + 1) : a;
    if (b !== a && hash(Math.min(a, b) * 13 + Math.max(a, b), seed) < 0.5) return true;
    return c !== a && hash(Math.min(a, c) * 13 + Math.max(a, c), seed + 1) < 0.5;
  };

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!solid(x, y)) continue;
      const l = lab(x, y);
      let v = 0.5 + (hash(l, seed + 3) - 0.5) * 0.26;
      // La arista de cada faceta (solo donde hay junta, así no se lee un empedrado): luz arriba a la izquierda, sombra
      // abajo a la derecha.
      if (seam(x, y - 1) || seam(x - 1, y)) v += 0.18;
      else if (seam(x, y) && !crack(x, y)) v -= 0.1;
      // Luz del bloque entero y la sombra del pie.
      v += 0.12 * (1 - (x + 0.5) / W) + 0.08 * (1 - (y + 0.5) / H) - 0.1;
      if (y >= H - 3 && !air(x, H)) v -= 0.06 * (y - H + 4);
      let accent = -1;
      switch (look.texture) {
        case 'pitted': {
          v += (valueNoise(x / 2.5, y / 2.5, seed + 4) - 0.5) * 0.26;
          if (look.accent && valueNoise(x / 3, y / 3, seed + 5) > 0.74) accent = 1;
          break;
        }
        case 'layered': {
          const band = Math.sin(((y + x * 0.2 + valueNoise(x / 6, y / 3, seed + 4) * 3) * 2 * Math.PI) / 5.5);
          v += band * 0.1;
          if (band < -0.93 && hash(x >> 2, y + seed) < 0.7) v -= 0.18;
          // Liquen en manchones, del lado de la luz.
          if (look.accent && valueNoise(x / 3, y / 3, seed + 9) > 0.86 - 0.1 * (1 - (y + 0.5) / H)) accent = 0;
          break;
        }
        case 'basalt':
          v += (hash(x + seed, y * 1.3) - 0.5) * 0.24 + (valueNoise(x / 4, y / 4, seed + 4) - 0.5) * 0.14;
          if (look.accent && valueNoise(x / 3, y / 2.5, seed + 9) > 0.8 && y > H / 2) accent = 0;
          break;
        default:
          v += (valueNoise(x / 3, y / 3, seed + 4) - 0.5) * 0.2;
      }
      let c = tone(stone, v, x, y, 0.8);
      if (accent >= 0 && look.accent) {
        c = tone(look.accent, 0.5 + (v - 0.5) * 1.2, x, y, 0.7);
        if (look.accentDot !== null && hash(x * 1.7 + seed, y) < 0.035) c = look.accentDot;
      }
      if (look.texture === 'pitted') {
        // Los poros del itakurú: un hueco oscuro con el borde de abajo claro.
        if (hash(x * 3.1, y * 1.7 + seed) < 0.045 && !crack(x, y)) c = stone[0];
        else if (hash((x - 1) * 3.1, (y - 1) * 1.7 + seed) < 0.045) c = stone[n - 2];
      }
      if (look.texture === 'basalt' && hash(x * 2.3, y + seed * 1.1) < 0.025) c = stone[n - 1];
      if (seam(x, y)) c = stone[1];
      put(body, x + M, y + M, c);
    }

  // Las grietas: el fondo oscuro, el labio de arriba en sombra y el de abajo con luz.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!solid(x, y)) continue;
      const k = crack(x, y);
      if (k) {
        // El fondo de la grieta guarda una brasa: aunque la luz esté en lo bajo del latido, se ve que adentro arde.
        put(body, x + M, y + M, mix(look.glow[0], look.outline, k === 2 ? 0.2 : 0.55));
        continue;
      }
      if (crack(x, y - 1) || crack(x - 1, y)) put(body, x + M, y + M, stone[n - 2]);
      else if (crack(x, y + 1) === 2 || crack(x + 1, y) === 2) put(body, x + M, y + M, stone[1]);
    }

  // El contorno hacia el aire (y donde se mordió) y una arista clara adentro, arriba y a la izquierda; contra el suelo,
  // la junta en sombra.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!solid(x, y)) continue;
      const edge = open(x + 1, y) || open(x, y + 1) || open(x - 1, y) || open(x, y - 1);
      if (edge) {
        const lit = (open(x, y - 1) || open(x - 1, y)) && !open(x, y + 1) && !open(x + 1, y);
        put(body, x + M, y + M, lit ? mix(look.outline, stone[2], 0.5) : look.outline);
      } else if ((open(x, y - 2) || open(x - 2, y)) && !crack(x, y)) {
        put(body, x + M, y + M, stone[Math.min(n - 1, n - 2 + (hash(x, y + seed) < 0.5 ? 1 : 0))]);
      } else if ((!inBlock(x, y + 1) && sideAt(x, y + 1) === 'solid') || (!inBlock(x + 1, y) && sideAt(x + 1, y) === 'solid')) {
        put(body, x + M, y + M, mix(colorAt(body, x + M, y + M), look.outline, 0.5));
      }
    }

  // La luz de adentro: el corazón en lo hondo, el brillo en lo fino y un halo que se derrama uno o dos píxeles.
  const g = look.glow;
  const halo = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = crack(x, y);
      if (!k || !solid(x, y)) continue;
      const both = crack(x + 1, y) === 2 || crack(x, y + 1) === 2 || crack(x - 1, y) === 2 || crack(x, y - 1) === 2;
      put(glow, x + M, y + M, k === 2 ? (both && hash(x, y + seed) < 0.55 ? g[3] : g[2]) : g[1], k === 2 ? 255 : 210);
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const xx = x + i;
          const yy = y + j;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const d = Math.max(Math.abs(i), Math.abs(j));
          const a = (k === 2 ? 1 : 0.55) * (d === 1 ? 0.62 : d === 2 ? 0.24 : 0);
          if (a > halo[yy * W + xx]) halo[yy * W + xx] = a;
        }
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = halo[y * W + x];
      if (a <= 0 || crack(x, y) || !solid(x, y)) continue;
      put(glow, x + M, y + M, a > 0.3 ? g[1] : g[0], Math.round(a * 255));
    }

  const labels = labelOpaque(body, facets);
  return { margin: M, body, glow, labels };
}

/** Las casillas del bloque. */
function countBlock(shape: BlockShape): number {
  let n = 0;
  for (let r = 0; r < shape.rows; r++) for (let c = 0; c < shape.cols; c++) if (shape.at(c, r) === 'block') n++;
  return n;
}

/** Las etiquetas, solo donde el cuerpo tiene algo (-1 en lo transparente). */
function labelOpaque(body: Pixels, labels: Int16Array): Int16Array {
  const out = new Int16Array(body.width * body.height);
  for (let i = 0; i < out.length; i++) out[i] = body.data[i * 4 + 3] > 0 ? labels[i] : -1;
  return out;
}

/** Una pieza del bloque roto: su dibujo y dónde estaba dentro del cuerpo (px). */
export interface BlockPiece {
  px: Pixels;
  x: number;
  y: number;
}

/**
 * Corta el cuerpo en sus piezas (cada etiqueta), con el canto del corte oscurecido para que cada una se vea maciza. Las
 * de menos de `minPx` píxeles se dejan (se pierden en el polvo).
 */
export function cutPieces(body: Pixels, labels: Int16Array, edge: number, minPx = 4): BlockPiece[] {
  const W = body.width;
  const boxes = new Map<number, { x0: number; y0: number; x1: number; y1: number; n: number }>();
  for (let y = 0; y < body.height; y++)
    for (let x = 0; x < W; x++) {
      const l = labels[y * W + x];
      if (l < 0) continue;
      const b = boxes.get(l);
      if (!b) boxes.set(l, { x0: x, y0: y, x1: x, y1: y, n: 1 });
      else {
        b.x0 = Math.min(b.x0, x);
        b.y0 = Math.min(b.y0, y);
        b.x1 = Math.max(b.x1, x);
        b.y1 = Math.max(b.y1, y);
        b.n++;
      }
    }
  const out: BlockPiece[] = [];
  for (const [l, b] of [...boxes.entries()].sort((p, q) => p[0] - q[0])) {
    if (b.n < minPx) continue;
    const px = makePixels(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
    for (let y = b.y0; y <= b.y1; y++)
      for (let x = b.x0; x <= b.x1; x++) {
        if (labels[y * W + x] !== l) continue;
        let c = colorAt(body, x, y);
        const cut = (xx: number, yy: number): boolean => xx >= 0 && yy >= 0 && xx < W && yy < body.height && labels[yy * W + xx] >= 0 && labels[yy * W + xx] !== l;
        if (cut(x + 1, y) || cut(x, y + 1)) c = mix(c, edge, 0.35);
        else if (cut(x - 1, y) || cut(x, y - 1)) c = mix(c, edge, 0.12);
        put(px, x - b.x0, y - b.y0, c, alphaAt(body, x, y));
      }
    out.push({ px, x: b.x0, y: b.y0 });
  }
  return out;
}

/** Briznas sueltas del fardo (para «Destellos»): hebras de 4 a 6 px, rectas o dobladas. */
export function paintStrawWisps(look: BaleLook): Pixels[] {
  const s = look.straw;
  const shapes: [number, number][][] = [
    [[0, 0], [0, 1], [1, 2], [1, 3], [1, 4]],
    [[0, 0], [1, 1], [2, 2], [3, 3]],
    [[1, 0], [1, 1], [1, 2], [0, 3], [0, 4], [0, 5]],
    [[0, 0], [1, 0], [2, 1], [3, 1], [4, 2]],
  ];
  return shapes.map((pts) => {
    const w = Math.max(...pts.map((p) => p[0])) + 1;
    const h = Math.max(...pts.map((p) => p[1])) + 1;
    const px = makePixels(w, h);
    pts.forEach(([x, y], i) => put(px, x, y, s[i === 0 ? s.length - 1 : i === pts.length - 1 ? 3 : s.length - 2]));
    return px;
  });
}

/** Chispas de la luz de las grietas y granos de piedra (para «Destellos»). */
export function paintRockBits(look: RockLook): Pixels[] {
  const spark = makePixels(2, 2);
  put(spark, 0, 0, look.glow[3]);
  put(spark, 1, 0, look.glow[2]);
  put(spark, 0, 1, look.glow[2]);
  put(spark, 1, 1, look.glow[1]);
  const dot = makePixels(1, 1);
  put(dot, 0, 0, look.glow[3]);
  const grit = makePixels(2, 2);
  put(grit, 0, 0, look.stone[4]);
  put(grit, 1, 0, look.stone[2]);
  put(grit, 0, 1, look.stone[2]);
  put(grit, 1, 1, look.outline);
  return [spark, dot, grit];
}

/**
 * S130: el color de la franja de respaldo de un lado: el que más se repite en las `depth` filas (o columnas) del cuerpo
 * que dan a la vecina, en la casilla (c, r) del bloque, sin contar `exclude` (el contorno de un costado que da al aire,
 * que en una esquina ganaría por ser de un solo color). Null si no hay nada pintado ahí.
 */
export function bodyEdgeColor(
  block: PaintedBlock,
  c: number,
  r: number,
  side: 'above' | 'below' | 'left' | 'right',
  depth: number,
  exclude: number | null = null,
): number | null {
  const M = block.margin;
  const d = clamp(depth, 1, TILE);
  const x0 = c * TILE + (side === 'right' ? TILE - d : 0);
  const y0 = r * TILE + (side === 'below' ? TILE - d : 0);
  const w = side === 'left' || side === 'right' ? d : TILE;
  const h = side === 'above' || side === 'below' ? d : TILE;
  const count = new Map<number, number>();
  let best: number | null = null;
  let bestN = 0;
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      if (alphaAt(block.body, x + M, y + M) < 255) continue;
      const col = colorAt(block.body, x + M, y + M);
      if (col === exclude) continue;
      const k = (count.get(col) ?? 0) + 1;
      count.set(col, k);
      if (k > bestN) {
        best = col;
        bestN = k;
      }
    }
  return best;
}
