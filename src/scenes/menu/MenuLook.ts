import Phaser from 'phaser';
import { queueBackgrounds } from '../../assets/backgrounds';
import { FONT_FAMILY } from '../../config/fonts';
import { GAMEPLAY } from '../../config/gameplay';
import { addNightSky } from '../../systems/Backdrops';
import { uploadAtlas } from '../../systems/pixelArt';
import { RENDER_ZOOM, VIEW } from '../../systems/View';
import { paintMenuStar } from '../title/titlePaint';

// Pulido para Steam: Opciones, Créditos y Pausa con el mismo lenguaje que la portada (S105): el cielo de Yvága, la
// letra con contorno oscuro, el dorado para lo elegido y la estrellita que late al lado. Un solo lugar para el estilo.

const LOOK = GAMEPLAY.titleLook;
const MENU = LOOK.menu;
export const MENU_SKY_KEY = 'bg_yvaga_far';
export const MENU_ATLAS = 'menu_ui';
export const STAR_FRAMES = ['star_0', 'star_1'] as const;
const ATLAS = MENU_ATLAS;
/** Píxeles de textura por píxel del texto (con el zoom 2, nítido). */
const TEXT_RESOLUTION = 2;

export const MENU_COLORS = {
  ink: MENU.color,
  selected: MENU.selected,
  muted: '#CFE3F2',
  gold: 0xf2c14e,
  panel: 0x0b0818,
} as const;

const snap = (v: number): number => Math.round(v * RENDER_ZOOM) / RENDER_ZOOM;

/** En `preload`: el cielo de la portada, si todavía no está (se llega a Opciones desde un nivel con `?level=`). */
export function queueMenuSky(scene: Phaser.Scene): void {
  queueBackgrounds(scene, [MENU_SKY_KEY]);
}

/** Texto con el contorno del menú de la portada. */
export function menuText(scene: Phaser.Scene, x: number, y: number, text: string, size: number = MENU.fontPx, color: string = MENU.color): Phaser.GameObjects.Text {
  return scene.add.text(x, y, text, {
    fontFamily: FONT_FAMILY,
    fontSize: `${size}px`,
    color,
    stroke: MENU.stroke,
    strokeThickness: size >= 12 ? MENU.strokePx : 2,
    resolution: TEXT_RESOLUTION,
  });
}

/** Fondo de pantalla entera: el cielo de Yvága más oscuro, para que se lea el texto. */
export function addMenuBackdrop(scene: Phaser.Scene, dim = 0.5): void {
  const { width, height } = VIEW;
  if (scene.textures.exists(MENU_SKY_KEY)) scene.add.image(0, 0, MENU_SKY_KEY).setOrigin(0).setDisplaySize(width, height).setDepth(-10);
  else for (const part of addNightSky(scene, width, height)) (part as unknown as Phaser.GameObjects.Components.Depth).setDepth(-10);
  scene.add.rectangle(0, 0, width, height, 0x070614, dim).setOrigin(0).setDepth(-9);
  scene.add
    .graphics()
    .fillGradientStyle(LOOK.vignetteColor, LOOK.vignetteColor, LOOK.vignetteColor, LOOK.vignetteColor, 0, 0, LOOK.vignetteAlpha, LOOK.vignetteAlpha)
    .fillRect(0, LOOK.vignetteTop, width, height - LOOK.vignetteTop)
    .setDepth(-8);
}

/** Panel oscuro con borde dorado fino y un rombo en cada esquina. (cx, cy) es el centro. */
export function addMenuPanel(scene: Phaser.Scene, cx: number, cy: number, w: number, h: number, alpha = 0.62): Phaser.GameObjects.Graphics {
  const x = Math.round(cx - w / 2);
  const y = Math.round(cy - h / 2);
  const g = scene.add.graphics().setDepth(-5);
  g.fillStyle(MENU_COLORS.panel, alpha).fillRect(x, y, w, h);
  g.lineStyle(1, MENU_COLORS.gold, 0.55).strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.lineStyle(1, MENU_COLORS.gold, 0.18).strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);
  g.fillStyle(MENU_COLORS.gold, 0.85);
  for (const [px, py] of [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ]) {
    g.fillTriangle(px - 3, py, px, py - 3, px + 3, py);
    g.fillTriangle(px - 3, py, px, py + 3, px + 3, py);
  }
  return g;
}

/** Título de la pantalla en dorado, con una línea fina y un rombo debajo (eco del ñandutí de la portada). */
export function addMenuHeading(scene: Phaser.Scene, cx: number, y: number, text: string, size = 16): Phaser.GameObjects.Text {
  const label = menuText(scene, cx, y, text, size, MENU.selected).setOrigin(0.5);
  const lineY = Math.round(y + size * 0.75 + 3);
  const half = Math.max(48, Math.round(label.width / 2) + 22);
  const g = scene.add.graphics();
  g.fillStyle(MENU_COLORS.gold, 0.5).fillRect(cx - half, lineY, half - 5, 1).fillRect(cx + 5, lineY, half - 5, 1);
  g.fillStyle(MENU_COLORS.gold, 0.9).fillTriangle(cx - 3, lineY + 0.5, cx, lineY - 2.5, cx + 3, lineY + 0.5).fillTriangle(cx - 3, lineY + 0.5, cx, lineY + 3.5, cx + 3, lineY + 0.5);
  return label;
}

/** Las dos estrellitas de la portada (chica y grande) en un atlas, para el marcador y el mapa. */
export function ensureMenuAtlas(scene: Phaser.Scene): void {
  uploadAtlas(scene, ATLAS, [
    { name: STAR_FRAMES[0], px: paintMenuStar(MENU.starArms[0]) },
    { name: STAR_FRAMES[1], px: paintMenuStar(MENU.starArms[1]) },
  ]);
}

/** La estrellita que late al lado de lo elegido, como en la portada. */
export class MenuMarker {
  private readonly star: Phaser.GameObjects.Image;
  private target: Phaser.GameObjects.Text | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    ensureMenuAtlas(scene);
    this.star = scene.add.image(0, 0, ATLAS, STAR_FRAMES[1]).setDepth(6).setVisible(false);
  }

  mark(text: Phaser.GameObjects.Text | null): void {
    this.target = text && text.text ? text : null;
    this.update();
  }

  update(): void {
    const text = this.target;
    if (!text || !text.visible) {
      this.star.setVisible(false);
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin((2 * Math.PI * this.scene.time.now) / MENU.pulseMs);
    const left = text.x - text.displayWidth * text.originX;
    this.star
      .setFrame(STAR_FRAMES[pulse > 0.55 ? 1 : 0])
      .setPosition(snap(left - MENU.starGap - 2), snap(text.y - text.displayHeight * (text.originY - 0.5)))
      .setAlpha(0.8 + 0.2 * pulse)
      .setVisible(true);
  }
}
