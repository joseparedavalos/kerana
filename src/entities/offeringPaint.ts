import { bayer, hash, makePixels, mix, put, type Pixels } from '../systems/pixelArt';

// La tablita de la puerta de la ofrenda (S134): madera tallada con los huecos para las chipas, en pixel art por código
// a 2 píxeles por unidad. Lógica pura, sin Phaser (la sube `OfferingDoor`). Una tabla de veta horizontal con el canto
// biselado, una guarda de rombos tallada arriba y abajo (como un tejido), los huecos redondos hundidos donde se apoya
// cada chipa y dos ataduras de raíz en las esquinas de arriba, de donde cuelga.

/** Madera (de la sombra a la luz): `boardEdge` y `boardColor` de antes en el medio. */
export const PLAQUE_WOOD = [0x22150c, 0x3a2616, 0x553820, 0x7a5636, 0x986c44, 0xb48a5a];
/** Raíz de las ataduras (la de la cortina). */
export const PLAQUE_ROOT = [0x2e1f14, 0x4a3220, 0x7a5a38];

export const PLAQUE_K = 2;

/** Medidas en unidades: ancho y alto de la tabla, cuántos huecos, su separación y su tamaño. */
export interface PlaqueSize {
  width: number;
  height: number;
  slots: number;
  spacing: number;
  slotSize: number;
}

/** Centro (px) del hueco `i`, relativo al centro de la tabla. */
export const slotCenterPx = (s: PlaqueSize, i: number): number => (i - (s.slots - 1) / 2) * s.spacing * PLAQUE_K;

/** La tabla entera: `width × height` unidades a 2 px, centrada (el centro de la imagen es el centro de los huecos). */
export function paintPlaque(s: PlaqueSize, seed = 1): Pixels {
  const k = PLAQUE_K;
  const W = s.width * k;
  const H = s.height * k;
  const p = makePixels(W, H);
  const cx = W / 2 - 0.5;
  const cy = H / 2 - 0.5;
  const holeR = (s.slotSize * k) / 2 + 1;
  // Esquinas gastadas: se come un píxel o dos.
  const corner = (x: number, y: number): boolean => {
    const dx = Math.min(x, W - 1 - x);
    const dy = Math.min(y, H - 1 - y);
    return dx + dy < 2 || (dx + dy < 3 && hash(x + seed, y) < 0.5);
  };
  // Veta: líneas onduladas horizontales, con algún nudo.
  const knotX = Math.round(W * (0.2 + 0.6 * hash(seed, 3)));
  const knotY = Math.round(H * (0.25 + 0.5 * hash(seed, 5)));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (corner(x, y)) continue;
      const kd = Math.hypot((x - knotX) / 3, y - knotY);
      const grain = Math.sin(y * 1.9 + Math.sin(x / 9 + seed) * 1.3 + 1 / (0.6 + kd)) + (hash(Math.floor(x / 5), y + seed) - 0.5) * 0.9;
      let v = 3 + (grain > 0.9 ? 0.8 : grain < -0.9 ? -0.8 : 0) + bayer(x, y) * 0.4 + (1 - y / H) * 0.5;
      if (kd < 1.6) v = kd < 0.8 ? 1 : 2;
      // Bisel: luz arriba y a la izquierda, sombra abajo y a la derecha.
      if (y <= 1 || x <= 1) v = 4.6 - (y <= 1 && x <= 1 ? 0 : 0.3);
      if (y >= H - 2 || x >= W - 2) v = y >= H - 1 || x >= W - 1 ? 0.6 : 1.6;
      put(p, x, y, PLAQUE_WOOD[Math.max(0, Math.min(PLAQUE_WOOD.length - 1, Math.round(v)))]);
    }
  }
  // Guarda de rombos tallada arriba y abajo, entre el bisel y los huecos.
  const bandRows = [3, H - 5];
  for (const by of bandRows) {
    for (let x = 4; x < W - 4; x++) {
      const ph = (x - 4) % 6;
      const d = ph <= 3 ? ph : 6 - ph; // 0..3..0
      const yTop = by + (d >= 2 ? 0 : 1);
      // Surco: oscuro arriba (sombra del corte), claro abajo.
      if (d === 0 || d === 3) {
        put(p, x, by + 1, PLAQUE_WOOD[1]);
      } else {
        put(p, x, yTop, PLAQUE_WOOD[1]);
        put(p, x, yTop + (d >= 2 ? 2 : 0), PLAQUE_WOOD[d >= 2 ? 4 : 1]);
      }
    }
  }
  // Los huecos: cuencos hundidos (sombra arriba a la izquierda, luz del labio abajo a la derecha, el fondo oscuro).
  for (let i = 0; i < s.slots; i++) {
    const hx = cx + slotCenterPx(s, i);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - hx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy * 1.05);
        if (d > holeR + 1.2) continue;
        if (d > holeR) {
          // El labio: claro abajo y a la derecha (le da la luz al borde de abajo del corte).
          if (dx + dy > 0) put(p, x, y, PLAQUE_WOOD[5]);
          continue;
        }
        const lit = (dx + dy) / holeR; // −1.4 (arriba izq.) .. 1.4
        let v = 1.2 + lit * 0.55 + bayer(x, y) * 0.4;
        if (d > holeR - 1.3 && dx + dy < 0) v = 0.2; // la pared en sombra
        put(p, x, y, mix(PLAQUE_WOOD[Math.max(0, Math.min(3, Math.round(v)))], PLAQUE_WOOD[0], 0.15));
      }
    }
  }
  // Las ataduras: dos vueltas de raíz que abrazan las esquinas de arriba.
  for (const ax of [5, W - 7]) {
    for (let j = -1; j < 5; j++) {
      put(p, ax, j, PLAQUE_ROOT[j % 2 === 0 ? 2 : 1]);
      put(p, ax + 1, j, PLAQUE_ROOT[1]);
    }
    put(p, ax + 2, 0, PLAQUE_ROOT[0]);
    put(p, ax - 1, 3, PLAQUE_ROOT[0]);
  }
  return p;
}
