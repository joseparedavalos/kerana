import Phaser from 'phaser';
import { GAMEPLAY } from '../config/gameplay';
import { hash, makePixels, put, smoothstep, uploadAtlas, type Pixels } from '../systems/pixelArt';
import { backingSource, breakableBacking, mostFrequentColor, type BackingStrip } from './breakableBacking';
import {
  blockShape,
  bodyEdgeColor,
  breakableLookFor,
  cutPieces,
  paintBale,
  paintRock,
  paintRockBits,
  paintStrawWisps,
  pieceLabels,
  type BlockShape,
  type PaintedBlock,
} from './breakablePaint';
import { cutLiana, paintLeafChips, paintLiana, type LianaSize } from './lianaPaint';

const CFG = GAMEPLAY.breakable;

/**
 * Clases de rompible (S22). Cada una se ve distinta del terreno y de la otra, sin cartel:
 * - `rock`: roca agrietada ("B"), pide el tajo cargado. S133: la piedra del bioma partida en facetas, con grietas hondas
 *   y la luz dorada del tajo cargado latiendo adentro (`breakablePaint.ts`). S110: en un bioma con la luz de las grietas
 *   en su hoja de detalle (l2, l4 y l5), la casilla del tileset y la luz que late por sus grietas.
 * - `brittle`: bloque frágil ("%"), cede al tajo normal. S133: un fardo de paja atado con cuerdas, con briznas sueltas,
 *   las puntas abiertas al aire y la sombra al pie; el tono de la paja, del bioma.
 * - `liana`: cortina de liana (rect con `kind=liana`), cede al tajo normal. S129: una liana colgante en pixel art
 *   (`lianaPaint.ts`), con raíces en el techo, tallos trenzados, nudos y hojas; al cortarla el resto cae (`dropLiana`).
 */
export type BreakableKind = 'rock' | 'brittle' | 'liana';

export function parseBreakableKind(raw: unknown): BreakableKind {
  return raw === 'liana' || raw === 'brittle' ? raw : 'rock';
}

/** Lo que pide cada clase: la roca solo cede al tajo cargado (o a su onda). */
export function needsChargedSlash(kind: BreakableKind): boolean {
  return kind === 'rock';
}

const T = 16;
const ART = CFG.art;

/**
 * S110: la roca dibujada con el tileset del bioma (l2: barro seco agrietado, casilla 22). `glowAt(x, y)` da, para el
 * tile de la esquina (x, y) en px, la textura y el cuadro con la luz de sus grietas, o null.
 */
export interface TileRockLook {
  glowAt(x: number, y: number): { key: string; frame: string } | null;
}

/**
 * S130: lo que necesita el respaldo del bloque (la banda al pie, `breakableBacking.ts`): qué casilla vecina es suelo
 * (px de su esquina; los rompibles no cuentan) y, para la roca dibujada con el tileset (l2), de qué textura y lugar sale
 * la casilla del mapa en (x, y). S133: `filledAt`, si hay suelo en la casilla (los rompibles cuentan): el dibujo del
 * bloque marca sus bordes y suelta sus puntas solo donde da al aire.
 */
export interface BreakableBackingSource {
  solidAt(x: number, y: number): boolean;
  filledAt?(x: number, y: number): boolean;
  tileArtAt?(x: number, y: number): { key: string; x: number; y: number } | null;
}

/** S133: con qué se dibuja: el bioma (la paleta), un prefijo para las texturas, «Destellos» y la luz propia (l7). */
export interface BreakableArtOptions {
  biome: string;
  keyPrefix: string;
  flashes: () => boolean;
  /** Lo que brilla con luz propia (la luz de las grietas): en l7, `Darkness.glow`. */
  selfLit?: (obj: Phaser.GameObjects.GameObject) => void;
}

/** El dibujo de un bloque: lo que se borra al romperse y cómo se rompe (los pedazos que vuelan). */
export interface BreakableDrawing {
  objects: Phaser.GameObjects.GameObject[];
  shatter(flashes: boolean): void;
}

