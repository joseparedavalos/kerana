import { hash, makePixels, put, type Pixels } from '../systems/pixelArt';

// El brazo de los faroles de pared de l7 (S134): hierro forjado con voluta, en pixel art por código a 2 píxeles por
// unidad (como el farol). Lógica pura, sin Phaser (lo sube `Lantern`). Se pinta con el muro a la izquierda y el brazo
// hacia la derecha; el aplique del otro lado se da vuelta (flipX).

/** Hierro forjado (de la sombra al filo con luz; el último, el `BRACKET_EDGE` de antes). */
export const IRON = [0x121016, 0x221f28, 0x34303c, 0x4c4858, 0x6a6878, 0x8a8a9c];

/** Medidas en unidades: largo del brazo (del muro a la punta), dónde cuelga el farol y alto de la escuadra. */
export interface BracketSize {
  arm: number;
  lamp: number;
  brace: number;
}

export const BRACKET_K = 2;
/** Margen (unidades) arriba del dibujo, sobre la placa, y abajo del brazo (el gancho). */
export const BRACKET_TOP = 3;

/**
 * Pinta el aplique. La fila del brazo (su borde de arriba) queda a `BRACKET_TOP + brace` unidades del tope; la columna
 * 0 es la cara del muro. Placa con dos remaches, brazo de barra cuadrada con el filo de luz arriba, la escuadra en
 * curva que nace de la placa y baja al brazo, una voluta (espiral) en el ángulo, un rizo en la punta y el gancho.
 */
export function paintBracket(s: BracketSize): Pixels {
  const k = BRACKET_K;
  const W = Math.ceil((s.arm + 2) * k);
  const H = Math.ceil((BRACKET_TOP + s.brace + 6) * k);
  const p = makePixels(W, H);
  const armY = (BRACKET_TOP + s.brace) * k; // borde de arriba del brazo (px)
  const bar = (x: number, y: number, light: boolean): void => {
    put(p, x, y, light ? IRON[5] : IRON[3]);
  };
  // Un trazo de 2 px de grueso: arriba con luz, abajo en sombra (y el contorno oscuro debajo).
  const stroke = (x: number, y: number): void => {
    put(p, x, y, IRON[4]);
    put(p, x, y + 1, IRON[2]);
    if (y + 2 < H && p.data[((y + 2) * W + x) * 4 + 3] === 0) put(p, x, y + 2, IRON[0], 200);
  };
  // La placa del muro: dos unidades de ancho, del alto de la escuadra y un poco más, con dos remaches.
  const plateTop = (BRACKET_TOP - 1) * k;
  const plateBot = armY + 3 * k;
  for (let y = plateTop; y < plateBot; y++) {
    for (let x = 0; x < 2 * k - 1; x++) {
      const edge = y === plateTop || x === 0;
      put(p, x, y, edge ? IRON[4] : y === plateBot - 1 || x === 2 * k - 2 ? IRON[1] : IRON[2 + (hash(x, y) < 0.2 ? 1 : 0)]);
    }
  }
  for (const ry of [plateTop + 2, plateBot - 3]) {
    put(p, 1, ry, IRON[5]);
    put(p, 2, ry, IRON[3]);
    put(p, 1, ry + 1, IRON[1]);
  }
  // La curva de la escuadra: de lo alto de la placa a la mitad del brazo, abombada hacia arriba.
  const braceEnd = Math.max(4 * k, Math.round(s.lamp * k * 0.62));
  const braceTop = plateTop + 2;
  for (let x = 2 * k - 1; x <= braceEnd; x++) {
    const t = (x - (2 * k - 1)) / (braceEnd - (2 * k - 1));
    const y = Math.round(braceTop + (armY - braceTop) * (t * t * 0.7 + t * 0.3));
    stroke(x, y);
  }
  // La voluta: una espiral en el ángulo entre la escuadra y el brazo, que nace del brazo.
  const vx = 2 * k + Math.round(s.lamp * k * 0.2);
  const vy = armY - Math.round(s.brace * k * 0.42);
  const R = Math.max(2.5, s.brace * k * 0.36);
  let last = '';
  for (let a = 0; a < Math.PI * 3.2; a += 0.05) {
    const r = R * (1 - a / (Math.PI * 3.6));
    const x = Math.round(vx + Math.cos(a + Math.PI / 2) * r);
    const y = Math.round(vy + Math.sin(a + Math.PI / 2) * r);
    const key = `${x},${y}`;
    if (key === last) continue;
    last = key;
    put(p, x, y, Math.sin(a + Math.PI / 2) < 0 ? IRON[4] : IRON[3]);
  }
  // Une la voluta con el brazo (la hoja que baja).
  for (let y = vy + Math.round(R); y < armY; y++) put(p, vx, y, IRON[3]);
  // El brazo: barra de 2 px con el filo de luz arriba, del muro a la punta.
  const tip = Math.round(s.arm * k);
  for (let x = 2 * k - 1; x < tip; x++) {
    bar(x, armY, true);
    put(p, x, armY + 1, IRON[2]);
    put(p, x, armY + 2, IRON[0], 210);
  }
  // Un nudo forjado en la mitad del brazo.
  const knot = Math.round((2 * k + s.lamp * k) / 2);
  for (const dy of [-1, 2]) put(p, knot, armY + dy, IRON[dy < 0 ? 5 : 1]);
  // El rizo de la punta: el brazo sube y se enrosca hacia adentro.
  const tx = tip - 1;
  for (const [dx, dy, c] of [
    [0, -1, 4],
    [1, -1, 3],
    [1, -2, 4],
    [0, -3, 5],
    [-1, -3, 4],
    [-1, -2, 2],
  ] as const) put(p, tx + dx, armY + dy, IRON[c]);
  // El gancho del farol: baja del brazo con un aro.
  const hx = Math.round(s.lamp * k);
  for (let y = armY + 2; y < armY + 2 * k + 1; y++) put(p, hx, y, y === armY + 2 ? IRON[3] : IRON[4]);
  put(p, hx - 1, armY + 2 * k, IRON[2]);
  put(p, hx + 1, armY + 2 * k, IRON[2]);
  return p;
}
