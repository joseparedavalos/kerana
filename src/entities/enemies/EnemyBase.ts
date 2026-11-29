import Phaser from 'phaser';
import { GAMEPLAY } from '../../config/gameplay';
import { ENEMY_SPRITES } from '../../assets/manifest';
import type { EnemyDef } from '../../data/enemies';
import { takesDamage } from '../../systems/lightLogic';
import { hitDamage } from './hitLogic';
import { skinIfAvailable, type SkinOptions, type SpriteSkin } from '../../systems/SpriteSkin';
import { colorForKey } from '../../utils/placeholder';
import { ensureSoftGlow } from '../../utils/softGlow';

const FLASH_MS = 60;
const TILE = 16;
const LOOK = GAMEPLAY.sprites.enemies;
/** Hojas posibles de un enemigo (una por enemigo); walk y run muestran el cuadro 0 si está quieto. */
const SHEETS = ['walk', 'run', 'idle', 'hang'] as const;

/** Encuadre del sprite según el enemigo (S13c): anclado arriba, recortado en el agua o en la rama, aleteo. */
function skinOptions(enemy: EnemyBase, sheet: (typeof SHEETS)[number]): SkinOptions {
  const def = enemy.def;
  const opts: SkinOptions = { anim: `${def.look ?? def.id}_${sheet}`, sourceFacesRight: true, stillFrame: sheet === 'walk' || sheet === 'run' };
  // Colgante (mbói en N5): el lazo de la cola en el dibujo de la rama (no en el borde del tile) y la cabeza abajo.
  if (def.hangs) return { ...opts, origin: [0.5, 0], offset: [0, -def.height], clipAboveY: () => enemy.spawnY - TILE - LOOK.mboiHangLipPx };
  // Jakare: lo que queda bajo la superficie del agua no se ve.
  if (def.archetype === 'lurker') return { ...opts, clipBelowY: () => enemy.spawnY };
  // Yaguareté avá (S76): el dibujo lo elige el estado (idle, run o un cuadro de attack); quieto no se congela.
  if (def.pounces) return { ...opts, anim: `${def.look ?? def.id}_idle`, stillFrame: false };
  // Póra: la cabeza en la parte de arriba de la hitbox.
  if (def.needsLight) return { ...opts, origin: [0.5, 0], offset: [0, -def.height] };
  // Mbopi: aleteo por código (la hoja casi no mueve las alas), aplastando desde el centro.
  if (def.id === 'mbopi') {
    const flap = () => (Math.floor((enemy.scene.time.now / 1000) * LOOK.mbopiFlapFps) % 2 ? LOOK.mbopiSquashY : 1);
    return { ...opts, origin: [0.5, 0.5], offset: [0, -def.height / 2], scaleY: flap };
  }
  return opts;
}

/** Textura placeholder por arquetipo: rectángulo de color con espiral violeta (marca de Tau). */
function ensureEnemyTexture(scene: Phaser.Scene, def: EnemyDef): string {
  const key = `enemy_${def.id}`;
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.fillStyle(hslToHex(colorForKey(def.id)));
  g.fillRect(0, 0, def.width, def.height);
  g.fillStyle(0x6a2e8f, 0.8);
  g.fillCircle(def.width / 2, def.height / 3, Math.min(def.width, def.height) / 6);
  g.generateTexture(key, def.width, def.height);
  g.destroy();
  return key;
}

function hslToHex(hsl: string): number {
  const m = /hsl\((\d+),\s*(\d+)%,\s*(\d+)%\)/.exec(hsl);
  if (!m) return 0x808080;
  const h = Number(m[1]) / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const mm = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 1 / 6) [r, g, b] = [c, x, 0];
  else if (h < 2 / 6) [r, g, b] = [x, c, 0];
  else if (h < 3 / 6) [r, g, b] = [0, c, x];
  else if (h < 4 / 6) [r, g, b] = [0, x, c];
  else if (h < 5 / 6) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to255 = (v: number) => Math.round((v + mm) * 255);
  return (to255(r) << 16) | (to255(g) << 8) | to255(b);
}