const NO_ART: BreakableArtOptions = { biome: '', keyPrefix: 'brk', flashes: () => true };

/**
 * Dibuja un bloque de rompibles de una misma clase (todas sus cajas, en px). Los bordes se marcan solo hacia afuera del
 * bloque. S130: con `backing`, además el respaldo detrás de las vecinas sólidas (se borra con el bloque). S133: el fardo
 * y la roca, en pixel art del bioma (`breakablePaint.ts`), pintados de una vez por bloque, y al romperse, sus pedazos.
 */
export function drawBreakables(
  scene: Phaser.Scene,
  kind: BreakableKind,
  zones: readonly Phaser.Geom.Rectangle[],
  tileRock: TileRockLook | null = null,
  backing: BreakableBackingSource | null = null,
  opts: BreakableArtOptions = NO_ART,
): BreakableDrawing {
  if (kind === 'liana') return { objects: zones.map((z) => drawLiana(scene, z)), shatter: () => undefined };
  const cells: [number, number][] = [];
  for (const z of zones) for (let y = z.top; y < z.bottom; y += T) for (let x = z.left; x < z.right; x += T) cells.push([x, y]);
  const x0 = Math.min(...cells.map(([x]) => x));
  const y0 = Math.min(...cells.map(([, y]) => y));
  const rel = cells.map(([x, y]) => [(x - x0) / T, (y - y0) / T] as [number, number]);
  const filled = (c: number, r: number): boolean => {
    const x = x0 + c * T;
    const y = y0 + r * T;
    return backing?.filledAt ? backing.filledAt(x, y) : (backing?.solidAt(x, y) ?? false);
  };
  const shape = blockShape(rel, filled);
  const strips = backing ? breakableBacking(cells, backing.solidAt, T, CFG.backing.px) : [];
  const key = `${opts.keyPrefix}-${kind}-${x0 / T}-${y0 / T}`;
  const look = breakableLookFor(opts.biome);
  const seed = ((x0 / T) * 7 + (y0 / T) * 13) % 997;

  // S110: con el tileset, la roca es la casilla del mapa (el barro seco) y solo se dibuja la luz de sus grietas.
  const tiled = kind === 'rock' && tileRock ? cells.map(([x, y]) => tileRock.glowAt(x, y)) : [];
  if (kind === 'rock' && tileRock && tiled.every((g) => g !== null)) {
    const back = backing?.tileArtAt ? drawBackingTiles(scene, strips, backing.tileArtAt) : [];
    const glows = cells.map(([x, y], i) => scene.add.image(x, y, tiled[i]!.key, tiled[i]!.frame).setOrigin(0).setDepth(1.1).setTint(CFG.rockGlowColor));
    for (const g of glows) opts.selfLit?.(g);
    pulse(scene, glows, opts.flashes);
    // Los pedazos salen de la casilla del mapa misma.
    const art = backing?.tileArtAt ? tileBlockPixels(scene, shape, x0, y0, backing.tileArtAt) : null;
    const pieces = art ? uploadPieces(scene, key, art, null, paintRockBits(look.rock)) : null;
    return { objects: [...glows, ...back], shatter: (fl) => pieces && throwPieces(scene, pieces, x0, y0, shape, 'rock', fl) };
  }

  const block = kind === 'brittle'
    ? paintBale(shape, look.bale, seed, ART.marginPx, ART.cordGapPx, ART.pieceCellPx.brittle)
    : paintRock(shape, look.rock, seed, ART.marginPx, ART.pieceCellPx.rock);
  const edge = kind === 'brittle' ? look.bale.outline : look.rock.outline;
  const bits = kind === 'brittle' ? paintStrawWisps(look.bale) : paintRockBits(look.rock);
  const pieces = uploadPieces(scene, key, block, edge, bits);
  const M = block.margin;
  const body = scene.add.image(x0 - M, y0 - M, key, 'body').setOrigin(0).setDepth(1);
  const objects: Phaser.GameObjects.GameObject[] = [body];
  if (block.glow) {
    const glow = scene.add.image(x0 - M, y0 - M, key, 'glow').setOrigin(0).setDepth(1.1);
    opts.selfLit?.(glow);
    pulse(scene, [glow], opts.flashes);
    objects.push(glow);
  }
  objects.push(...drawBackingFill(scene, strips, block, x0, y0, edge));
  return { objects, shatter: (fl) => throwPieces(scene, pieces, x0, y0, shape, kind, fl) };
}

