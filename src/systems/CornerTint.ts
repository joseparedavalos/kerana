import Phaser from 'phaser';

// Tinte por esquina en una capa de tiles (S122). Phaser pinta cada casilla con un solo tinte (el de `tile.tint` en las
// cuatro esquinas); acá, las casillas marcadas llevan uno por esquina y la placa de video lo interpola: la luz que entra
// por la boca de la cueva se apaga en un degradado y no en bloques de 16 px. El resto de las casillas, como siempre.
// Mismo dibujo que `TilemapLayerWebGLRenderer` de Phaser 4.2, cambiando solo los cuatro tintes. Solo WebGL.

/** Tintes por esquina de una capa (`y * width + x`): arriba izquierda, arriba derecha, abajo izquierda, abajo derecha. */
export class CornerTints {
  readonly tints: Uint32Array;
  readonly has: Uint8Array;
  constructor(readonly width: number, readonly height: number) {
    this.tints = new Uint32Array(width * height * 4);
    this.has = new Uint8Array(width * height);
  }

  set(x: number, y: number, tl: number, tr: number, bl: number, br: number): void {
    const i = y * this.width + x;
    this.tints[i * 4] = tl;
    this.tints[i * 4 + 1] = tr;
    this.tints[i * 4 + 2] = bl;
    this.tints[i * 4 + 3] = br;
    this.has[i] = 1;
  }

  /** Cuántas casillas llevan tinte por esquina. */
  get count(): number {
    let n = 0;
    for (const v of this.has) n += v;
    return n;
  }
}

const tinter = {
  tintEffect: 0,
  tintTopLeft: 0,
  tintTopRight: 0,
  tintBottomLeft: 0,
  tintBottomRight: 0,
  tint2TopLeft: 0,
  tint2TopRight: 0,
  tint2BottomLeft: 0,
  tint2BottomRight: 0,
};

const texturer = {
  frame: { source: { glTexture: null as unknown } },
  uvSource: { u0: 0, v0: 0, u1: 1, v1: 1 },
  frameWidth: 0,
  frameHeight: 0,
};

/** Color 0xrrggbb con el alfa (0-1) delante, como lo arma Phaser para el tinte. */
const withAlpha = (rgb: number, a: number) => ((((a * 255) | 0) & 0xff) << 24 | rgb) >>> 0;

interface LayerInternals {
  cull(camera: Phaser.Cameras.Scene2D.Camera): Phaser.Tilemaps.Tile[];
  alpha: number;
  gidMap: Phaser.Tilemaps.Tileset[];
  timeElapsed: number;
  customRenderNodes: Record<string, { run: (...args: unknown[]) => void }>;
  defaultRenderNodes: Record<string, { run: (...args: unknown[]) => void }>;
  _renderSteps: unknown[];
}

interface TilesetInternals {
  getAnimatedTileId(index: number, time: number): number | null;
  getTileTextureCoordinates(index: number): { x: number; y: number } | null;
  glTexture: { width: number; height: number };
}

/** Cambia el dibujo de `layer` para que use `tints` donde estén marcados. Devuelve false si no es WebGL. */
export function useCornerTints(scene: Phaser.Scene, layer: Phaser.Tilemaps.TilemapLayer, tints: CornerTints): boolean {
  if (scene.sys.game.renderer.type !== Phaser.WEBGL) return false;
  const src = layer as unknown as LayerInternals;
  if (!Array.isArray(src._renderSteps) || src._renderSteps.length === 0) return false;
  const width = tints.width;
  src._renderSteps[0] = function renderCornerTinted(
    _renderer: unknown,
    obj: LayerInternals,
    drawingContext: { camera: Phaser.Cameras.Scene2D.Camera },
    parentMatrix: unknown,
  ): void {
    const tiles = obj.cull(drawingContext.camera);
    const alpha = obj.alpha;
    if (tiles.length === 0 || alpha <= 0) return;
    const submitter = obj.customRenderNodes.Submitter || obj.defaultRenderNodes.Submitter;
    const transformer = obj.customRenderNodes.Transformer || obj.defaultRenderNodes.Transformer;
    const gidMap = obj.gidMap;
    const time = obj.timeElapsed;
    const all = tints.tints;
    const has = tints.has;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      const tileset = gidMap[tile.index] as unknown as TilesetInternals | undefined;
      if (!tileset) continue;
      const id = tileset.getAnimatedTileId(tile.index, time);
      if (id === null) continue;
      const coords = tileset.getTileTextureCoordinates(id);
      const ts = tileset as unknown as Phaser.Tilemaps.Tileset;
      const tw = ts.tileWidth;
      const th = ts.tileHeight;
      if (!coords || tw === 0 || th === 0) continue;
      const tex = tileset.glTexture;
      texturer.frame.source.glTexture = tex;
      texturer.frameWidth = tw;
      texturer.frameHeight = th;
      texturer.uvSource.u0 = coords.x / tex.width;
      texturer.uvSource.v0 = 1 - (coords.y + th) / tex.height;
      texturer.uvSource.u1 = (coords.x + tw) / tex.width;
      texturer.uvSource.v1 = 1 - coords.y / tex.height;
      const a = alpha * tile.alpha;
      const cell = tile.y * width + tile.x;
      tinter.tintEffect = tile.tintMode;
      if (has[cell] === 1) {
        // Espejada, la casilla se dibuja al revés: las esquinas de la izquierda quedan a la derecha.
        const l = tile.flipX ? 1 : 0;
        const r = tile.flipX ? 0 : 1;
        tinter.tintTopLeft = withAlpha(all[cell * 4 + l], a);
        tinter.tintTopRight = withAlpha(all[cell * 4 + r], a);
        tinter.tintBottomLeft = withAlpha(all[cell * 4 + 2 + l], a);
        tinter.tintBottomRight = withAlpha(all[cell * 4 + 2 + r], a);
      } else {
        const t = withAlpha(tile.tint, a);
        tinter.tintTopLeft = t;
        tinter.tintTopRight = t;
        tinter.tintBottomLeft = t;
        tinter.tintBottomRight = t;
      }
      const t2 = tile.tint2;
      tinter.tint2TopLeft = t2;
      tinter.tint2TopRight = t2;
      tinter.tint2BottomLeft = t2;
      tinter.tint2BottomRight = t2;
      submitter.run(drawingContext, obj, parentMatrix, tile, texturer, transformer, tinter);
    }
  };
  return true;
}
