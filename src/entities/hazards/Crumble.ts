import Phaser from 'phaser';
import { GAMEPLAY } from '../../config/gameplay';
import { uploadAtlas } from '../../systems/pixelArt';
import { CrumbleMotor, type CrumbleState } from './CrumbleMotor';
import { breakColumn, chipArc, CRACK_LEVELS, CRUMBLE_LOOKS, paintChips, paintCrumbleBranch, splitCrumbleBranch, type CrumbleLook } from './crumblePaint';

const CFG = GAMEPLAY.jungle;
const ART = CFG.branchArt;
const BRANCH_COLOR = 0x7a5a3a;
const CRACK_COLOR = 0xc9a67a;

/**
 * S128: la rama dibujada (selva; S129, también la montaña y la ciudad). `biome`: qué aspecto (`CRUMBLE_LOOKS`).
 * `flashes`: con «Destellos» apagado no saltan astillas.
 */
export interface CrumbleArt {
  biome: string;
  flashes: () => boolean;
}

/** Una textura por bioma y ancho de rama: el cuerpo en cada tanda de grietas, las dos mitades y las astillas. */
function branchTexture(scene: Phaser.Scene, width: number, biome: string, look: CrumbleLook): { key: string; rightX: number; chips: number } {
  const key = `crumble-${biome}-${width}`;
  const halves = splitCrumbleBranch(width, ART.rows, look);
  const chips = paintChips(look);
  uploadAtlas(scene, key, [
    ...Array.from({ length: CRACK_LEVELS }, (_, i) => ({ name: `crack${i}`, px: paintCrumbleBranch(width, ART.rows, i, true, look) })),
    { name: 'halfL', px: halves.left },
    { name: 'halfR', px: halves.right },
    ...chips.map((px, i) => ({ name: `chip${i}`, px })),
  ]);
  return { key, rightX: halves.rightX, chips: chips.length };
}

/** Lo que se ve de la rama dibujada: el cuerpo, las dos mitades que caen y un pool de astillas. */
interface ArtParts {
  body: Phaser.GameObjects.Image;
  halves: [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  /** Dónde va el centro de cada mitad al partirse (relativo a la esquina de la rama). */
  halfAt: [number, number];
  chips: Phaser.GameObjects.Image[];
  flashes: () => boolean;
  level: number;
}

// Rama que se quiebra (GDD §6.5): plataforma de un solo sentido que cruje y cae 0,6 s después de pisarla.
export class Crumble {
  readonly motor = new CrumbleMotor(CFG);
  /** El cuerpo de choque (en la selva, invisible: se ve el dibujo de `art`). */
  readonly branch: Phaser.GameObjects.Rectangle;
  private readonly body: Phaser.Physics.Arcade.StaticBody;
  private readonly topY: number;
  private readonly art?: ArtParts;
  private shakeMs = 0;

  constructor(
    scene: Phaser.Scene,
    readonly zone: Phaser.Geom.Rectangle,
    private readonly onChange?: (state: CrumbleState) => void,
    art?: CrumbleArt,
  ) {
    this.topY = zone.top;
    this.branch = scene.add.rectangle(zone.x, this.topY, zone.width, CFG.branchHeight, BRANCH_COLOR).setOrigin(0, 0).setDepth(2);
    scene.physics.add.existing(this.branch, true);
    this.body = this.branch.body as Phaser.Physics.Arcade.StaticBody;
    // Un solo sentido: solo sostiene desde arriba.
    this.body.checkCollision.down = false;
    this.body.checkCollision.left = false;
    this.body.checkCollision.right = false;
    if (art) this.art = this.makeArt(scene, art);
  }

  private makeArt(scene: Phaser.Scene, art: CrumbleArt): ArtParts {
    this.branch.setVisible(false);
    const tex = branchTexture(scene, this.zone.width, art.biome, CRUMBLE_LOOKS[art.biome] ?? CRUMBLE_LOOKS.selva);
    const body = scene.add.image(this.zone.x, this.topY, tex.key, 'crack0').setOrigin(0, 0).setDepth(2);
    const half = (frame: string) => scene.add.image(0, 0, tex.key, frame).setDepth(2).setVisible(false);
    const halves: [Phaser.GameObjects.Image, Phaser.GameObjects.Image] = [half('halfL'), half('halfR')];
    const chips = Array.from({ length: ART.chips }, (_, i) => half(`chip${i % tex.chips}`));
    return {
      body,
      halves,
      halfAt: [halves[0].width / 2, tex.rightX + halves[1].width / 2],
      chips,
      flashes: art.flashes,
      level: 0,
    };
  }

  /** ¿Kerana está parada encima? */
  isStoodOn(body: Phaser.Physics.Arcade.Body): boolean {
    if (!this.motor.solid || (!body.blocked.down && !body.touching.down)) return false;
    return Math.abs(body.bottom - this.topY) <= 2 && body.right > this.zone.left && body.left < this.zone.right;
  }

