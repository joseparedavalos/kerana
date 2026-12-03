import { describe, expect, it } from 'vitest';
import { backgroundHalfPath, backgroundPath, BACKGROUND_ART_WIDTH, pickBackgroundPath, SMALL_TEXTURE_LIMIT } from '../src/assets/manifest';
import { sheetLayout } from '../src/systems/ambientLogic';
import { backdropClimbHeight } from '../src/systems/backdropLogic';

// S130: la subida a Yvága (1280 × 2264) no carga en un WebGL de 2048: hay una versión a la mitad y se elige por
// MAX_TEXTURE_SIZE. Ningún otro fondo pasa de 2048 de lado.
const KEY = 'bg_yvaga_subida';
// Los fondos como data URL (sin node:fs: los tests no llevan sus tipos).
const FILES = import.meta.glob('../public/assets/backgrounds/**/*.jpg', { eager: true, query: '?inline', import: 'default' }) as Record<
  string,
  string
>;
const bytes = (path: string): Uint8Array | undefined => {
  const url = FILES[`../public/assets/${path}`];
  if (!url) return undefined;
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
};
/** Ancho y alto de un JPEG (el primer marcador SOF). */
const jpegSize = (path: string): [number, number] => {
  const b = bytes(path);
  if (!b) throw new Error(`falta ${path}`);
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  let i = 2;
  while (i < b.length) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [u16(i + 7), u16(i + 5)];
    i += 2 + u16(i + 2);
  }
  throw new Error(`sin tamaño: ${path}`);
};

describe('la subida a Yvága en celulares (S130)', () => {
  const has = (p: string) => `../public/assets/${p}` in FILES;

  it('con 2048 o menos, la chica; con más (o sin WebGL), la grande', () => {
    expect(pickBackgroundPath(KEY, 2048, has)).toBe(backgroundHalfPath(KEY));
    expect(pickBackgroundPath(KEY, 1024, has)).toBe(backgroundHalfPath(KEY));
    expect(pickBackgroundPath(KEY, 4096, has)).toBe(backgroundPath(KEY));
    expect(pickBackgroundPath(KEY, Infinity, has)).toBe(backgroundPath(KEY));
    // Un fondo sin versión chica carga siempre el suyo.
    expect(pickBackgroundPath('bg_l1_far', 2048, has)).toBe(backgroundPath('bg_l1_far'));
  });

  it('la chica mide la mitad, entra en 2048 y el recorrido de la subida es el mismo', () => {
    const [w, h] = jpegSize(backgroundPath(KEY));
    const [hw, hh] = jpegSize(backgroundHalfPath(KEY));
    expect([w, h]).toEqual([BACKGROUND_ART_WIDTH, 2264]);
    expect([hw, hh]).toEqual([640, 1132]);
    expect(Math.max(hw, hh)).toBeLessThanOrEqual(SMALL_TEXTURE_LIMIT);
    expect(backdropClimbHeight(hw, hh, 640)).toBe(backdropClimbHeight(w, h, 640));
  });

  it('ningún otro fondo pasa de 2048 de lado', () => {
    for (const file of Object.keys(FILES)) {
      const path = file.replace('../public/assets/', '');
      if (path === backgroundPath(KEY)) continue;
      expect(Math.max(...jpegSize(path)), path).toBeLessThanOrEqual(SMALL_TEXTURE_LIMIT);
    }
  });
});

describe('las animaciones armadas en el juego entran en un WebGL de 2048 (S130)', () => {
  /** Toda hoja dentro del límite y cada cuadro dentro de su hoja, sin pisarse. */
  const fits = (frames: number, w: number, h: number, limit: number) => {
    const l = sheetLayout(frames, w, h, limit);
    expect(l.frames).toHaveLength(frames);
    for (const s of l.sheets) expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(limit);
    const seen = new Set<string>();
    for (const f of l.frames) {
      const s = l.sheets[f.sheet]!;
      expect(f.x + w).toBeLessThanOrEqual(s.width);
      expect(f.y + h).toBeLessThanOrEqual(s.height);
      const at = `${f.sheet}:${f.x},${f.y}`;
      expect(seen.has(at)).toBe(false);
      seen.add(at);
    }
    return l;
  };

  it('la lluvia (8 cuadros de 1280 × 720): con 4096, la hoja de siempre; con 2048, cuatro de dos cuadros', () => {
    expect(fits(8, 1280, 720, 4096).sheets).toEqual([{ width: 3840, height: 2160 }]);
    expect(fits(8, 1280, 720, 2048).sheets).toEqual(Array.from({ length: 4 }, () => ({ width: 1280, height: 1440 })));
  });

  it('el agua de la cascada de la vitrina (12 cuadros de 192 × 224): con 2048, una hoja en dos filas', () => {
    expect(fits(12, 192, 224, 4096).sheets).toEqual([{ width: 2304, height: 224 }]);
    expect(fits(12, 192, 224, 2048).sheets).toEqual([{ width: 1920, height: 448 }]);
  });
});
