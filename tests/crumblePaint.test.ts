import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import {
  BODY_ROWS,
  breakColumn,
  chipArc,
  CRACK_DEEP,
  CRACK_LEVELS,
  CIUDAD_LOOK,
  CRUMBLE_LOOKS,
  DRY_BARK,
  MONTANA_LOOK,
  SELVA_LOOK,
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

// S129: la misma rama con la paleta de la montaña (l6) y el tablón podrido de la ciudad (l7).
describe('ramas que se quiebran de la montaña y la ciudad (S129)', () => {
  const cases = [
    ['montana', MONTANA_LOOK, 48],
    ['ciudad', CIUDAD_LOOK, 64],
  ] as const;
  const deep = (p: Pixels, crack: number): number => opaque(p).filter(([, y, c]) => y <= BODY_ROWS && c === crack).length;

  it('cada bioma con ramas dibujadas tiene su aspecto, y la selva sigue con el de S128', () => {
    expect(Object.keys(CRUMBLE_LOOKS).sort()).toEqual([...GAMEPLAY.jungle.branchArt.biomes].sort());
    expect(CRUMBLE_LOOKS.selva).toBe(SELVA_LOOK);
    const a = paintCrumbleBranch(W, ROWS, 1);
    const b = paintCrumbleBranch(W, ROWS, 1, true, SELVA_LOOK);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });

  for (const [name, look, w] of cases) {
    it(`${name}: el cuerpo cubre la fila donde se para Kerana y las filas de la colisión`, () => {
      const p = paintCrumbleBranch(w, ROWS, 0, true, look);
      expect([p.width, p.height]).toEqual([w, ROWS]);
      for (let x = 2; x < w - 2; x++) expect(alphaAt(p, x, 0)).toBe(255);
      // Las filas del cuerpo (salvo las puntas quebradas o astilladas y el mordisco del canto), opacas.
      for (let y = 0; y < BODY_ROWS - 1; y++) for (let x = 3; x < w - 3; x++) expect(alphaAt(p, x, y)).toBe(255);
    });

    it(`${name}: no es la rama de la selva y las grietas crecen hasta cruzarla en el quiebre`, () => {
      const p = paintCrumbleBranch(w, ROWS, 0, true, look);
      const selva = paintCrumbleBranch(w, ROWS, 0);
      expect(Array.from(p.data)).not.toEqual(Array.from(selva.data));
      const counts = Array.from({ length: CRACK_LEVELS }, (_, i) => deep(paintCrumbleBranch(w, ROWS, i, true, look), look.crackDeep));
      for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThan(counts[i - 1]);
      const last = paintCrumbleBranch(w, ROWS, CRACK_LEVELS - 1, true, look);
      const bx = breakColumn(w);
      for (let y = 0; y < BODY_ROWS; y++) expect([bx - 1, bx, bx + 1, bx + 2].map((x) => colorAt(last, x, y))).toContain(look.crackDeep);
    });

    it(`${name}: las mitades suman la rama, sin sombra; las astillas son de su madera`, () => {
      const whole = opaque(paintCrumbleBranch(w, ROWS, CRACK_LEVELS - 1, false, look));
      const { left, right } = splitCrumbleBranch(w, ROWS, look);
      const halves = opaque(left).length + opaque(right).length;
      expect(halves).toBeGreaterThanOrEqual(whole.length);
      expect(halves).toBeLessThanOrEqual(whole.length + 2);
      for (const h of [left, right]) for (let i = 3; i < h.data.length; i += 4) expect([0, 255]).toContain(h.data[i]);
      const colors = new Set([...look.wood, ...look.bark]);
      for (const c of paintChips(look)) for (const [, , col] of opaque(c)) expect(colors.has(col)).toBe(true);
    });
  }

  it('la montaña: corteza lavada y gris (sin verde en la madera), con liquen prendido', () => {
    const p = paintCrumbleBranch(48, ROWS, 0, true, MONTANA_LOOK);
    const cols = opaque(p).map(([, , c]) => c);
    expect(cols.some((c) => MONTANA_LOOK.leaf.includes(c))).toBe(true);
    for (const c of MONTANA_LOOK.bark) {
      const [r, g, b] = rgb(c);
      expect(r).toBeGreaterThanOrEqual(g);
      expect(g).toBeGreaterThanOrEqual(b);
    }
  });

  it('la ciudad: un tablón chato con clavos y podrido; el borde de arriba, parejo', () => {
    const p = paintCrumbleBranch(64, ROWS, 0, true, CIUDAD_LOOK);
    const cols = opaque(p).map(([, , c]) => c);
    // Cabezas de clavo (grises, con brillo) y podrido verdinegro.
    expect(cols.filter((c) => {
      const [r, g, b] = rgb(c);
      return b > r && Math.abs(r - g) < 12 && luma(c) > 140;
    }).length).toBeGreaterThanOrEqual(4);
    expect(cols.some((c) => CIUDAD_LOOK.leaf.includes(c))).toBe(true);
    // Chato: la fila de arriba es la más clara (no hay una luz redonda en el medio del cuerpo).
    const rowLuma = (y: number) => {
      const r = opaque(p).filter(([x, yy]) => yy === y && x > 8 && x < 56);
      return r.reduce((s, [, , c]) => s + luma(c), 0) / r.length;
    };
    expect(rowLuma(0)).toBeGreaterThan(rowLuma(2));
    expect(rowLuma(2)).toBeGreaterThan(rowLuma(5));
  });
});
