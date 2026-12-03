import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import {
  boltHead,
  FX_FRAMES,
  fxAtlasFrames,
  lowestOpaqueRow,
  NOTE_PIVOT,
  paintBolt,
  paintGlow,
  paintNote,
  paintSilhouette,
  paintSmokeStrip,
  paintSweepBand,
  repeatStrip,
  smokeStripHeight,
} from '../src/entities/bosses/tauFxPaint';
import { alphaAt, colorAt, makePixels, put } from '../src/systems/pixelArt';

const CFG = GAMEPLAY.tau;
const FX = CFG.fx;
const D = FX.detail;

/** Píxeles con algo de dibujo. */
const opaque = (p: { width: number; height: number; data: Uint8ClampedArray }, min = 1): number => {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] >= min) n++;
  return n;
};

describe('Tau (S132): el dibujo no mueve las cajas de daño', () => {
  it('las medidas que dañan son las de antes', () => {
    expect(CFG.noteRadius).toBe(3);
    expect(CFG.melodyBandPx).toBe(10);
    expect(CFG.sweepHeight).toBe(14);
    expect(CFG.smokeTiles).toBe(2);
  });

  it('el brillo de una nota llega justo al borde que daña, con un aro claro ahí', () => {
    const N = FX.note.glow;
    const g = paintGlow(CFG.noteRadius, N.colors, N.alphas, N.rim);
    const c = g.width / 2;
    const r = CFG.noteRadius * D;
    let rimLit = 0;
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const a = alphaAt(g, x, y);
        if (!a) continue;
        const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
        // Afuera del radio solo queda un píxel tenue.
        if (d > r) expect(a).toBeLessThanOrEqual(Math.round(N.alphas[0] * 255));
        if (d > r - 1 && d <= r && a === Math.round(N.rim * 255)) rimLit++;
      }
    }
    expect(rimLit).toBeGreaterThan(8);
  });

  it('la cabeza del rayo es una bola del radio de la caja de daño, en el punto de boltHead()', () => {
    const b = paintBolt(0);
    const h = boltHead();
    expect([b.width, b.height]).toEqual([h.width, h.height]);
    const cx = Math.floor(h.x);
    const cy = Math.floor(h.y);
    const r = CFG.noteRadius * D;
    // El centro es lo más caliente (blanco) y el borde de la bola sigue opaco a r - 1.
    expect(colorAt(b, cx, cy)).toBe(FX.bolt.ramp[FX.bolt.ramp.length - 1]);
    expect(alphaAt(b, cx + r - 1, cy)).toBe(255);
    expect(alphaAt(b, cx, cy - r + 1)).toBe(255);
    // Más allá de la bola, adelante, no hay nada.
    expect(alphaAt(b, cx + r + 1, cy)).toBe(0);
  });

  it('las notas: el centro de la cabeza (la caja de daño) está en NOTE_PIVOT, y la corchea tiene corchete', () => {
    const q = paintNote('quarter');
    const e = paintNote('eighth');
    for (const n of [q, e]) {
      expect([n.width, n.height]).toEqual([NOTE_PIVOT.width, NOTE_PIVOT.height]);
      expect(alphaAt(n, NOTE_PIVOT.x, NOTE_PIVOT.y)).toBe(255);
    }
    expect(opaque(e)).toBeGreaterThan(opaque(q));
  });

  it('el humo: el cuerpo espeso llega justo al alto que daña y lo de arriba es tenue', () => {
    for (const front of [true, false]) {
      const fringe = front ? FX.smoke.fringeFront : FX.smoke.fringeBack;
      const s = paintSmokeStrip(front);
      expect(s.height).toBe(smokeStripHeight(fringe));
      const line = fringe * D;
      // Del alto que daña para abajo: todo cubierto.
      expect(s.height - line).toBe(CFG.smokeTiles * 16 * D);
      for (let y = line; y < s.height; y++) for (let x = 0; x < s.width; x += 3) expect(alphaAt(s, x, y)).toBeGreaterThan(100);
      // Arriba de la cresta, nada más espeso que el último escalón del borde.
      for (let y = 0; y < line; y++) for (let x = 0; x < s.width; x++) expect(alphaAt(s, x, y)).toBeLessThanOrEqual(Math.round(FX.smoke.fringeAlphas[2] * 255));
    }
  });

  it('el humo se repite sin costura y la tira de atrás es solo la franja de arriba', () => {
    const s = paintSmokeStrip(false);
    const rows = (FX.smoke.fringeBack + FX.smoke.backBody) * D;
    const r = repeatStrip(s, 3, rows);
    expect([r.width, r.height]).toEqual([s.width * 3, rows]);
    for (const [x, y] of [
      [5, 3],
      [s.width - 1, rows - 1],
      [17, FX.smoke.fringeBack * D],
    ]) {
      for (let k = 0; k < 3; k++) {
        expect(colorAt(r, x + k * s.width, y)).toBe(colorAt(s, x, y));
        expect(alphaAt(r, x + k * s.width, y)).toBe(alphaAt(s, x, y));
      }
    }
  });

  it('la banda de la barrida de Mbói Tu\'i mide lo mismo que su caja', () => {
    const band = paintSweepBand(40, CFG.sweepHeight, 0x58c070);
    expect([band.width, band.height]).toEqual([40 * D, CFG.sweepHeight * D]);
    // La cresta, en la fila de arriba (el borde que daña), en el medio de la banda.
    expect(alphaAt(band, 40, 0)).toBeGreaterThan(200);
  });

  it('el espiral de la hipnosis no se sale de la banda que hipnotiza', () => {
    expect(FX.ring.spiralPitch).toBeLessThanOrEqual(2 * CFG.melodyBandPx);
  });
});