/** La luz de las grietas late; con «Destellos» apagado queda quieta (se mira en cada cuadro: se puede cambiar jugando). */
function pulse(scene: Phaser.Scene, targets: Phaser.GameObjects.Image[], flashes: () => boolean): void {
  scene.tweens.add({
    targets,
    alpha: { from: CFG.rockGlowAlphaMin, to: CFG.rockGlowAlphaMax },
    duration: CFG.rockGlowPulseMs,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
    onUpdate: () => {
      if (!flashes()) for (const t of targets) t.setAlpha(ART.glowSteadyAlpha);
    },
  });
}

/** Lo que se sube de un bloque para romperlo: la textura, cada pedazo (cuadro y lugar en el cuerpo) y los sueltos. */
interface BlockPieces {
  key: string;
  margin: number;
  pieces: { frame: string; x: number; y: number; w: number; h: number }[];
  bits: number;
}

/**
 * Sube en una textura el cuerpo (y la luz) del bloque, sus pedazos y los sueltos de «Destellos». `edge`: el canto de los
 * pedazos (null: el de la casilla del tileset, que no tiene contorno propio).
 */
function uploadPieces(scene: Phaser.Scene, key: string, block: PaintedBlock, edge: number | null, bits: Pixels[]): BlockPieces {
  // Los pedazos ya vienen en `labels`: las matas del fardo, las facetas de la roca, la grilla de la casilla del tileset.
  const cut = cutPieces(block.body, block.labels, edge ?? 0x000000);
  uploadAtlas(scene, key, [
    { name: 'body', px: block.body },
    ...(block.glow ? [{ name: 'glow', px: block.glow }] : []),
    ...cut.map((p, i) => ({ name: `p${i}`, px: p.px })),
    ...bits.map((px, i) => ({ name: `b${i}`, px })),
  ]);
  return {
    key,
    margin: block.margin,
    pieces: cut.map((p, i) => ({ frame: `p${i}`, x: p.x, y: p.y, w: p.px.width, h: p.px.height })),
    bits: bits.length,
  };
}

/**
 * La roca del tileset (l2, l4, l5) como píxeles: cada casilla del bloque copiada de su textura (la fuente se lee una
 * sola vez por textura), para cortar los pedazos del mismo dibujo.
 */
function tileBlockPixels(
  scene: Phaser.Scene,
  shape: BlockShape,
  x0: number,
  y0: number,
  tileArtAt: (x: number, y: number) => { key: string; x: number; y: number } | null,
): PaintedBlock | null {
  const M = 0;
  const body = makePixels(shape.cols * T, shape.rows * T);
  for (let r = 0; r < shape.rows; r++)
    for (let c = 0; c < shape.cols; c++) {
      if (shape.at(c, r) !== 'block') continue;
      const art = tileArtAt(x0 + c * T, y0 + r * T);
      const src = art ? sourcePixels(scene, art.key) : null;
      if (!art || !src) return null;
      for (let y = 0; y < T; y++)
        for (let x = 0; x < T; x++) {
          const sx = art.x + x;
          const sy = art.y + y;
          if (sx >= src.width || sy >= src.height) continue;
          const i = (sy * src.width + sx) * 4;
          if (src.data[i + 3] === 0) continue;
          put(body, c * T + x, r * T + y, (src.data[i] << 16) | (src.data[i + 1] << 8) | src.data[i + 2], src.data[i + 3]);
        }
    }
  const raw = pieceLabels(body.width, body.height, ART.pieceCellPx.rock, x0 + y0, 6);
  const labels = new Int16Array(raw.length);
  for (let i = 0; i < raw.length; i++) labels[i] = body.data[i * 4 + 3] > 0 ? raw[i] : -1;
  return { margin: M, body, glow: null, labels };
}