  update(deltaMs: number, stoodOn: boolean): void {
    const before = this.motor.state;
    const state = this.motor.step(deltaMs, stoodOn);
    if (state === 'cracking') {
      // Aviso: tiembla (y, dibujada, se le abren grietas a medida que se acerca el quiebre).
      this.shakeMs += deltaMs;
      const x = this.zone.x + Math.sin(this.shakeMs / 25) * CFG.crumbleShakePx;
      if (this.art) {
        this.art.body.x = x;
        this.showCracks();
      } else this.branch.x = x;
    }
    if (state === before) return;
    this.applyState(state);
    this.onChange?.(state);
  }

  reset(): void {
    this.motor.reset();
    this.applyState('solid');
  }

  /** La tanda de grietas según cuánto falta para el quiebre (solo cambia el cuadro al pasar de tanda). */
  private showCracks(): void {
    const art = this.art!;
    const progress = 1 - this.motor.msLeft / CFG.crumbleDelayMs;
    let level = 0;
    ART.crackSteps.forEach((step, i) => progress >= step && (level = i + 1));
    level = Math.min(level, CRACK_LEVELS - 1);
    if (level === art.level) return;
    art.level = level;
    art.body.setFrame(`crack${level}`);
  }

  private applyState(state: CrumbleState): void {
    this.shakeMs = 0;
    const scene = this.branch.scene;
    if (this.art) {
      this.applyArtState(scene, state);
      return;
    }
    scene.tweens.killTweensOf(this.branch);
    this.branch.x = this.zone.x;
    if (state === 'cracking') {
      this.branch.setFillStyle(CRACK_COLOR);
    } else if (state === 'fallen') {
      this.body.enable = false;
      // Solo cae el dibujo; el cuerpo estático queda desactivado en su lugar.
      scene.tweens.add({ targets: this.branch, y: this.topY + CFG.crumbleFallPx, alpha: 0, angle: 8, duration: 350, ease: 'Quad.easeIn' });
    } else {
      this.body.enable = true;
      this.branch.setFillStyle(BRANCH_COLOR).setAngle(0).setY(this.topY).setAlpha(0);
      scene.tweens.add({ targets: this.branch, alpha: 1, duration: 250 });
    }
  }

  private applyArtState(scene: Phaser.Scene, state: CrumbleState): void {
    const art = this.art!;
    scene.tweens.killTweensOf([art.body, ...art.halves, ...art.chips]);
    art.body.x = this.zone.x;
    if (state === 'cracking') {
      art.level = -1;
      this.showCracks();
      return;
    }
    if (state === 'fallen') {
      this.body.enable = false;
      art.body.setVisible(false);
      this.dropHalves(scene, art);
      if (art.flashes()) this.throwChips(scene, art);
      return;
    }
    // Vuelve como antes de S128: aparece en su lugar con un fundido.
    this.body.enable = true;
    for (const o of [...art.halves, ...art.chips]) o.setVisible(false);
    art.level = 0;
    art.body.setFrame('crack0').setVisible(true).setAlpha(0);
    scene.tweens.add({ targets: art.body, alpha: 1, duration: 250 });
  }

  /** Las dos mitades caen girando hacia afuera; el cuerpo estático queda desactivado en su lugar. */
  private dropHalves(scene: Phaser.Scene, art: ArtParts): void {
    art.halves.forEach((h, i) => {
      const side = i === 0 ? -1 : 1;
      h.setPosition(this.zone.x + art.halfAt[i], this.topY + h.height / 2).setAngle(0).setAlpha(1).setVisible(true);
      scene.tweens.add({
        targets: h,
        y: h.y + CFG.crumbleFallPx,
        x: h.x + side * ART.halfDriftPx,
        angle: side * ART.halfSpinDeg,
        alpha: 0,
        duration: ART.halfFallMs,
        ease: 'Quad.easeIn',
        onComplete: () => h.setVisible(false),
      });
    });
  }

  /** Astillas que saltan del quiebre (sin azar del juego: el reparto sale del índice). */
  private throwChips(scene: Phaser.Scene, art: ArtParts): void {
    const x0 = this.zone.x + breakColumn(this.zone.width);
    const n = art.chips.length;
    art.chips.forEach((c, i) => {
      const f = n > 1 ? i / (n - 1) : 0.5;
      const dx = (f - 0.5) * 2 * ART.chipSpreadPx;
      const fall = ART.chipFallPx * (0.7 + 0.3 * ((i * 7) % 5) / 4);
      c.setPosition(x0 + (i % 3) - 1, this.topY + 1 + (i % CFG.branchHeight)).setAngle(0).setAlpha(1).setVisible(true);
      scene.tweens.add({
        targets: c,
        x: { value: c.x + dx, ease: 'Sine.easeOut' },
        y: { value: c.y + fall, ease: chipArc },
        angle: (i % 2 === 0 ? 1 : -1) * (120 + 40 * i),
        alpha: { value: 0, ease: 'Quad.easeIn' },
        duration: ART.chipMs,
        onComplete: () => c.setVisible(false),
      });
    });
  }
}
