import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { AWNING_CREAM, AWNING_RED, awningFrames, FRAME_WOOD, paintAwning, sagAt } from '../src/entities/hazards/awningPaint';
import { cutLiana, LIANA_CUT, paintLeafChips, paintLiana } from '../src/entities/lianaPaint';
import { alphaAt, colorAt, type Pixels } from '../src/systems/pixelArt';

// S129: el toldo que rebota de l7 y la liana que se corta de l1, en pixel art por código.
const count = (p: Pixels): number => {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]) n++;
  return n;
};
/** Primera fila opaca de la columna x (o -1). */
const topAt = (p: Pixels, x: number): number => {
  for (let y = 0; y < p.height; y++) if (alphaAt(p, x, y)) return y;
  return -1;
};

describe('toldo de la ciudad (S129)', () => {
  const W = 32;
  const H = GAMEPLAY.jungle.mushroomHeight;
  const SAG = GAMEPLAY.jungle.awningArt.sagPx;

  it('mide lo que el cuerpo del rebote (de donde se para Kerana al piso): no sube por encima', () => {
    for (const { px } of awningFrames(W, H, SAG)) expect([px.width, px.height]).toEqual([W, H]);
    // En reposo la lona llega a la fila 0 en todo el ancho, salvo las esquinas redondeadas.
    const rest = paintAwning(W, H);
    for (let x = 1; x < W - 1; x++) expect(topAt(rest, x)).toBe(0);
  });

  it('la lona va a rayas rojas y crudas, sobre un armazón de madera que llega al piso', () => {
    const p = paintAwning(W, H);
    const colors = new Set<number>();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alphaAt(p, x, y)) colors.add(colorAt(p, x, y));
    expect(AWNING_RED.some((c) => colors.has(c))).toBe(true);
    expect(AWNING_CREAM.some((c) => colors.has(c))).toBe(true);
    // Los dos parantes, de madera, en la fila de arriba del pie.
    for (const x of [1, W - 3]) expect(FRAME_WOOD).toContain(colorAt(p, x, H - 2));
  });

  it('al rebotar la lona se hunde en el medio y las puntas quedan atadas a los parantes', () => {
    const frames = awningFrames(W, H, SAG);
    expect(frames.map((f) => f.name)).toEqual([...Array.from({ length: SAG + 1 }, (_, i) => `sag${i}`), 'slack']);
    for (let s = 1; s <= SAG; s++) {
      const p = frames[s].px;
      expect(topAt(p, W / 2)).toBe(s);
      expect(topAt(p, 1)).toBe(0);
      expect(topAt(p, W - 2)).toBe(0);
    }
    expect(sagAt(0, W, SAG, false)).toBe(0);
    expect(sagAt(W - 1, W, SAG, false)).toBe(0);
  });

  it('desinflado: la lona floja, distinta de cualquier cuadro del rebote, con una punta caída', () => {
    const frames = awningFrames(W, H, SAG);
    const slack = frames[frames.length - 1].px;
    for (const f of frames.slice(0, -1)) expect(Array.from(slack.data)).not.toEqual(Array.from(f.px.data));
    expect(topAt(slack, 1)).toBeGreaterThan(0);
  });
});

describe('liana que se corta de l1 (S129)', () => {
  const ART = GAMEPLAY.breakable.lianaArt;
  const size = { width: 16, height: 48, rootRows: ART.rootRows, cutAt: ART.cutAt };

  it('el dibujo cubre el cuerpo de choque (6 px en el medio) de arriba abajo y las raíces suben al techo', () => {
    const p = paintLiana(size);
    expect([p.width, p.height]).toEqual([16, ART.rootRows + 48]);
    // El cuerpo de la escena: x de 5 a 10 (16 / 2 - 3, de 6 px), filas del cuerpo.
    for (let y = ART.rootRows; y < p.height - 4; y++) {
      const row = [5, 6, 7, 8, 9, 10].map((x) => alphaAt(p, x, y));
      expect(row.some((a) => a === 255)).toBe(true);
    }
    // Raíces por encima del cuerpo, abiertas en abanico.
    let rootCols = 0;
    for (let x = 0; x < 16; x++) if ([1, 2, 3].some((y) => alphaAt(p, x, y))) rootCols++;
    expect(rootCols).toBeGreaterThanOrEqual(3);
  });

  it('tiene hojas a los dos lados del tallo', () => {
    const p = paintLiana(size);
    let left = 0;
    let right = 0;
    for (let y = ART.rootRows; y < p.height; y++) {
      for (let x = 0; x < 3; x++) if (alphaAt(p, x, y)) left++;
      for (let x = 12; x < 16; x++) if (alphaAt(p, x, y)) right++;
    }
    expect(left).toBeGreaterThan(4);
    expect(right).toBeGreaterThan(4);
  });

  it('cortada: el muñón y el pedazo que cae suman la liana, con la madera clara en el corte', () => {
    const whole = paintLiana(size);
    const { stub, piece, pieceY } = cutLiana(size);
    expect(stub.height + piece.height).toBe(whole.height);
    expect(pieceY).toBe(stub.height);
    expect(count(stub) + count(piece)).toBe(count(whole));
    const last = stub.height - 1;
    const cutRow = Array.from({ length: 16 }, (_, x) => colorAt(stub, x, last));
    expect(cutRow.some((c) => LIANA_CUT.includes(c))).toBe(true);
    for (const leaf of paintLeafChips()) expect(count(leaf)).toBeGreaterThan(0);
  });
});
