import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { CANDLE_W, candleFrames, FLAME_H, FLAME_W, paintCandle, paintFlame, paintTomb, TOMB_MOSS } from '../src/entities/bosses/luisonPropsPaint';
import { bendOf, frameForBend, paintTuft, tuftWidth, WIND_GRASS_LOOKS, windGrassFrames } from '../src/entities/hazards/windGrassPaint';
import { BRACKET_K, BRACKET_TOP, paintBracket } from '../src/entities/lanternBracketPaint';
import { paintPlaque, PLAQUE_K, slotCenterPx } from '../src/entities/offeringPaint';
import { paintShallowWater, SHALLOW_BED_ROWS, SHALLOW_CREST_ROWS } from '../src/entities/shallowWaterPaint';
import { FIREFLY_SIZE, paintEyes, paintFirefly, paintRays, paintSoftGlow } from '../src/systems/glowPaint';
import { alphaAt, colorAt, type Pixels } from '../src/systems/pixelArt';
import { paintSkyStar, paintStoryGround, SKY_STAR_SIZE } from '../src/systems/storyPaint';

// S134: el arte de los objetos que quedaban planos (pendientes 90 y 44).

const opaque = (p: Pixels): number => {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++;
  return n;
};
const lum = (c: number): number => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11;
const same = (a: Pixels, b: Pixels): boolean => a.data.every((v, i) => v === b.data[i]);

describe('agua baja (S134)', () => {
  const W = 160;
  const D = GAMEPLAY.water.shallowDepthPx;
  const frames = GAMEPLAY.water.shallowArt.frames;
  const paint = (frame: number, glints = true, shore = true) =>
    paintShallowWater({ width: W, depth: D, frame, frames, glints, shoreLeft: shore, shoreRight: shore, seed: 7 });

  it('mide el ancho de la zona y el alto del agua más las crestas y el velo del piso', () => {
    const p = paint(0);
    expect(p.width).toBe(W);
    expect(p.height).toBe(SHALLOW_CREST_ROWS + D + SHALLOW_BED_ROWS);
  });

  it('es translúcida bajo la línea del agua (se ve a Kerana adentro) y la línea tapa toda la zona', () => {
    const p = paint(0);
    for (let x = 0; x < W; x++) {
      expect(alphaAt(p, x, SHALLOW_CREST_ROWS)).toBeGreaterThan(0);
      for (let y = SHALLOW_CREST_ROWS + 1; y < SHALLOW_CREST_ROWS + D; y++) {
        expect(alphaAt(p, x, y)).toBeGreaterThan(60);
        expect(alphaAt(p, x, y)).toBeLessThan(230);
      }
    }
  });

  it('las ondas se mueven: cada cuadro es distinto', () => {
    for (let f = 1; f < frames; f++) expect(same(paint(f), paint(f - 1))).toBe(false);
  });

  it('sin «Destellos» no hay destellos del sol (los píxeles casi blancos)', () => {
    const bright = (p: Pixels) => {
      let n = 0;
      for (let x = 0; x < W; x++) if (lum(colorAt(p, x, SHALLOW_CREST_ROWS)) > 225) n++;
      return n;
    };
    let withGlints = 0;
    for (let f = 0; f < frames; f++) {
      withGlints += bright(paint(f, true, false));
      expect(bright(paint(f, false, false))).toBe(0);
    }
    expect(withGlints).toBeGreaterThan(0);
  });

  it('la espuma va solo donde el agua toca la tierra', () => {
    const foam = (p: Pixels, x: number) => lum(colorAt(p, x, SHALLOW_CREST_ROWS)) > 200;
    const withShore = paint(0, false, true);
    const without = paint(0, false, false);
    expect([0, 1, 2].some((x) => foam(withShore, x))).toBe(true);
    expect([0, 1, 2].some((x) => foam(without, x))).toBe(false);
  });
});

