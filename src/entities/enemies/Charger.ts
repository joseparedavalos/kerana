import Phaser from 'phaser';
import { GAMEPLAY } from '../../config/gameplay';
import type { EnemyDef } from '../../data/enemies';
import { AudioManager } from '../../systems/AudioManager';
import { paintEyes } from '../../systems/glowPaint';
import { uploadAtlas } from '../../systems/pixelArt';
import { ChargerMotor } from './ChargerMotor';
import { EnemyBase } from './EnemyBase';

const EYE_DIM = 0.45;
/** S134: los ojos dibujados (`glowPaint.paintEyes`), a 2 píxeles por unidad: al acecho y en el aviso. */
const EYE_K = 2;

// Charger (GDD §5.2): detecta a Kerana, avisa y embiste en línea recta.
export class Charger extends EnemyBase {
  private readonly motor: ChargerMotor;
  /** Ojos brillantes (jagua hũ): tenues al acecho, encendidos en el aviso. */
  private readonly eyes?: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number, def: EnemyDef, facing: 1 | -1 = -1) {
    super(scene, x, y, def, facing);
    if (def.glowEyes) {
      const eyes = GAMEPLAY.sprites.enemies.jaguaHuEyes;
      const [w, h] = this.skin ? [eyes.width, eyes.height] : [6, 2];
      const key = `jagua_eyes_${w}x${h}`;
      uploadAtlas(scene, key, [
        { name: 'dim', px: paintEyes(w, h, 0) },
        { name: 'lit', px: paintEyes(w, h, 1) },
      ]);
      this.eyes = scene.add.image(x, y, key, 'dim').setScale(1 / EYE_K).setAlpha(EYE_DIM).setDepth(6);
      this.glowParts.push(this.eyes);
      this.once(Phaser.GameObjects.Events.DESTROY, () => this.eyes?.destroy());
    }
    this.motor = new ChargerMotor({
      detectRadius: def.detectRadius ?? 90,
      telegraphMs: def.telegraphMs ?? 400,
      chargeSpeed: def.chargeSpeed ?? 180,
      chargeMaxMs: def.chargeMaxMs ?? 2000,
      cooldownMs: def.cooldownMs ?? 600,
    });
  }

  updateBehavior(deltaMs: number, dx: number, dy: number): void {
    if (this.motor.state === 'charge' && (this.body.blocked.left || this.body.blocked.right)) {
      this.motor.stopCharge();
    }
    const sameFloor = Math.abs(dy) < this.def.height * 1.5;
    const distance = sameFloor ? Math.abs(dx) : Infinity;
    const dir: 1 | -1 = dx >= 0 ? 1 : -1;
    const before = this.motor.state;
    const out = this.motor.step(deltaMs, distance, dir);
    if (out.state === 'telegraph' && before !== 'telegraph' && this.def.warnSfx) AudioManager.play(this.def.warnSfx);
    if (out.vx !== 0) this.facing = out.vx > 0 ? 1 : -1;
    this.body.setVelocityX(out.vx);
    this.warning = out.state === 'telegraph';
    if (!this.flashing) {
      if (out.state === 'telegraph') this.setTint(0xf2eee3);
      else this.clearTint();
    }
    if (this.eyes) {
      // Con sprite, los ojos van sobre los del dibujo (GAMEPLAY.sprites.enemies.jaguaHuEyes).
      const eyes = GAMEPLAY.sprites.enemies.jaguaHuEyes;
      const forward = this.skin ? eyes.forward : this.def.width / 2 - 4;
      const rise = this.skin ? eyes.rise : this.def.height - 4;
      const alert = out.state === 'telegraph' || out.state === 'charge';
      this.eyes.setPosition(this.x + this.facing * forward, this.y - rise).setFlipX(this.facing < 0);
      this.eyes.setFrame(alert ? 'lit' : 'dim').setAlpha(alert ? 1 : EYE_DIM);
    }
  }

  override purify(): void {
    this.eyes?.setVisible(false);
    super.purify();
  }
}
