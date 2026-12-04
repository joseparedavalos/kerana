import { bayer, hash, makePixels, put, type Pixels } from './pixelArt';

// El prólogo (S134), en pixel art por código: lógica pura, sin Phaser (lo sube `StoryScene` y `Backdrops`). El piso de
// noche con su pasto en matas y las estrellitas del cielo.

/** Tierra de noche (de lo hondo al borde con luz de luna). */
export const STORY_EARTH = [0x0e0b10, 0x161116, 0x1f171a, 0x2a1f1f, 0x3a2c28];
/** Pasto de noche: la sombra, el verde (`0x3f6b3a`, el de antes) y la punta con la luz fría de la luna. */
export const STORY_GRASS = [0x111c16, 0x1a2e20, 0x25412a, 0x3f6b3a, 0x5d8a58, 0x8fb4a4];

/**
 * El piso de una diapositiva: `width` × (`rise` + `depth`) px a 1 por unidad. La tierra empieza en la fila `rise`;
 * arriba, el borde de pasto irregular y las matas que asoman (hasta `rise` filas); abajo, tierra tramada con piedritas
 * y raíces, más oscura hacia el fondo.
 */
export function paintStoryGround(width: number, rise: number, depth: number, seed = 1): Pixels {
  const H = rise + depth;
  const p = makePixels(width, H);
  // La tierra.
  for (let y = rise; y < H; y++) {
    for (let x = 0; x < width; x++) {
      const t = (y - rise) / depth;
      const k = 2.4 - t * 2.2 + (hash(x * 0.31 + seed, y * 0.77) - 0.5) * 1.2 + bayer(x, y) * 0.6;
      put(p, x, y, STORY_EARTH[Math.max(0, Math.min(3, Math.round(k)))]);
    }
  }
  // Piedritas (con su luz arriba) y raíces finas.
  for (let i = 0; i < width / 9; i++) {
    const x = Math.floor(hash(i, seed + 1) * width);
    const y = rise + 3 + Math.floor(hash(i, seed + 2) * (depth - 4));
    const big = hash(i, seed + 3) < 0.35;
    put(p, x, y, STORY_EARTH[4]);
    put(p, x + 1, y, STORY_EARTH[3]);
    if (big) {
      put(p, x, y + 1, STORY_EARTH[2]);
      put(p, x + 1, y + 1, STORY_EARTH[1]);
      put(p, x - 1, y + 1, STORY_EARTH[3]);
    }
  }
  for (let i = 0; i < width / 40; i++) {
    let x = Math.floor(hash(i, seed + 5) * width);
    for (let y = rise + 2; y < H - 1; y++) {
      if (hash(y, i + seed) < 0.4) x += hash(y + 1, i) < 0.5 ? -1 : 1;
      if (hash(i, y + seed) < 0.08) break;
      put(p, x, y, STORY_EARTH[3]);
    }
  }
  // El borde de pasto: una franja de 2 a 3 px que tapa la tierra, con la luz arriba.
  for (let x = 0; x < width; x++) {
    const edge = 2 + (hash(x * 0.5, seed + 7) < 0.4 ? 1 : 0);
    for (let j = 0; j < edge; j++) put(p, x, rise + j, STORY_GRASS[j === 0 ? 3 : j === 1 ? 2 : 1]);
    if (hash(x, seed + 8) < 0.45) put(p, x, rise - 1, STORY_GRASS[2]);
  }
  // Matas: hojas finas en abanico, de alto distinto; la punta toma la luz de la luna.
  let x = 2;
  while (x < width - 2) {
    const tall = hash(x, seed + 11);
    const h = Math.max(2, Math.round(2 + tall * tall * (rise - 1)));
    const blades = 3 + Math.floor(hash(x, seed + 12) * 3);
    for (let b = 0; b < blades; b++) {
      const fan = (b / (blades - 1)) * 2 - 1;
      const bh = h * (0.55 + 0.45 * hash(x + b, seed + 13));
      for (let j = 0; j < bh; j++) {
        const t = j / bh;
        const bx = Math.round(x + fan * (0.5 + t * 2.2));
        const k = t > 0.75 ? 4 : t > 0.35 ? 3 : 2;
        put(p, bx, rise - 1 - j, STORY_GRASS[b % 2 ? k - 1 : k]);
      }
      if (bh > rise - 2 && hash(x, b + seed) < 0.5) put(p, Math.round(x + fan * 2.7), rise - 1 - Math.floor(bh), STORY_GRASS[5]);
    }
    // Alguna flor chiquita (blanca, como un jazmín del monte) en las matas altas.
    if (tall > 0.8) put(p, x + 1, rise - h - 1, 0xd8dce8);
    x += 3 + Math.floor(hash(x, seed + 14) * 6);
  }
  // Entre las matas, un fleco corto y parejo: el borde del pasto no se corta.
  for (let fx = 0; fx < width; fx++) {
    const len = Math.floor(hash(fx * 1.7, seed + 15) * 3);
    for (let j = 0; j < len; j++) if (p.data[((rise - 2 - j) * width + fx) * 4 + 3] === 0) put(p, fx, rise - 2 - j, STORY_GRASS[j === len - 1 ? 3 : 2]);
  }
  return p;
}

/** Rampa de las estrellitas: blanco, azulado y cálido. */
export const SKY_STAR_COLORS = [0xf2eee3, 0xcfe3f2, 0xf2dcb8];

/**
 * Estrellita del cielo de noche a 2 px por unidad, tamaño `s`: 0 un punto; 1 un punto con su cruz tenue; 2 una cruz
 * con el centro blanco y las puntas que se apagan. Centro en el medio de la hoja (7 × 7).
 */
export const SKY_STAR_SIZE = 7;
export function paintSkyStar(s: number, color: number): Pixels {
  const p = makePixels(SKY_STAR_SIZE, SKY_STAR_SIZE);
  const c = 3;
  put(p, c, c, s >= 1 ? 0xffffff : color);
  if (s >= 1) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) put(p, c + dx, c + dy, color, s >= 2 ? 230 : 120);
  }
  if (s >= 2) {
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) put(p, c + dx, c + dy, color, 110);
    for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) put(p, c + dx, c + dy, color, 40);
  }
  return p;
}
