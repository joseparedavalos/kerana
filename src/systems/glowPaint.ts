import { bayer, hash, makePixels, mix, put, type Pixels } from './pixelArt';

// Brillos con forma (S134), en pixel art por código: lógica pura, sin Phaser. El halo en escalones tramados (el
// pixel art no tiene degradé liso), la luciérnaga (cuerpo, farolito y alitas), los ojos del jagua hũ (dos ojos
// rasgados con su reflejo) y los rayos suaves de una luz.

/** Disco de luz de radio `r` px: escalones tramados que se apagan hacia afuera (`falloff`: cuánto cae); `squash` lo achata. */
export function paintSoftGlow(r: number, color: number, maxAlpha = 200, squash = 1, falloff = 2.2): Pixels {
  const size = r * 2 + 1;
  const p = makePixels(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - r, (y - r) * squash) / r;
      if (d >= 1) continue;
      // Cae rápido (el borde casi no se ve) y se trama entre escalones: sin anillo marcado.
      const a = Math.pow(1 - d, falloff) + bayer(x, y) * 0.1;
      const step = Math.floor(Math.max(0, a) * 6) / 6;
      if (step <= 0) continue;
      put(p, x, y, mix(color, 0xfff4d8, step * 0.6), Math.round(step * maxAlpha));
    }
  }
  return p;
}

/** Rampa de la luciérnaga: la luz del abdomen (de afuera al centro) y el cuerpo oscuro. */
export const FIREFLY_LIGHT = [0x9cc23a, 0xd6ec5a, 0xf6fbb0, 0xffffff];
export const FIREFLY_BODY = [0x1e1a14, 0x3a2f22];

/**
 * Cuadro `f` (0..3) de la luciérnaga, a 2 px por unidad: el farolito del abdomen (más grande y blanco cuanto más
 * prende, `on` de 0 a 1), el cuerpito y las alitas que baten (arriba o abajo según el cuadro). Centro: el farolito.
 */
export const FIREFLY_SIZE = 11;
export function paintFirefly(f: number, on: number): Pixels {
  const p = makePixels(FIREFLY_SIZE, FIREFLY_SIZE);
  const c = 5;
  // La chispa: una cruz de luz que crece cuanto más prende (la forma del brillo, no un círculo).
  const arm = on > 0.66 ? 3 : on > 0.33 ? 2 : 0;
  for (let d = 2; d <= arm + 1; d++) {
    const a = Math.round(200 * on * (1 - (d - 1) / (arm + 1)));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) put(p, c + dx * d + (dx > 0 ? 1 : 0), c + dy * d + (dy > 0 ? 1 : 0), FIREFLY_LIGHT[1], a);
  }
  // El farolito del abdomen: 2 × 2 del blanco al verde, con un borde redondeado.
  const k = Math.min(FIREFLY_LIGHT.length - 1, Math.round(on * 3));
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) put(p, c + dx, c + dy, FIREFLY_LIGHT[Math.max(0, k - (dx + dy === 2 ? 1 : 0))]);
  for (const [dx, dy] of [[-1, 0], [2, 0], [0, -1], [1, -1], [-1, 1], [2, 1], [0, 2], [1, 2]] as const) {
    put(p, c + dx, c + dy, FIREFLY_LIGHT[Math.max(0, k - 2)], Math.round(90 + 165 * on));
  }
  // El cuerpo y la cabeza, hacia arriba a la izquierda.
  put(p, c - 1, c - 1, FIREFLY_BODY[1]);
  put(p, c - 2, c - 2, FIREFLY_BODY[0]);
  // Las alitas: arriba en los cuadros pares, abajo en los impares.
  const up = f % 2 === 0;
  put(p, c - 3, c + (up ? -3 : -1), 0xcfd8e0, 160);
  put(p, c - 1, c + (up ? -3 : -2), 0xcfd8e0, 160);
  put(p, c - 2, c + (up ? -2 : -1), 0xe8eef2, 130);
  return p;
}

/** Ojos del jagua hũ (S134): luz amarilla del reflejo de la retina. */
export const EYE_GLOW = [0x8a6a10, 0xd8b020, 0xf2e24e, 0xfff8c0];

/**
 * Los dos ojos del jagua hũ a 2 px por unidad: rasgados (más anchos que altos, el lagrimal hacia el hocico), con
 * la pupila más clara en el medio y un brillo tenue alrededor; `w` × `h` en unidades (el rectángulo de antes) dan
 * el ancho de la pareja y el alto de un ojo. `lit` (0..1): el aviso los prende del todo. Mira a la derecha.
 */
export function paintEyes(w: number, h: number, lit: number): Pixels {
  const k = 2;
  const pad = 3;
  const W = w * k + pad * 2;
  const H = h * k + pad * 2;
  const p = makePixels(W, H);
  const eyeW = Math.max(2, Math.round(w * k * 0.42));
  const centers = [pad + eyeW / 2 - 0.5, W - pad - eyeW / 2 - 0.5];
  const cy = H / 2 - 0.5;
  // Brillo alrededor de cada ojo, tenue y tramado.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Entre los dos ojos queda oscuro: se leen dos, no una mancha.
      if (x > centers[0] + eyeW / 2 - 0.5 && x < centers[1] - eyeW / 2 + 0.5) continue;
      const d = Math.min(...centers.map((cx) => Math.hypot((x - cx) / (eyeW / 2 + 1.5), (y - cy) / (h + 1))));
      if (d < 1 && d > 0.5 && bayer(x, y) + 0.5 < (1 - d) * (0.8 + lit * 0.5)) put(p, x, y, EYE_GLOW[1], Math.round(70 + 80 * lit));
    }
  }
  for (const cx of centers) {
    for (let x = Math.round(cx - eyeW / 2 + 0.5); x <= Math.round(cx + eyeW / 2 - 0.5); x++) {
      const u = (x - (cx - eyeW / 2)) / eyeW; // 0..1 de atrás hacia el hocico
      // Rasgado: alto en el medio, se afina hacia los lagrimales; la punta de adelante baja un poco.
      const rows = u < 0.18 || u > 0.85 ? 1 : h * k - 1 + (lit > 0.5 ? 1 : 0);
      const y0 = Math.round(cy - rows / 2 + (u > 0.85 ? 0.5 : 0));
      for (let j = 0; j < rows; j++) {
        const core = u > 0.3 && u < 0.7 && j >= Math.floor(rows / 2) - 1 && j <= Math.floor(rows / 2);
        put(p, x, y0 + j, core ? EYE_GLOW[lit > 0.5 ? 3 : 2] : EYE_GLOW[lit > 0.5 ? 2 : 1]);
      }
    }
  }
  return p;
}

/**
 * Rayos suaves de una luz (a 2 px por unidad): `n` rayos finos de largo `len` px que se apagan hacia la punta, de
 * largos distintos, con la cruz más larga. Centro en el medio.
 */
export function paintRays(len: number, n: number, color: number, seed = 1): Pixels {
  const size = len * 2 + 1;
  const p = makePixels(size, size);
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + 0.2;
    const cross = i % (n / 4) === 0;
    const L = len * (cross ? 1 : 0.45 + 0.35 * hash(i, seed));
    for (let d = 3; d < L; d += 0.5) {
      const x = Math.round(len + Math.cos(ang) * d);
      const y = Math.round(len + Math.sin(ang) * d);
      const t = d / L;
      const a = Math.round((cross ? 230 : 160) * Math.pow(1 - t, 1.2));
      if (a > 8) put(p, x, y, mix(0xffffff, color, Math.min(1, t * 1.4)), a);
    }
  }
  return p;
}
