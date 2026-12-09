import { describe, expect, it } from 'vitest';
import meta from '../public/assets/sprites/monai_head.json';
import { readPng } from '../tools/lib/tileset-check.mjs';
import { EDGE_COLORS, createImage, removeColorEdge } from '../tools/lib/sprite-pipeline.mjs';

type Img = { width: number; height: number; data: Uint8Array };

/**
 * Rosado con tinte magenta (S135): la mezcla del contorno con el fondo magenta. Más amplio que el predicado del pipeline
 * (margen 10 en vez de 15) para que el test no dependa de él; la lengua (roja, azul bajo) no cuenta. Pide un brillo
 * mínimo: el contorno negro del original tiene un matiz violeta casi nulo (13,1,11) y se ve negro.
 */
const PINK_MIN_LIGHT = 48;
const isPink = (r: number, g: number, b: number) =>
  Math.max(r, b) >= PINK_MIN_LIGHT && r - g >= 10 && b - g >= 10 && b >= 0.45 * r;

describe('cabeza quieta de Moñái (S135)', () => {
  const sheet = readPng('public/assets/sprites/monai_head.png') as Img;
  const cols = sheet.width / meta.frameWidth;
  const idle = meta.anims.monai_head_idle;

  it('la animación quieta usa su propia hoja de 8 cuadros, en bucle', () => {
    expect(idle.frames).toHaveLength(8);
    expect(idle.repeat).toBe(-1);
    expect(idle.frameRate).toBe(8);
    expect(idle.frames).not.toContain(meta.anims.monai_head_attack.frames[0] - 1);
  });

  it('ningún píxel rosado en los cuadros quietos', () => {
    const pink: string[] = [];
    let opaque = 0;
    for (const f of idle.frames) {
      const ox = (f % cols) * meta.frameWidth;
      const oy = Math.floor(f / cols) * meta.frameHeight;
      for (let y = 0; y < meta.frameHeight; y++) {
        for (let x = 0; x < meta.frameWidth; x++) {
          const i = ((oy + y) * sheet.width + ox + x) * 4;
          if (sheet.data[i + 3] < 128) continue;
          opaque++;
          const [r, g, b] = sheet.data.subarray(i, i + 3);
          if (isPink(r, g, b)) pink.push(`cuadro ${f} (${x}, ${y}): ${r},${g},${b}`);
        }
      }
    }
    expect(opaque).toBeGreaterThan(8 * 500);
    expect(pink).toEqual([]);
  });

  it('el borde magenta se borra sin tocar el rojo de la lengua ni el contorno negro', () => {
    const img = createImage(4, 1);
    // transparente · rosado oscuro del borde · rojo de lengua · negro
    img.data.set([0, 0, 0, 0, 120, 0, 100, 255, 230, 12, 55, 255, 0, 0, 0, 255]);
    expect(removeColorEdge(img, 3, EDGE_COLORS.magentaTint)).toBe(1);
    expect([img.data[7], img.data[11], img.data[15]]).toEqual([0, 255, 255]);
  });
});
