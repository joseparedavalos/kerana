import { bayer, hash, makePixels, mix, put, type Pixels } from '../systems/pixelArt';

// El agua baja del estero (S134), en pixel art por código: lógica pura, sin Phaser (la sube `ShallowWaterLook`).
// Una lámina translúcida (se ve a Kerana adentro) con la luz del atardecer: superficie que brilla, ondas que corren,
// el fondo más hondo y opaco, y la orilla con espuma donde el agua toca la tierra. Cuadros en bucle: el cuadro `f` de
// `frames` corre las ondas una fracción de su período; los brillos titilan solo con «Destellos».

/** Rampa del agua (de lo hondo a la superficie): el agua honda del estero (casillas 20 y 21), más clara. */
export const SHALLOW_WATER = [0x3a2e46, 0x4a3d5c, 0x5e4f72, 0x76668a, 0x9584a2, 0xb7a3b6];
/** Luz del atardecer sobre el agua (de la cresta tenue al destello). */
export const SHALLOW_GLINT = [0xc9989a, 0xe8b894, 0xffe0b8];
/** Espuma de la orilla. */
export const SHALLOW_FOAM = [0xcbbcc6, 0xefe4e2];

/** Filas de onda sobre la línea del agua (las crestas que asoman). */
export const SHALLOW_CREST_ROWS = 2;
/** Filas bajo el piso del agua: el borde del suelo se ve sumergido (un velo oscuro que se apaga). */
export const SHALLOW_BED_ROWS = 3;

export interface ShallowFrameOptions {
  /** Ancho y alto del agua (unidades = px de arte): el alto es `shallowDepthPx`. */
  width: number;
  depth: number;
  frame: number;
  frames: number;
  /** Brillos que titilan (con «Destellos»). */
  glints: boolean;
  /** Espuma en los extremos (donde el agua toca la tierra). */
  shoreLeft: boolean;
  shoreRight: boolean;
  seed: number;
}

/**
 * Un cuadro del agua: `SHALLOW_CREST_ROWS + depth + SHALLOW_BED_ROWS` filas; la línea del agua es la fila
 * `SHALLOW_CREST_ROWS` y el piso, `SHALLOW_CREST_ROWS + depth`.
 */
export function paintShallowWater(o: ShallowFrameOptions): Pixels {
  const { width: W, depth: D } = o;
  const top = SHALLOW_CREST_ROWS;
  const bed = top + D;
  const p = makePixels(W, D + top + SHALLOW_BED_ROWS);
  const ph = (o.frame / o.frames) * Math.PI * 2;
  // Dos trenes de ondas que corren al revés: la suma marca dónde sube la cresta y dónde se ve el valle. Los
  // períodos son divisores del bucle: el último cuadro empalma con el primero.
  const wave = (x: number): number =>
    0.55 * Math.sin((x / 16) * Math.PI * 2 - ph) + 0.35 * Math.sin((x / 9) * Math.PI * 2 + ph * 2 + o.seed) + 0.2 * Math.sin((x / 29) * Math.PI * 2 - ph + o.seed * 2);
  const shoreDist = (x: number): number => Math.min(o.shoreLeft ? x : 99, o.shoreRight ? W - 1 - x : 99);
  for (let x = 0; x < W; x++) {
    const w = wave(x);
    const sd = shoreDist(x);
    // Crestas: asoman una o dos filas sobre la línea.
    if (w > 0.45) put(p, x, top - 1, w > 0.8 ? SHALLOW_GLINT[0] : SHALLOW_WATER[4], w > 0.8 ? 200 : 150);
    if (w > 0.95) put(p, x, top - 2, SHALLOW_WATER[5], 120);
    for (let y = top; y < bed; y++) {
      const d = (y - top) / Math.max(1, D - 1); // 0 en la superficie, 1 en el fondo
      // Rayas de onda: trazos horizontales claros y oscuros que corren con las ondas (más cortos abajo).
      // Solo rayas claras, largas y finas, que corren (las manchas oscuras parecían piedras de un empedrado).
      const r = Math.sin((x / (17 - d * 5)) * Math.PI * 2 * (y % 2 ? 1 : -1) + ph * (y % 2 ? 1 : 2) + y * 2.1 + o.seed);
      let k = 3.1 - d * 2.3 + (r > 0.82 ? 1.1 : 0) + bayer(x, y) * 0.3;
      let color = SHALLOW_WATER[Math.max(0, Math.min(SHALLOW_WATER.length - 1, Math.round(k)))];
      let a = Math.round(85 + d * 95);
      if (y === top) {
        // La línea del agua: el cielo del atardecer reflejado, cálido en las crestas y lila en los valles.
        color = w > 0.25 ? mix(SHALLOW_GLINT[1], SHALLOW_WATER[5], 0.35) : w < -0.45 ? SHALLOW_WATER[3] : mix(SHALLOW_GLINT[0], SHALLOW_WATER[4], 0.4);
        a = 235;
      } else if (y === top + 1) {
        // Debajo, el reflejo del cielo en rayas que corren.
        if (r > 0.3) color = mix(color, SHALLOW_GLINT[0], 0.55);
        a = 165;
      }
      // La orilla: el agua se enturbia contra la tierra.
      if (sd < 4) color = mix(color, 0x4a3a34, (0.5 * (4 - sd)) / 4);
      put(p, x, y, color, a);
    }
    // El piso sumergido: un velo que oscurece el borde del suelo y se apaga hacia abajo (tramado).
    for (let j = 0; j < SHALLOW_BED_ROWS; j++) {
      const t = (j + 1) / (SHALLOW_BED_ROWS + 1);
      if (bayer(x, j) + 0.5 < 1 - t * 0.9) put(p, x, bed + j, SHALLOW_WATER[1], Math.round(150 * (1 - t)));
    }
    // Espuma en la orilla: puntos claros en la línea, cortados, que van y vienen con el agua.
    if (sd < 3 && hash(x + Math.floor(o.frame / 2) * 0.37, o.seed) < 0.7 - sd * 0.2) {
      put(p, x, top, SHALLOW_FOAM[sd < 1 ? 1 : 0], 220);
      if (sd < 2 && w > -0.3) put(p, x, top - 1, SHALLOW_FOAM[0], 150);
    }
  }
  // Destellos: un puñado de píxeles del sol que se encienden en las crestas (no en la orilla).
  if (o.glints) {
    const n = Math.max(1, Math.round(W / 18));
    for (let i = 0; i < n; i++) {
      const life = (o.frame + Math.floor(hash(i, o.seed + 3) * o.frames)) % o.frames;
      if (life > 2) continue;
      const x = 4 + Math.floor(hash(i * 7.1, o.seed) * Math.max(1, W - 8));
      put(p, x, top, SHALLOW_GLINT[life === 1 ? 2 : 1], 255);
      if (life === 1) {
        put(p, x - 1, top, SHALLOW_GLINT[1], 210);
        put(p, x + 1, top, SHALLOW_GLINT[1], 210);
        put(p, x, top - 1, SHALLOW_GLINT[0], 170);
      }
    }
  }
  return p;
}
