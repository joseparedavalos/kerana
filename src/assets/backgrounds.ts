import Phaser from 'phaser';
import existingAssets from 'virtual:kerana-assets';
import { backgroundPath, pickBackgroundPath } from './manifest';

// Carga por escena de los fondos (ASSETS §6-7): cada nivel pide los suyos en `preload` y StoryScene los del final.
// Si falta el archivo, avisa una vez y la escena queda con su color o su fondo por código.
const existing = new Set(existingAssets);
const warned = new Set<string>();

/**
 * S130: el lado máximo de textura del WebGL (MAX_TEXTURE_SIZE); Infinity con el lienzo, que no tiene ese límite.
 * `?maxtex=2048` lo simula (para probar la versión chica en una PC).
 */
export function maxTextureSize(scene: Phaser.Scene): number {
  const forced = Number(new URLSearchParams(window.location.search).get('maxtex'));
  if (forced > 0) return forced;
  const gl = (scene.renderer as Partial<Phaser.Renderer.WebGL.WebGLRenderer>).gl;
  if (!gl) return Infinity;
  const size = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  return size > 0 ? size : Infinity;
}

export function queueBackgrounds(scene: Phaser.Scene, keys: ReadonlyArray<string | undefined>): void {
  const maxTex = maxTextureSize(scene);
  for (const key of keys) {
    if (!key || scene.textures.exists(key)) continue;
    // S130: un fondo más grande que lo que carga el WebGL (la subida a Yvága en celulares de 2048) va a la mitad.
    const path = existing.has(backgroundPath(key)) ? pickBackgroundPath(key, maxTex, (p) => existing.has(p)) : backgroundPath(key);
    if (existing.has(path)) scene.load.image(key, `assets/${path}`);
    else if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[ASSET FALTANTE] ${key}`);
    }
  }
}
