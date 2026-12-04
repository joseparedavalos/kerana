import type Phaser from 'phaser';
import { GAMEPLAY } from '../config/gameplay';
import { uploadAtlas } from '../systems/pixelArt';
import { paintShallowWater, SHALLOW_BED_ROWS } from './shallowWaterPaint';

const ART = GAMEPLAY.water.shallowArt;

/**
 * El agua baja dibujada (S134): una imagen con los cuadros de `shallowWaterPaint` que se cambian solos. La línea del
 * agua queda donde estaba el rectángulo (a `depth` del piso); las crestas asoman arriba. Solo dibujo: la zona es otra.
 */
export function addShallowWater(
  scene: Phaser.Scene,
  left: number,
  bottom: number,
  width: number,
  depth: number,
  flashes: boolean,
  shore: { left: boolean; right: boolean } = { left: true, right: true },
): Phaser.GameObjects.Image {
  const w = Math.max(4, Math.round(width));
  const d = Math.max(2, Math.round(depth));
  const key = `shallow-${w}-${d}-${shore.left ? 1 : 0}${shore.right ? 1 : 0}-${flashes ? 1 : 0}`;
  const frame = (i: number): string => `f${i}`;
  uploadAtlas(
    scene,
    key,
    Array.from({ length: ART.frames }, (_, i) => ({
      name: frame(i),
      px: paintShallowWater({ width: w, depth: d, frame: i, frames: ART.frames, glints: flashes, shoreLeft: shore.left, shoreRight: shore.right, seed: ART.seed }),
    })),
    1024,
  );
  // Pegada al piso: la línea del agua queda a `depth` de él, las crestas asoman arriba y el velo baja sobre el suelo.
  const img = scene.add.image(left, bottom + SHALLOW_BED_ROWS, key, frame(0)).setOrigin(0, 1).setDepth(11);
  let i = 0;
  const timer = scene.time.addEvent({
    delay: ART.frameMs,
    loop: true,
    callback: () => {
      i = (i + 1) % ART.frames;
      img.setFrame(frame(i));
    },
  });
  img.once('destroy', () => timer.remove());
  return img;
}
