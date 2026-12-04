import type { Biome } from '../../data/types';
import { hash, makePixels, mix, put, type AtlasFrame, type Pixels } from '../../systems/pixelArt';

// El pasto del viento (S134): matas en pixel art por código, una hoja por cuadro de doblez. Lógica pura, sin Phaser
// (la sube `WindZone`). Cada mata, de 4 a 6 hojas finas que nacen juntas del pie; el cuadro `k` las dobla hacia la
// derecha (el viento la izquierda se dibuja con flipX): más arriba, más se doblan, y al doblarse se acortan.

/** Rampa del pasto (de la sombra del pie a la punta con luz) según el bioma: el del borde del tileset. */
export const WIND_GRASS_LOOKS: Partial<Record<Biome, readonly number[]>> & { default: readonly number[] } = {
  // Campo (l3): paja dorada, la del borde del piso (`c9a63a`), con el pie verde oliva.
  campo: [0x4a4a1e, 0x6e6a26, 0x9c8833, 0xc9a63a, 0xe6cf72],
  // Montaña (l6): pasto de altura verde gris, mojado por la lluvia.
  montana: [0x26301f, 0x3e4d2a, 0x5d6e38, 0x83924c, 0xaab26c],
  default: [0x2f4a22, 0x46682c, 0x64883a, 0x8aa84c, 0xb6c870],
};

/**
 * Cuánto más alta que `grassHeight` es la mata en cada bioma: en el campo el borde del piso ya es paja dorada, y la
 * mata tiene que asomar por encima para que se lea que se dobla.
 */
export const WIND_GRASS_TALL: Partial<Record<Biome, number>> = { campo: 1.6, montana: 1.25 };

/** Medidas de la hoja de una mata. */
export interface TuftSize {
  /** Alto de la mata derecha (unidades): `wind.grassHeight`. */
  height: number;
  /** Cuánto se corre la punta (px) con el doblez entero. */
  reach: number;
}

/** Doblez del cuadro `k` de `frames`: de `minBend` (se mece contra el viento) a 1 (la ráfaga entera). */
export const bendOf = (k: number, frames: number, minBend: number): number => minBend + ((1 - minBend) * k) / Math.max(1, frames - 1);

/** Cuadro más cercano a un doblez. */
export function frameForBend(bend: number, frames: number, minBend: number): number {
  const k = Math.round(((bend - minBend) / (1 - minBend)) * (frames - 1));
  return Math.max(0, Math.min(frames - 1, k));
}

/** Ancho de la hoja de una mata (las puntas no se salen al doblarse). */
export const tuftWidth = (s: TuftSize): number => s.reach * 2 + 9;

/**
 * Una mata (variante `v`) doblada `bend` (−1..1; 1 = la ráfaga entera hacia la derecha). El pie, al centro de la fila
 * de abajo. Las hojas de atrás, más oscuras; la punta con luz.
 */
export function paintTuft(v: number, bend: number, ramp: readonly number[], s: TuftSize): Pixels {
  const W = tuftWidth(s);
  const H = s.height + 2;
  const p = makePixels(W, H);
  const cx = Math.floor(W / 2);
  const base = H - 1;
  const n = 6 + Math.floor(hash(v, 3) * 3);
  // Las hojas: pie, alto, inclinación propia (abanico) y si va atrás.
  const blades = Array.from({ length: n }, (_, i) => {
    const fan = (i / (n - 1)) * 2 - 1; // −1 (izquierda) a 1 (derecha)
    return {
      x0: cx + Math.round(fan * 2.5 + (hash(v * 7 + i, 5) - 0.5) * 1.5),
      h: s.height * (0.5 + 0.5 * hash(v * 3 + i, 9)) * (Math.abs(fan) < 0.3 ? 1.1 : 1),
      // Las de afuera se abren y se arquean (la punta cae hacia afuera): una mata, no una mano.
      lean: fan * 1.6 + (hash(v + i * 1.7, 13) - 0.5),
      arc: fan * 1.4,
      back: i % 2 === 1,
      // Algunas se doblan un poco más (más largas y finas).
      give: 0.8 + hash(v * 5 + i, 21) * 0.45,
    };
  });
  // Primero las de atrás.
  blades.sort((a, b) => Number(b.back) - Number(a.back));
  for (const b of blades) {
    const bendX = bend * s.reach * b.give;
    // Al doblarse la hoja se acuesta: la punta baja.
    const len = b.h * (1 - 0.22 * Math.abs(bend) * b.give);
    let lastX = NaN;
    let lastY = NaN;
    for (let t = 0; t <= 1.0001; t += 0.04) {
      const x = Math.round(b.x0 + b.lean * t + b.arc * t * t * t + bendX * t * t);
      const y = Math.round(base - len * t);
      if (x === lastX && y === lastY) continue;
      lastX = x;
      lastY = y;
      const shade = b.back ? 0.55 : 1;
      const k = Math.min(ramp.length - 1, Math.floor(t * (ramp.length - 1) * shade + (b.back ? 0 : 0.6)));
      const color = t > 0.86 && !b.back ? ramp[ramp.length - 1] : ramp[k];
      put(p, x, y, color);
      // Las hojas son de 2 px en el pie.
      if (t < 0.3) put(p, x + (bend >= 0 ? 1 : -1), y, mix(color, ramp[0], 0.4));
    }
  }
  // El pie: unas hojitas cortas y tierra oscura.
  put(p, cx - 1, base, ramp[0]);
  put(p, cx, base, ramp[0]);
  put(p, cx + 1, base, ramp[1]);
  return p;
}

/** Nombre del cuadro de la variante `v` y el doblez `k`. */
export const tuftFrame = (v: number, k: number): string => `tuft_${v}_${k}`;

/** Todos los cuadros de un bioma: `variants` matas por `frames` dobleces. */
export function windGrassFrames(ramp: readonly number[], s: TuftSize, variants: number, frames: number, minBend: number): AtlasFrame[] {
  const out: AtlasFrame[] = [];
  for (let v = 0; v < variants; v++) {
    for (let k = 0; k < frames; k++) out.push({ name: tuftFrame(v, k), px: paintTuft(v, bendOf(k, frames, minBend), ramp, s) });
  }
  return out;
}