const SOURCES = new Map<string, Pixels | null>();
/** Los píxeles de la imagen fuente de una textura (una sola lectura por textura). */
function sourcePixels(scene: Phaser.Scene, key: string): Pixels | null {
  if (SOURCES.has(key)) return SOURCES.get(key)!;
  let px: Pixels | null = null;
  const img = scene.textures.exists(key) ? (scene.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement) : null;
  if (img && img.width > 0 && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height).data;
      px = { width: img.width, height: img.height, data: new Uint8ClampedArray(data) };
    }
  }
  SOURCES.set(key, px);
  return px;
}

/**
 * Rompe el bloque: cada pedazo salta desde su lugar hacia afuera y arriba, gira, cae, se asienta en el piso del bloque
 * (si lo tiene) y se apaga. Con «Destellos», además los sueltos: briznas que caen meciéndose (fardo) o chispas de la luz
 * y granos (roca). Una sola animación mueve todo (sin objetos nuevos en cada cuadro); al terminar se borra.
 */
function throwPieces(scene: Phaser.Scene, set: BlockPieces, x0: number, y0: number, shape: BlockShape, kind: BreakableKind, flashes: boolean): void {
  const S = ART.shatter;
  const M = set.margin;
  const W = shape.cols * T;
  const H = shape.rows * T;
  const cx = x0 + W / 2;
  const cy = y0 + H / 2;
  // El piso: el borde de abajo del bloque, si abajo hay suelo en la mayor parte.
  let under = 0;
  for (let c = 0; c < shape.cols; c++) if (shape.at(c, shape.rows) === 'solid') under++;
  const floor = under * 2 >= shape.cols ? y0 + H : null;
  const imgs: Phaser.GameObjects.Image[] = [];
  const motion: number[] = []; // por objeto: x, y, vx, vy, giro, gravedad, vida (ms), meneo, mitad del alto
  set.pieces.forEach((p, i) => {
    const px = x0 - M + p.x + p.w / 2;
    const py = y0 - M + p.y + p.h / 2;
    const fx = (px - cx) / Math.max(8, W / 2);
    const fy = (cy - py) / Math.max(8, H / 2);
    const j = hash(i, x0 + y0);
    imgs.push(scene.add.image(px, py, set.key, p.frame).setDepth(ART.depth));
    motion.push(px, py, fx * S.spreadPx * (0.6 + 0.6 * j) + (j - 0.5) * 30, -S.liftPx * (0.45 + 0.35 * (fy + 1) / 2 + 0.3 * hash(j, i)), (j - 0.5) * 2 * S.spinDeg, S.gravity, S.ms * (0.8 + 0.4 * hash(i, 3)), 0, p.h / 2);
  });
  if (flashes && set.bits > 0) {
    const cells = Math.max(1, Math.round((W * H) / (T * T)));
    if (kind === 'brittle') {
      const w = ART.wisps;
      const n = Math.min(w.max, w.perTile * cells);
      for (let i = 0; i < n; i++) {
        const x = x0 + hash(i, 41 + x0) * W;
        const y = y0 + hash(i, 42 + y0) * H;
        imgs.push(scene.add.image(x, y, set.key, `b${i % set.bits}`).setDepth(ART.depth));
        motion.push(x, y, (hash(i, 43) - 0.5) * 2 * w.spreadPx, -w.fallPx * 0.6, (hash(i, 44) - 0.5) * 300, (w.fallPx * 2.4 * 1e6) / (w.ms * w.ms), w.ms * (0.7 + 0.3 * hash(i, 45)), w.swayPx, 0);
      }
    } else {
      const sp = ART.sparks;
      const n = Math.min(sp.max, sp.perTile * cells);
      for (let i = 0; i < n; i++) {
        const x = x0 + (0.2 + 0.6 * hash(i, 51 + x0)) * W;
        const y = y0 + (0.2 + 0.6 * hash(i, 52 + y0)) * H;
        const a = hash(i, 53) * Math.PI * 2;
        const v = sp.spreadPx * (0.5 + 0.5 * hash(i, 54));
        // Dos de cada tres, chispas (no caen casi); el resto, granos de piedra.
        const grit = i % 3 === 2;
        imgs.push(scene.add.image(x, y, set.key, `b${grit ? 2 : i % 2}`).setDepth(ART.depth + 0.1));
        motion.push(x, y, Math.cos(a) * v, Math.sin(a) * v - sp.liftPx, 0, grit ? S.gravity : sp.gravity, sp.ms * (0.7 + 0.5 * hash(i, 55)), 0, grit ? 1 : 0);
      }
    }
  }
  const count = imgs.length;
  if (count === 0) return;
  const total = Math.max(...motion.filter((_, k) => k % 9 === 6));
  const state = { t: 0 };
  scene.tweens.add({
    targets: state,
    t: total,
    duration: total,
    onUpdate: () => {
      for (let i = 0; i < count; i++) {
        const k = i * 9;
        const life = motion[k + 6];
        const img = imgs[i];
        if (state.t >= life) {
          img.setVisible(false);
          continue;
        }
        const s = state.t / 1000;
        const vx = motion[k + 2];
        const vy = motion[k + 3];
        const g = motion[k + 5];
        let x = motion[k] + vx * s;
        let y = motion[k + 1] + vy * s + 0.5 * g * s * s;
        let spin = motion[k + 4] * s;
        const half = motion[k + 8];
        if (floor !== null && half > 0 && y > floor - half) {
          // Se asienta: el tiempo en que tocó el piso, y desde ahí se desliza un poco y deja de girar.
          const d = floor - half - motion[k + 1];
          const tl = d > 0 || vy < 0 ? (-vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * d))) / g : 0;
          x = motion[k] + vx * tl + vx * S.slide * (s - tl);
          y = floor - half;
          spin = motion[k + 4] * tl;
        }
        if (motion[k + 7] > 0) x += Math.sin(s * 9 + i) * motion[k + 7];
        img.setPosition(x, y).setAngle(spin).setAlpha(1 - smoothstep(S.fadeFrom, 1, state.t / life));
      }
    },
    onComplete: () => {
      for (const img of imgs) img.destroy();
    },
  });
}