describe('Tau (S132): las sombras de los ecos', () => {
  it('la silueta lleva el relleno de sombra y anillos de color por fuera, sin pasar al cuadro vecino', () => {
    // Dos cuadros de 8 × 8; un cuadrado de 2 × 2 pegado al borde derecho del primero.
    const src = makePixels(16, 8);
    for (const [x, y] of [
      [6, 3],
      [7, 3],
      [6, 4],
      [7, 4],
    ])
      put(src, x, y, 0xffffff);
    const rings = [
      { color: 0xe04848, alpha: 1 },
      { color: 0xe04848, alpha: 0.4 },
    ];
    const out = paintSilhouette(src, 8, 8, FX.echo.shadow, rings);
    // El dibujo: un tono de la sombra.
    expect(FX.echo.shadow).toContain(colorAt(out, 6, 3));
    // El primer anillo, del color del hijo, opaco.
    expect(colorAt(out, 5, 3)).toBe(0xe04848);
    expect(alphaAt(out, 5, 3)).toBe(255);
    expect(colorAt(out, 6, 2)).toBe(0xe04848);
    // No cruza al cuadro de al lado.
    expect(alphaAt(out, 8, 3)).toBe(0);
    expect(alphaAt(out, 9, 3)).toBe(0);
  });

  it('los pies del eco: la fila más baja con dibujo en cualquier cuadro', () => {
    const src = makePixels(16, 8);
    put(src, 2, 4, 0xffffff);
    put(src, 12, 6, 0xffffff);
    expect(lowestOpaqueRow(src, 8)).toBe(6);
  });
});

describe('Tau (S132): la paleta sale del juego', () => {
  it('cada rampa contiene el color que ya usaba el juego para ese ataque', () => {
    expect(FX.note.ramp).toContain(CFG.noteColor);
    expect(FX.bolt.ramp).toContain(CFG.boltColor);
    expect(FX.beam.ramp).toContain(CFG.beamColor);
    expect(FX.smoke.ramp).toContain(CFG.smokeColor);
  });

  it('el atlas tiene cada cuadro una sola vez y nada vacío', () => {
    const frames = fxAtlasFrames();
    const names = frames.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [FX_FRAMES.quarter, FX_FRAMES.eighth, FX_FRAMES.noteGlow, FX_FRAMES.boltGlow, FX_FRAMES.trueHalo, FX_FRAMES.bolt(0), FX_FRAMES.beam(0)])
      expect(names).toContain(name);
    for (const f of frames) expect(opaque(f.px), f.name).toBeGreaterThan(0);
  });
});