describe('pasto del viento (S134)', () => {
  const G = GAMEPLAY.wind.grassArt;
  const size = { height: GAMEPLAY.wind.grassHeight, reach: G.reachPx };
  const centroidX = (p: Pixels) => {
    let sx = 0;
    let n = 0;
    for (let y = 0; y < p.height / 2; y++) for (let x = 0; x < p.width; x++) if (alphaAt(p, x, y) > 0) (sx += x), n++;
    return n ? sx / n : p.width / 2;
  };

  it('hay un cuadro por forma y por doblez, y el doblez va de minBend a 1', () => {
    expect(windGrassFrames(WIND_GRASS_LOOKS.campo!, size, G.variants, G.frames, G.minBend)).toHaveLength(G.variants * G.frames);
    expect(bendOf(0, G.frames, G.minBend)).toBeCloseTo(G.minBend);
    expect(bendOf(G.frames - 1, G.frames, G.minBend)).toBeCloseTo(1);
    expect(frameForBend(5, G.frames, G.minBend)).toBe(G.frames - 1);
    expect(frameForBend(-5, G.frames, G.minBend)).toBe(0);
  });

  it('la mata nace del pie y, con la ráfaga, las puntas se van hacia donde sopla', () => {
    const still = paintTuft(0, 0, WIND_GRASS_LOOKS.default, size);
    const gust = paintTuft(0, 1, WIND_GRASS_LOOKS.default, size);
    expect(still.width).toBe(tuftWidth(size));
    expect(alphaAt(still, Math.floor(still.width / 2), still.height - 1)).toBeGreaterThan(0);
    expect(centroidX(gust)).toBeGreaterThan(centroidX(still) + 1.5);
  });

  it('el campo y la montaña tienen su color', () => {
    expect(WIND_GRASS_LOOKS.campo).not.toEqual(WIND_GRASS_LOOKS.montana);
  });
});

describe('Luisón: la tumba, las velas y el hueso (S134)', () => {
  const k = GAMEPLAY.luison.tombArt.detail;
  const w = GAMEPLAY.luison.tombArt.width * k;
  const h = GAMEPLAY.luison.tombHeight * k;

  it('la lápida ocupa su lugar y tiene el tope plano en el medio (Luisón se para encima)', () => {
    const p = paintTomb(w, h, 3);
    expect([p.width, p.height]).toEqual([w, h]);
    for (let x = Math.round(w * 0.42); x <= Math.round(w * 0.58); x++) expect(alphaAt(p, x, 0) + alphaAt(p, x, 1)).toBeGreaterThan(0);
    // El pie entero, apoyado en el piso.
    for (let x = 0; x < w; x++) expect(alphaAt(p, x, h - 1)).toBeGreaterThan(0);
  });

  it('tiene musgo', () => {
    const p = paintTomb(w, h, 3);
    let moss = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alphaAt(p, x, y) && TOMB_MOSS.includes(colorAt(p, x, y))) moss++;
    expect(moss).toBeGreaterThan(10);
  });

  it('las velas: cera con charco más ancho que el cuerpo, y llamas distintas', () => {
    const c = paintCandle(12, 1);
    expect(c.width).toBe(CANDLE_W);
    let poolW = 0;
    for (let x = 0; x < c.width; x++) if (alphaAt(c, x, c.height - 1)) poolW++;
    expect(poolW).toBeGreaterThan(6);
    const f0 = paintFlame(0);
    expect([f0.width, f0.height]).toEqual([FLAME_W, FLAME_H]);
    const A = GAMEPLAY.candles.art;
    const frames = candleFrames(A.variants, A.minHeightPx, A.maxHeightPx, A.flames, A.glowRadiusPx, GAMEPLAY.candles.color);
    const flames = frames.filter((f) => f.name.startsWith('flame_'));
    expect(flames).toHaveLength(A.flames);
    expect(flames.some((f, i) => i > 0 && !same(f.px, flames[0].px))).toBe(true);
  });

  it('el hueso de la mano queda a la altura de la mano, no de la cabeza (pendiente 44)', () => {
    expect(GAMEPLAY.luison.boneHand.rise).toBeLessThan(GAMEPLAY.luison.height / 2);
  });
});