/**
 * S130: el respaldo de un bloque dibujado por código: cada franja, del color que más se repite en el borde del dibujo
 * que da a la vecina (S133: la paja o la piedra del dibujo nuevo), detrás del suelo.
 */
function drawBackingFill(scene: Phaser.Scene, strips: readonly BackingStrip[], block: PaintedBlock, x0: number, y0: number, outline: number): Phaser.GameObjects.GameObject[] {
  if (strips.length === 0) return [];
  const g = scene.add.graphics().setDepth(CFG.backing.depth);
  for (const s of strips) {
    const color = bodyEdgeColor(block, (s.cellX - x0) / T, (s.cellY - y0) / T, s.side, CFG.backing.px, outline);
    if (color !== null) g.fillStyle(color).fillRect(s.x, s.y, s.width, s.height);
  }
  return [g];
}

/**
 * S130: el respaldo de la roca del tileset (l2): cada franja, del color más frecuente de las filas de la casilla del
 * bloque que dan a la vecina (el barro de base; las grietas y sus labios claros, repetidos entre las puntas del pasto,
 * se leían como ruido).
 */
function drawBackingTiles(
  scene: Phaser.Scene,
  strips: readonly BackingStrip[],
  tileArtAt: (x: number, y: number) => { key: string; x: number; y: number } | null,
): Phaser.GameObjects.GameObject[] {
  if (strips.length === 0) return [];
  const g = scene.add.graphics().setDepth(CFG.backing.depth);
  for (const s of strips) {
    const art = tileArtAt(s.cellX, s.cellY);
    if (!art) continue;
    const src = backingSource(s.side, T, s.side === 'above' || s.side === 'below' ? s.height : s.width);
    const colors: number[] = [];
    for (let y = 0; y < src.height; y++)
      for (let x = 0; x < src.width; x++) {
        // `__BASE`: la textura entera (la de l2 tiene cuadros con nombre, y sin esto `getPixel` lee el primero).
        const c = scene.textures.getPixel(art.x + src.x + x, art.y + src.y + y, art.key, '__BASE');
        if (c && c.alpha === 255) colors.push(c.color);
      }
    const color = mostFrequentColor(colors);
    if (color !== null) g.fillStyle(color).fillRect(s.x, s.y, s.width, s.height);
  }
  return [g];
}

