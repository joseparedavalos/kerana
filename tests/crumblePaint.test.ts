import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import {
  BODY_ROWS,
  breakColumn,
  chipArc,
  CRACK_DEEP,
  CRACK_LEVELS,
  DRY_BARK,
  paintChips,
  paintCrumbleBranch,
  splitCrumbleBranch,
} from '../src/entities/hazards/crumblePaint';
import { alphaAt, colorAt, type Pixels } from '../src/systems/pixelArt';

// S128: la rama que se quiebra de la selva, dibujada por código.
const W = 48;
const ROWS = GAMEPLAY.jungle.branchArt.rows;
const rgb = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const luma = (c: number): number => {
  const [r, g, b] = rgb(c);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const opaque = (p: Pixels): number[][] => {
  const out: number[][] = [];
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (alphaAt(p, x, y) === 255) out.push([x, y, colorAt(p, x, y)]);
  return out;
};
const deepCount = (p: Pixels): number => opaque(p).filter(([, y, c]) => y < BODY_ROWS + 1 && c === CRACK_DEEP).length;

describe('rama que se quiebra (S128)', () => {
  it('el cuerpo cubre las filas de la colisión de punta a punta y el dibujo crece hacia abajo', () => {
    expect(BODY_ROWS).toBe(GAMEPLAY.jungle.branchHeight);
    expect(ROWS).toBeGreaterThanOrEqual(GAMEPLAY.jungle.branchHeight);
    const p = paintCrumbleBranch(W, ROWS, 0);
    expect([p.width, p.height]).toEqual([W, ROWS]);
    // La fila 0 (donde se para Kerana) va entera salvo las puntas redondeadas.
    for (let x = 1; x < W - 1; x++) expect(alphaAt(p, x, 0)).toBe(255);
    for (let y = 1; y < BODY_ROWS; y++) for (let x = 0; x < W; x++) expect(alphaAt(p, x, y)).toBe(255);
  });

  it('se distingue del tablón seguro: corteza clara y sin musgo', () => {
    const p = paintCrumbleBranch(W, ROWS, 0);
    const body = opaque(p).filter(([, y]) => y < BODY_ROWS);
    const mean = body.reduce((s, [, , c]) => s + luma(c), 0) / body.length;
    // La corteza del tablón de la selva (tools/lib/selva-art.mjs) va de #120d09 a #6e5335: la más clara, luma ≈ 86.
    expect(mean).toBeGreaterThan(110);
    const green = body.filter(([, , c]) => {
      const [r, g, b] = rgb(c);
      return g > r && g > b;
    });
    expect(green).toEqual([]);
  });

  it('las grietas se abren a medida que se acerca el quiebre', () => {
    const counts = Array.from({ length: CRACK_LEVELS }, (_, i) => deepCount(paintCrumbleBranch(W, ROWS, i)));
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
    // La última cruza la rama entera en la columna del quiebre.
    const last = paintCrumbleBranch(W, ROWS, CRACK_LEVELS - 1);
    const bx = breakColumn(W);
    for (let y = 0; y <= BODY_ROWS; y++) {
      const row = [bx - 1, bx, bx + 1, bx + 2].map((x) => colorAt(last, x, y));
      expect(row).toContain(CRACK_DEEP);
    }
  });

  it('se parte en dos mitades que juntas son la rama (sin la sombra), con madera clara en el corte', () => {
    const whole = opaque(paintCrumbleBranch(W, ROWS, CRACK_LEVELS - 1, false));
    const { left, right, rightX } = splitCrumbleBranch(W, ROWS);
    const halves = opaque(left).length + opaque(right).length;
    // Las dos astillas que cuelgan del borde son lo único que se agrega.
    expect(halves).toBeGreaterThanOrEqual(whole.length);
    expect(halves).toBeLessThanOrEqual(whole.length + 2);
    expect(rightX).toBeGreaterThan(W / 3);
    expect(rightX).toBeLessThan((2 * W) / 3);
    // Ningún píxel de sombra (semitransparente) en las mitades.
    for (const h of [left, right]) for (let i = 3; i < h.data.length; i += 4) expect([0, 255]).toContain(h.data[i]);
  });

  it('la sombra va debajo del cuerpo, semitransparente', () => {
    const p = paintCrumbleBranch(W, ROWS, 0);
    const a = alphaAt(p, W / 2 - 4, BODY_ROWS + 1);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
  });

  it('las astillas son de madera o corteza y la curva sube un poco antes de caer', () => {
    for (const c of paintChips()) {
      expect(c.width * c.height).toBeLessThanOrEqual(3);
      expect(opaque(c).length).toBeGreaterThan(0);
    }
    expect(chipArc(0)).toBe(0);
    expect(chipArc(1)).toBeCloseTo(1);
    expect(chipArc(0.2)).toBeLessThan(0);
    expect(DRY_BARK).toHaveLength(7);
  });
});