describe('prólogo (S134)', () => {
  it('el piso: tierra opaca abajo y pasto que asoma arriba', () => {
    const p = paintStoryGround(200, 8, 14, 1);
    expect([p.width, p.height]).toEqual([200, 22]);
    for (let x = 0; x < 200; x++) expect(alphaAt(p, x, 12)).toBe(255);
    let grass = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 200; x++) if (alphaAt(p, x, y)) grass++;
    expect(grass).toBeGreaterThan(150);
  });

  it('las estrellitas crecen con su tamaño', () => {
    expect(opaque(paintSkyStar(0, 0xffffff))).toBe(1);
    expect(opaque(paintSkyStar(1, 0xffffff))).toBeGreaterThan(1);
    expect(opaque(paintSkyStar(2, 0xffffff))).toBeGreaterThan(opaque(paintSkyStar(1, 0xffffff)));
    expect(paintSkyStar(2, 0xffffff).width).toBe(SKY_STAR_SIZE);
  });

  it('la luz de la mano: halo y rayos con forma (no un disco lleno)', () => {
    const rays = paintRays(30, 12, 0xf2c14e);
    expect(opaque(rays)).toBeLessThan(rays.width * rays.height * 0.25);
    const glow = paintSoftGlow(20, 0xf2c14e, 200);
    expect(alphaAt(glow, 20, 20)).toBeGreaterThan(alphaAt(glow, 34, 20));
  });
});

describe('la tablita de la ofrenda, el brazo del farol, las luciérnagas y los ojos (S134)', () => {
  const O = GAMEPLAY.offering;
  const size = { width: O.slotSpacing * 3 + 8, height: O.slotSize + 6, slots: 3, spacing: O.slotSpacing, slotSize: O.slotSize };

  it('la tablita mide lo de antes y cada hueco es más oscuro que la madera de alrededor', () => {
    const p = paintPlaque(size);
    expect([p.width, p.height]).toEqual([size.width * PLAQUE_K, size.height * PLAQUE_K]);
    const cy = Math.floor(p.height / 2);
    let sum = 0;
    let n = 0;
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (alphaAt(p, x, y)) (sum += lum(colorAt(p, x, y))), n++;
    for (let i = 0; i < 3; i++) {
      const hx = Math.round(p.width / 2 + slotCenterPx(size, i));
      expect(lum(colorAt(p, hx, cy))).toBeLessThan(sum / n);
    }
  });

  it('el brazo del farol: placa, brazo a su altura y gancho', () => {
    const s = { arm: 10, lamp: 8, brace: GAMEPLAY.lantern.sconceBrace };
    const p = paintBracket(s);
    const armY = (BRACKET_TOP + s.brace) * BRACKET_K;
    for (let x = 4; x < s.arm * BRACKET_K - 2; x++) expect(alphaAt(p, x, armY)).toBe(255);
    expect(alphaAt(p, s.lamp * BRACKET_K, armY + 3)).toBe(255);
    // La voluta: hierro sobre el brazo, entre el muro y el farol.
    let above = 0;
    for (let y = 0; y < armY; y++) for (let x = 4; x < s.lamp * BRACKET_K; x++) if (alphaAt(p, x, y)) above++;
    expect(above).toBeGreaterThan(20);
  });

  it('la luciérnaga prende y apaga y bate las alas', () => {
    const on = paintFirefly(0, 1);
    const off = paintFirefly(0, 0);
    expect(on.width).toBe(FIREFLY_SIZE);
    expect(opaque(on)).toBeGreaterThan(opaque(off));
    expect(same(paintFirefly(0, 1), paintFirefly(1, 1))).toBe(false);
  });

  it('los ojos del jagua hũ son dos, con oscuro entre ellos, y se prenden en el aviso', () => {
    const { width, height } = GAMEPLAY.sprites.enemies.jaguaHuEyes;
    const lit = paintEyes(width, height, 1);
    const dim = paintEyes(width, height, 0);
    const row = Math.floor(lit.height / 2);
    const cols = Array.from({ length: lit.width }, (_, x) => alphaAt(lit, x, row) > 200);
    const runs = cols.reduce((n, v, i) => n + (v && !cols[i - 1] ? 1 : 0), 0);
    expect(runs).toBe(2);
    expect(lum(colorAt(lit, Math.round(lit.width * 0.3), row))).toBeGreaterThanOrEqual(lum(colorAt(dim, Math.round(dim.width * 0.3), row)));
  });
});
