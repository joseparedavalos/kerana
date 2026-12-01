import { bayer, hash, makePixels, put, type Pixels } from '../../systems/pixelArt';

// El toldo que rebota de la ciudad (l7), en pixel art por código (S129). Lógica pura, sin Phaser: lo sube `Bouncer`.
// Un toldo de mercado: lona a rayas con festón sobre un armazón de madera (dos parantes con su riostra y su pie). Mide
// lo mismo que el cuerpo del rebote (de `topY` al piso): nada sube por encima de donde se para Kerana. Al rebotar la
// lona se hunde en el medio (los cuadros `sag`) y vuelve; el de un solo uso, desinflado, queda floja y caída (`slack`).

/** Lona roja, de la sombra a la luz. */
export const AWNING_RED = [0x4a1b1a, 0x6e2a26, 0x8f3830, 0xa8443a, 0xc25b49];
/** Lona cruda (las rayas claras). */
export const AWNING_CREAM = [0x766a5a, 0x9e917a, 0xc6b99c, 0xe8dcc0, 0xf6eedc];
/** Madera del armazón (oscura a clara). */
export const FRAME_WOOD = [0x22180f, 0x3a2a1c, 0x5a4632, 0x7a6146, 0x96795a];
const STONE = [0x2c2b30, 0x48464d];

/** Ancho de cada raya (px). */
const STRIPE = 4;
/** Filas de la lona (la cara) y del festón que cuelga abajo. */
const FACE_ROWS = 4;
const HEM_ROWS = 2;
/** Tono de cada fila de la lona: la luz arriba (la cara inclinada), sombra hacia el festón. */
const FACE_TONE = [4, 3, 3, 2, 2, 1];

/** Cuánto baja la lona en la columna x (la parte del medio más, las puntas atadas a los parantes no). */
export function sagAt(x: number, width: number, sag: number, slack: boolean): number {
  const t = width > 1 ? x / (width - 1) : 0.5;
  let d = sag * Math.sin(Math.PI * t);
  // Floja: además se soltó la atadura de la izquierda y esa punta cae.
  if (slack) d += 3 * (1 - t) * (1 - t);
  return Math.round(d);
}

/**
 * Pinta el toldo de `width` × `rows` (rows = el alto del cuerpo del rebote). `sag`: cuánto se hunde la lona en el medio
 * (px). `slack`: desinflado (lona floja, con pliegues y una punta caída).
 */
export function paintAwning(width: number, rows: number, sag = 0, slack = false): Pixels {
  const p = makePixels(width, rows);
  const last = width - 1;
  paintFrame(p);
  for (let x = 0; x <= last; x++) {
    const d = sagAt(x, width, sag, slack);
    const stripe = Math.floor((x + 1) / STRIPE) % 2 === 0 ? AWNING_RED : AWNING_CREAM;
    const inStripe = (x + 1) % STRIPE;
    for (let y = 0; y < FACE_ROWS + HEM_ROWS; y++) {
      // Festón: cada raya termina en una onda (la fila de abajo, solo el medio de la raya).
      if (y === FACE_ROWS + HEM_ROWS - 1 && (inStripe === 0 || inStripe === STRIPE - 1)) continue;
      // Las esquinas de arriba, redondeadas.
      if (y === 0 && (x === 0 || x === last)) continue;
      let tone = FACE_TONE[y];
      // La tela no es lisa: algún pliegue tramado; al hundirse, pliegues hacia el medio.
      const n = hash(x * 0.83, y * 1.9) + bayer(x, y) * 0.35;
      if (y > 0 && n > 0.9) tone -= 1;
      if (sag + (slack ? 4 : 0) >= 2 && y > 0 && y < FACE_ROWS && Math.abs(x - width / 2) < sag + 3 && (x + y) % 3 === 0) tone -= 1;
      if (slack && (x * 7 + y) % 5 === 0) tone -= 1;
      // El borde de la lona: un poco más oscuro a los lados; el dobladillo, una línea de sombra.
      if (x === 0 || x === last) tone -= 1;
      if (y === FACE_ROWS - 1) tone -= 1;
      tone = Math.max(0, Math.min(4, tone));
      const yy = y + d;
      if (yy < rows) put(p, x, yy, stripe[tone]);
    }
    // La costura de arriba (el tubo por donde pasa la vara del armazón): una línea más clara.
    const top = d + (x === 0 || x === last ? 1 : 0);
    if (top < rows && x > 0 && x < last) put(p, x, top, stripe[4]);
    // La sombra de la lona sobre los parantes y la pared de atrás no se dibuja (el fondo es de la escena).
  }
  return p;
}

/** El armazón: dos parantes con su pie de piedra y una riostra en diagonal que sostiene la lona. */
function paintFrame(p: Pixels): void {
  const w = p.width;
  const rows = p.height;
  for (const [x0, dir] of [[1, 1], [w - 3, -1]] as const) {
    for (let y = 2; y < rows; y++) {
      put(p, x0, y, FRAME_WOOD[dir > 0 ? 3 : 2]);
      put(p, x0 + 1, y, FRAME_WOOD[dir > 0 ? 2 : 1]);
      // La veta del parante.
      if ((y * 3 + x0) % 5 === 0) put(p, x0 + (dir > 0 ? 1 : 0), y, FRAME_WOOD[1]);
    }
    // La riostra: del parante hacia adentro, hasta debajo de la lona.
    for (let k = 0; k < 3; k++) put(p, x0 + (dir > 0 ? 2 + k : -1 - k), rows - 3 - k, FRAME_WOOD[k === 2 ? 3 : 2]);
    // El pie: una piedra chata donde apoya el parante.
    for (let dx = -1; dx <= 2; dx++) put(p, x0 + dx, rows - 1, STONE[dx === -1 || dx === 2 ? 0 : 1]);
  }
}

/** Cuadros del toldo: el reposo, la lona hundida de a un píxel hasta `maxSag` y la lona floja. */
export function awningFrames(width: number, rows: number, maxSag: number): { name: string; px: Pixels }[] {
  return [
    ...Array.from({ length: maxSag + 1 }, (_, i) => ({ name: `sag${i}`, px: paintAwning(width, rows, i) })),
    { name: 'slack', px: paintAwning(width, rows, maxSag, true) },
  ];
}