const LIANA = CFG.lianaArt;
const lianaSize = (z: Phaser.Geom.Rectangle): LianaSize => ({ width: z.width, height: z.height, rootRows: LIANA.rootRows, cutAt: LIANA.cutAt });

/** Una textura por tamaño de liana: entera, el muñón, el pedazo que cae y las hojas sueltas. */
function lianaTexture(scene: Phaser.Scene, z: Phaser.Geom.Rectangle): { key: string; pieceY: number } {
  const size = lianaSize(z);
  const key = `liana-${z.width}x${z.height}`;
  const cut = cutLiana(size);
  uploadAtlas(scene, key, [
    { name: 'whole', px: paintLiana(size) },
    { name: 'stub', px: cut.stub },
    { name: 'piece', px: cut.piece },
    ...paintLeafChips().map((px, i) => ({ name: `leaf${i}`, px })),
  ]);
  return { key, pieceY: cut.pieceY };
}

/** Liana: el cuerpo de choque lo crea la escena (invisible); acá va el dibujo, con las raíces dentro del techo. */
function drawLiana(scene: Phaser.Scene, z: Phaser.Geom.Rectangle): Phaser.GameObjects.Image {
  const { key } = lianaTexture(scene, z);
  return scene.add.image(z.x, z.y - LIANA.rootRows, key, 'whole').setOrigin(0, 0).setDepth(3.1);
}

/**
 * S129: la liana cortada. Queda el muñón colgando del techo y el resto cae girando y se apaga; con «Destellos», además
 * se sueltan unas hojas (sin azar del juego: el reparto sale del índice). Lo que cae se borra solo al terminar.
 */
export function dropLiana(scene: Phaser.Scene, z: Phaser.Geom.Rectangle, flashes: boolean): void {
  const { key, pieceY } = lianaTexture(scene, z);
  const top = z.y - LIANA.rootRows;
  scene.add.image(z.x, top, key, 'stub').setOrigin(0, 0).setDepth(3.1);
  // El pedazo gira alrededor de su punta de arriba (el corte), como algo que se suelta colgando.
  const piece = scene.add.image(z.centerX, top + pieceY, key, 'piece').setOrigin(0.5, 0).setDepth(3.1);
  scene.tweens.add({
    targets: piece,
    y: piece.y + LIANA.fallPx,
    angle: LIANA.spinDeg,
    alpha: 0,
    duration: LIANA.fallMs,
    ease: 'Quad.easeIn',
    onComplete: () => piece.destroy(),
  });
  if (!flashes) return;
  const n = LIANA.leaves;
  for (let i = 0; i < n; i++) {
    const f = n > 1 ? i / (n - 1) : 0.5;
    const leaf = scene.add
      .image(z.centerX + (i % 3) - 1, top + pieceY + 4 + ((i * 7) % 20), key, `leaf${i % 2}`)
      .setDepth(3.1);
    scene.tweens.add({
      targets: leaf,
      x: { value: leaf.x + (f - 0.5) * 2 * LIANA.leafSpreadPx, ease: 'Sine.easeInOut' },
      y: { value: leaf.y + LIANA.leafFallPx * (0.7 + 0.3 * (((i * 3) % 4) / 3)), ease: 'Sine.easeIn' },
      angle: (i % 2 ? 1 : -1) * (90 + 30 * i),
      alpha: { value: 0, ease: 'Quad.easeIn' },
      duration: LIANA.leafMs,
      onComplete: () => leaf.destroy(),
    });
  }
}