// Enemigo común marcado por Tau: aguanta unos golpes y se purifica (GDD §4.1, §5.1).
export abstract class EnemyBase extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  readonly def: EnemyDef;
  hp: number;
  purified = false;
  facing: 1 | -1;
  /** Parpadeando en blanco tras un golpe: los arquetipos no deben tocar el tinte mientras dure. */
  flashing = false;
  /** Choca con el suelo y las plataformas (los voladores y los que viven en el agua, no). */
  collidesWithGround = true;
  readonly spawnX: number;
  readonly spawnY: number;
  /** Aviso al purificarse (la vaca embrujada deja una vaca tranquila en su lugar). */
  onPurified?: (enemy: EnemyBase) => void;
  /** Está iluminado (lo actualiza el nivel oscuro cada frame; fuera de N7 siempre es true). */
  lit = true;
  /** Partes que brillan con luz propia en la oscuridad (ojos del jagua hũ). */
  readonly glowParts: Phaser.GameObjects.GameObject[] = [];
  /** Sprite real (S13c) sobre el placeholder, si existe la hoja. */
  protected readonly skin?: SpriteSkin;
  /** En aviso (antes de embestir, picar, lanzar o saltar): con sprite, tiembla. */
  warning = false;

  constructor(scene: Phaser.Scene, x: number, y: number, def: EnemyDef, facing: 1 | -1 = -1) {
    super(scene, x, y, ensureEnemyTexture(scene, def));
    this.def = def;
    this.hp = def.hp;
    this.facing = facing;
    this.spawnX = x;
    this.spawnY = y;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setOrigin(0.5, 1);
    this.body.setSize(def.width, def.height);
    // Escala del dibujo y del cuerpo (el ñakurutu guasu); al purificarse se achica al tamaño común.
    if (def.scale) this.setScale(def.scale);
    const look = def.look ?? def.id;
    if (look in ENEMY_SPRITES) {
      const sheet = SHEETS.find((a) => scene.anims.exists(`${look}_${a}`));
      if (sheet) this.skin = skinIfAvailable(scene, this, look, skinOptions(this, sheet));
    }
  }

  /** Tocarlo daña a Kerana (el enjambre, solo mientras persigue). */
  get touchHurts(): boolean {
    return true;
  }

  /** Proyectiles propios que tocan a Kerana (frutas del Thrower); consume el que pega. */
  projectileHits(_rect: Phaser.Geom.Rectangle): boolean {
    return false;
  }

  /** Corazones que saca un proyectil propio que toca a Kerana (el rayo del Jaguarú saca 2, S117). */
  get projectileDamage(): number {
    return GAMEPLAY.damage.enemyContact;
  }

  /** El tajo corta proyectiles propios que toca (payé del payesero, S62); devuelve si cortó alguno. */
  cutProjectiles(_rect: Phaser.Geom.Rectangle): boolean {
    return false;
  }

  /** El póra solo recibe daño iluminado (GDD §5.3); los demás, siempre. */
  get vulnerable(): boolean {
    return takesDamage(this.def.needsLight === true, this.lit);
  }

  /**
   * Golpe del sable de Kerana: `dir` es hacia dónde sale despedido. En la oscuridad el sable atraviesa al póra. Los
   * fuertes tienen un tope por golpe (`def.maxHitDamage`, S123): el tajo cargado les quita lo mismo que el normal.
   */
  hit(damage: number, dir: 1 | -1): void {
    if (this.purified || !this.vulnerable) return;
    this.hp -= hitDamage(damage, this.def.maxHitDamage);
    this.flashing = true;
    this.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.body.setVelocityX(dir * GAMEPLAY.attack.knockback);
    this.scene.time.delayedCall(FLASH_MS, () => {
      this.flashing = false;
      if (!this.purified) this.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
    });
    if (this.hp <= 0) this.purify();
  }

  /** Se purifica en vez de morir: humo violeta y chispas doradas (GDD §4.1). */
  purify(): void {
    if (this.purified) return;
    this.purified = true;
    this.body.enable = false;
    this.onPurified?.(this);
    this.purifyEffect();
  }

  /** Lo que se ve al purificarse; el payesero, humano, tiene el suyo (S62). */
  protected purifyEffect(): void {
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      scale: 1.4,
      duration: 320,
      ease: 'Cubic.easeOut',
      onStart: () => this.setTint(0xf2c14e),
      onComplete: () => this.destroy(),
    });
  }

  /**
   * Purificar a un humano (GDD §4.1; S62, compartido desde S70 con Karaí Vosá): humo violeta que sube, destello cálido
   * y se desvanece. Sin chispas ni agrandarse: es una persona que queda libre. Valores en GAMEPLAY.payesero.purify.
   */
  protected humanPurifyEffect(): void {
    const p = GAMEPLAY.payesero.purify;
    const scene = this.scene;
    const w = this.def.width;
    const h = this.def.height;
    const depth = (this.skin?.sprite.depth ?? this.depth) + 1;
    // Humo: bocanadas de borde suave (un círculo lleno se lee como burbujas).
    const smoke = ensureSoftGlow(scene, p.softSize, p.smokeColor);
    for (let i = 0; i < p.smokeCount; i++) {
      const puff = scene.add
        .image(this.x + Phaser.Math.FloatBetween(-w / 2, w / 2), this.y - Phaser.Math.FloatBetween(h * 0.1, h * 0.9), smoke)
        .setDisplaySize(p.smokeSize, p.smokeSize)
        .setAlpha(p.smokeAlpha)
        .setDepth(depth);
      scene.tweens.add({
        targets: puff,
        y: puff.y - p.smokeRise * Phaser.Math.FloatBetween(0.7, 1.3),
        scale: puff.scale * p.smokeGrow,
        alpha: 0,
        delay: i * p.smokeStaggerMs,
        duration: p.smokeMs * Phaser.Math.FloatBetween(0.8, 1.2),
        ease: 'Sine.easeOut',
        onComplete: () => puff.destroy(),
      });
    }
    const flash = scene.add
      .image(this.x, this.y - h * 0.6, ensureSoftGlow(scene, p.softSize, p.flashColor))
      .setDisplaySize(p.flashSize, p.flashSize)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(depth);
    const full = flash.scale;
    flash.setScale(full * 0.2);
    scene.tweens.add({ targets: flash, scale: full, alpha: 0, duration: p.flashMs, ease: 'Cubic.easeOut', onComplete: () => flash.destroy() });
    // Destello cálido en la silueta (pisa el blanco del golpe) y vuelve a sus colores: quedó libre.
    this.setTint(p.flashColor).setTintMode(Phaser.TintModes.FILL);
    scene.time.delayedCall(p.flashMs, () => this.active && this.clearTint().setTintMode(Phaser.TintModes.MULTIPLY));
    scene.tweens.add({ targets: this, alpha: 0, delay: p.fadeDelayMs, duration: p.fadeMs, ease: 'Sine.easeIn', onComplete: () => this.destroy() });
  }

  /** Comportamiento propio del arquetipo; `dx` es la distancia horizontal a Kerana (con signo). */
  abstract updateBehavior(deltaMs: number, dx: number, dy: number): void;

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    if (this.skin) {
      const shaking = this.warning && !this.purified;
      this.skin.shakeX = shaking ? Math.sin((time / 1000) * LOOK.warnShakeHz * Math.PI * 2) * LOOK.warnShakeAmplitude : 0;
    }
    if (this.purified) return;
    this.setFlipX(this.facing < 0);
    // El póra se ve apenas en la oscuridad y se vuelve sólido con la luz; con sprite, siempre algo translúcido.
    if (this.def.needsLight) {
      const own = this.skin ? LOOK.poraAlpha : 1;
      this.setAlpha(own * (this.lit ? 1 : GAMEPLAY.darkness.unlitPoraAlpha));
    }
  }
}
