import Phaser from 'phaser';
import { GAMEPLAY } from '../config/gameplay';
import { uploadAtlas } from '../systems/pixelArt';
import { cutLiana, paintLeafChips, paintLiana, type LianaSize } from './lianaPaint';

const CFG = GAMEPLAY.breakable;

/**
 * Clases de rompible (S22). Cada una se ve distinta del terreno y de la otra, sin cartel:
 * - `rock`: roca agrietada ("B"), pide el tajo cargado. Piedra gris azulada con grietas que laten con la luz del tajo.
 *   S110: en un bioma con la luz de las grietas en su hoja de detalle (l2), la casilla del tileset (barro seco agrietado)
 *   y la luz que late por sus grietas.
 * - `brittle`: bloque frágil ("%"), cede al tajo normal. Fardo de totora seca: paja clara con hebras y atadura.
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
/** Número fijo por tile (para que las grietas no cambien entre partidas). */
const hash = (x: number, y: number): number => ((x * 73856093) ^ (y * 19349663)) >>> 0;

/**
 * S110: la roca dibujada con el tileset del bioma (l2: barro seco agrietado, casilla 22). `glowAt(x, y)` da, para el
 * tile de la esquina (x, y) en px, la textura y el cuadro con la luz de sus grietas, o null.
 */
export interface TileRockLook {
  glowAt(x: number, y: number): { key: string; frame: string } | null;
}

/**
 * Dibuja un bloque de rompibles de una misma clase (todas sus cajas, en px) y devuelve lo creado,
 * para borrarlo al romperse. Los bordes se marcan solo hacia afuera del bloque.
 */
export function drawBreakables(
  scene: Phaser.Scene,
  kind: BreakableKind,
  zones: readonly Phaser.Geom.Rectangle[],
  tileRock: TileRockLook | null = null,
): Phaser.GameObjects.GameObject[] {
  if (kind === 'liana') return zones.map((z) => drawLiana(scene, z));
  // Tiles del bloque, para saber qué bordes dan afuera.
  const tiles = new Set<string>();
  const cells: [number, number][] = [];
  for (const z of zones) {
    for (let y = z.top; y < z.bottom; y += T) {
      for (let x = z.left; x < z.right; x += T) {
        tiles.add(`${x},${y}`);
        cells.push([x, y]);
      }
    }
  }
  const open = (x: number, y: number): boolean => !tiles.has(`${x},${y}`);
  const base = scene.add.graphics().setDepth(1);
  if (kind === 'brittle') {
    for (const [x, y] of cells) drawBrittleTile(base, x, y, open);
    return [base];
  }
  // S110: con el tileset, la roca es la casilla del mapa (el barro seco) y solo se dibuja la luz de sus grietas.
  const tiled = tileRock ? cells.map(([x, y]) => tileRock.glowAt(x, y)) : [];
  if (tileRock && tiled.every((g) => g !== null)) {
    base.destroy();
    const color = CFG.rockGlowColor;
    const glows = cells.map(([x, y], i) => scene.add.image(x, y, tiled[i]!.key, tiled[i]!.frame).setOrigin(0).setDepth(1.1).setTint(color));
    scene.tweens.add({
      targets: glows,
      alpha: { from: CFG.rockGlowAlphaMin, to: CFG.rockGlowAlphaMax },
      duration: CFG.rockGlowPulseMs,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    return glows;
  }
  const glow = scene.add.graphics().setDepth(1.1);
  for (const [x, y] of cells) drawRockTile(base, glow, x, y, open);
  scene.tweens.add({
    targets: glow,
    alpha: { from: CFG.rockGlowAlphaMin, to: CFG.rockGlowAlphaMax },
    duration: CFG.rockGlowPulseMs,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
  return [base, glow];
}

function drawRockTile(g: Phaser.GameObjects.Graphics, glow: Phaser.GameObjects.Graphics, x: number, y: number, open: (x: number, y: number) => boolean): void {
  g.fillStyle(CFG.rockColor).fillRect(x, y, T, T);
  // Luz arriba y a la izquierda, sombra abajo y a la derecha: solo en los bordes de afuera.
  g.fillStyle(CFG.rockEdgeColor);
  if (open(x, y - T)) g.fillRect(x, y, T, 2);
  if (open(x - T, y)) g.fillRect(x, y, 2, T);
  g.fillStyle(CFG.rockCrackColor, 0.55);
  if (open(x, y + T)) g.fillRect(x, y + T - 2, T, 2);
  if (open(x + T, y)) g.fillRect(x + T - 2, y, 2, T);
  // Grieta en zigzag de arriba abajo y una rama corta; la luz corre por adentro.
  const h = hash(x / T, y / T);
  const pts = [
    new Phaser.Math.Vector2(x + 4 + (h % 8), y),
    new Phaser.Math.Vector2(x + 3 + ((h >> 3) % 10), y + 6),
    new Phaser.Math.Vector2(x + 5 + ((h >> 6) % 7), y + 11),
    new Phaser.Math.Vector2(x + 4 + ((h >> 9) % 8), y + T),
  ];
  const branchFrom = pts[1 + ((h >> 12) % 2)];
  const branchTo = new Phaser.Math.Vector2(branchFrom.x + ((h >> 14) % 2 ? 5 : -5), branchFrom.y + 3);
  g.lineStyle(2, CFG.rockCrackColor).strokePoints(pts).lineBetween(branchFrom.x, branchFrom.y, branchTo.x, branchTo.y);
  glow.lineStyle(1, CFG.rockGlowColor).strokePoints(pts).lineBetween(branchFrom.x, branchFrom.y, branchTo.x, branchTo.y);
}

function drawBrittleTile(g: Phaser.GameObjects.Graphics, x: number, y: number, open: (x: number, y: number) => boolean): void {
  g.fillStyle(CFG.brittleColor).fillRect(x, y, T, T);
  // Hebras de paja levemente inclinadas.
  g.lineStyle(1, CFG.brittleStrandColor, 0.8);
  for (let k = 0; k < 4; k++) g.lineBetween(x + 2 + k * 4, y + 1, x + 4 + k * 4, y + T - 1);
  // Atadura clara por el medio, con nudos.
  g.fillStyle(CFG.brittleTieColor).fillRect(x, y + 7, T, 2);
  g.fillStyle(CFG.brittleStrandColor).fillRect(x + 7, y + 6, 2, 4);
  // Contorno oscuro hacia afuera del fardo.
  g.fillStyle(CFG.brittleStrandColor);
  if (open(x, y - T)) g.fillRect(x, y, T, 1);
  if (open(x, y + T)) g.fillRect(x, y + T - 1, T, 1);
  if (open(x - T, y)) g.fillRect(x, y, 1, T);
  if (open(x + T, y)) g.fillRect(x + T - 1, y, 1, T);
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
