import Phaser from 'phaser';
import { hasArt } from '../../assets/art';
import { ART_DETAIL } from '../../assets/manifest';
import { GAMEPLAY } from '../../config/gameplay';
import type { EnemyDef } from '../../data/enemies';
import { AudioManager } from '../../systems/AudioManager';
import { spriteDetail } from '../../systems/SpriteSkin';
import { ensureSoftGlow } from '../../utils/softGlow';
import { casterStats, idleAuraPulse, mbarakaGlow, mbarakaOffset, mbarakaPulseHz, type CasterStats } from './casterStats';
import { EnemyBase } from './EnemyBase';
import { createPaye, launchPaye, lineClear, payeTouches, stepPaye, type Paye, type PayeConfig } from './payeLogic';
import { ThrowerMotor } from './ThrowerMotor';

const CFG = GAMEPLAY.payesero;
const MBARAKA = CFG.strong.mbaraka;
const PAYE_ART = 'piece_paye';
/** Lado (px) de la textura suave del brillo del mbaraka (se escala). */
const MBARAKA_TEX = 32;

interface PayeSlot {
  paye: Paye;
  img: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
  /** Deshaciéndose en humo (ms que faltan): el lugar no se reusa hasta que termine. */
  puffMsLeft: number;
}

// Caster (S62, GDD §5.2 y §5.3): el payesero. Quieto, mira a Kerana y lanza payé, un proyectil que la sigue un rato.
// El ciclo (reposo → carga con aviso → lanza → espera) es el del Thrower y reusa su máquina de estados; lo propio es el
// proyectil (payeLogic.ts), el aura que avisa y la purificación de un humano. S124: el fuerte de l7 e Yvága
// (`def.strong`, casterStats.ts) carga y lanza más rápido un payé más grande que quita 2, y su mbaraka brilla.
export class Caster extends EnemyBase {
  /** Lo sólido para el payé: la escena lo conecta con la capa Ground (las plataformas de un sentido no lo frenan). */
  solidAt?: (x: number, y: number) => boolean;
  private readonly motor: ThrowerMotor;
  /** Alcance (px): fuera de él no carga. */
  private readonly range: number;
  private readonly slots: PayeSlot[] = [];
  /** El común o el fuerte (S124): tiempos, payé, daño y aura. */
  private readonly stats: CasterStats;
  private readonly payeCfg: PayeConfig & { hitRadius: number; cutRadius: number; puffMs: number };
  private readonly aura?: Phaser.Filters.Glow;
  /** La fuerza del aura sin el latido de reposo (sube al cargar y vuelve); la que se ve, `auraStrength`. */
  private auraBase: number;
  private auraStrength: number;
  /** Reloj del latido de reposo del aura (ms). */
  private auraClockMs = 0;
  /** El brillo del mbaraka (solo el fuerte) y su latido (radianes); `mbarakaFade` lo apaga al lanzar (0-1). */
  private readonly mbaraka?: Phaser.GameObjects.Image;
  private mbarakaPhase = 0;
  private mbarakaFade = 1;
  private chargeMs = 0;
  /** Mientras empuja la palma no gira (ms). */
  private castLockMs = 0;
  private targetX = 0;
  private targetY = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, def: EnemyDef, facing: 1 | -1 = -1) {
    super(scene, x, y, def, facing);
    this.stats = casterStats(def);
    const st = this.stats;
    this.payeCfg = { ...CFG.paye, hitRadius: st.hitRadius, cutRadius: st.cutRadius, speed: st.speed };
    this.auraBase = st.aura.idleStrength;
    this.auraStrength = st.aura.idleStrength;
    this.range = def.detectRadius ?? CFG.range;
    this.motor = new ThrowerMotor({ detectRadius: this.range, windupMs: st.chargeMs, cooldownMs: st.cooldownMs });
    const art = hasArt(scene, PAYE_ART);
    for (let i = 0; i < (def.projectilePool ?? CFG.paye.pool); i++) {
      const img = art
        ? scene.add.image(0, 0, PAYE_ART).setOrigin(CFG.paye.coreX, 0.5).setScale(this.payeScaleFor(true))
        : scene.add.circle(0, 0, st.fallbackRadius, st.fallbackColor);
      // El fuerte: el violeta en modo pantalla aclara lo oscuro del cometa; el núcleo blanco queda blanco.
      if (art && st.payeTint !== null) (img as Phaser.GameObjects.Image).setTint(st.payeTint).setTintMode(Phaser.TintModes.SCREEN);
      this.slots.push({ paye: createPaye(), img: img.setDepth(7).setVisible(false), puffMsLeft: 0 });
    }
    // El mbaraka del fuerte brilla con luz propia (también en la noche de l7): se lo reconoce antes de que ataque.
    if (st.mbarakaGlow) {
      const key = ensureSoftGlow(scene, MBARAKA_TEX, MBARAKA.color);
      this.mbaraka = scene.add.image(x, y, key).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
      this.glowParts.push(this.mbaraka);
    }
    // El aura va sobre lo que se ve: el sprite si está, el placeholder si no.
    const look = this.skin?.sprite ?? this;
    look.enableFilters();
    this.aura = look.filters?.internal.addGlow(CFG.aura.color, this.auraStrength, 0, this.skin ? spriteDetail(scene, def.look ?? def.id) : 1);
  }

  updateBehavior(deltaMs: number, dx: number, dy: number): void {
    this.body.setVelocityX(0);
    this.targetX = this.x + dx;
    this.targetY = this.y + dy - CFG.targetLift;
    this.castLockMs = Math.max(0, this.castLockMs - deltaMs);
    // Gira para mirarla cuando le pasa al otro lado: así no se lo golpea por la espalda sin riesgo.
    if (this.castLockMs <= 0 && Math.abs(dx) <= CFG.watchRadius && Math.abs(dy) <= CFG.watchRadius && dx !== 0) this.facing = dx > 0 ? 1 : -1;
    // Fuera de alcance o sin camino libre desde la mano (roca de por medio), no carga.
    const distance = Math.hypot(dx, dy - CFG.targetLift);
    const open = distance <= this.range && this.clearShot();
    const was = this.motor.state;
    const fired = this.motor.step(deltaMs, open ? distance : Infinity);
    if (was !== 'windup' && this.motor.state === 'windup') this.startCharge();
    if (fired) this.cast();
    this.chargeMs = this.motor.state === 'windup' ? this.chargeMs + deltaMs : 0;
    this.updateAura(deltaMs);
  }

  /** Cuánto va de la carga (0 en reposo, 1 al final). */
  private get chargeProgress(): number {
    return this.motor.state === 'windup' ? Math.min(1, this.chargeMs / this.stats.chargeMs) : 0;
  }

  private clearShot(): boolean {
    if (!this.solidAt) return true;
    const hx = this.x + this.facing * CFG.hand.forward;
    return lineClear(hx, this.y - CFG.hand.rise, this.targetX, this.targetY, CFG.losStep, this.solidAt);
  }

  private startCharge(): void {
    this.playAnim('charge');
    if (this.def.warnSfx) AudioManager.play(this.def.warnSfx);
  }

  private cast(): void {
    this.playAnim('cast', 'idle');
    this.castLockMs = this.skin?.sprite.anims.currentAnim?.duration ?? 0;
    const slot = this.slots.find((s) => !s.paye.alive && s.puffMsLeft <= 0);
    if (!slot) return;
    // Sale de la punta de la mano, no del pecho: ahí el sprite ya tiene dibujada su esfera.
    const hx = this.x + this.facing * CFG.hand.forward;
    const hy = this.y - CFG.hand.rise;
    launchPaye(slot.paye, hx, hy, this.targetX, this.targetY);
    slot.img.setPosition(hx, hy).setAlpha(1).setScale(this.payeScale).setVisible(true);
    if (this.def.castSfx) AudioManager.play(this.def.castSfx);
  }

  /** Animación `<sprite>_<name>` (charge, cast, idle); `then`, la que sigue al terminar. */
  private playAnim(name: string, then?: string): void {
    const sprite = this.skin?.sprite;
    const look = this.def.look ?? this.def.id;
    if (!sprite || !this.scene.anims.exists(`${look}_${name}`)) return;
    sprite.play(`${look}_${name}`);
    if (then) sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => this.purified || sprite.play(`${look}_${then}`));
  }

  /**
   * Tenue en reposo; sube con un latido mientras carga (el aviso); vuelve al reposo después de lanzar. El fuerte (S124)
   * es más fuerte, late más rápido al cargar y también late quieto.
   */
  private updateAura(deltaMs: number): void {
    const a = this.stats.aura;
    if (this.motor.state === 'windup') {
      const t = this.chargeProgress;
      const pulse = 1 + a.chargePulse * Math.sin((this.chargeMs / 1000) * a.chargePulseHz * Math.PI * 2);
      this.auraBase = (a.idleStrength + (a.chargeStrength - a.idleStrength) * t) * pulse;
      this.auraStrength = this.auraBase;
      this.auraClockMs = 0;
    } else {
      const step = ((a.chargeStrength - a.idleStrength) * deltaMs) / CFG.aura.settleMs;
      this.auraBase = Math.max(a.idleStrength, this.auraBase - step);
      this.auraClockMs += deltaMs;
      this.auraStrength = this.auraBase * idleAuraPulse(a, this.auraClockMs);
    }
    if (this.aura) this.aura.outerStrength = this.auraStrength;
  }

  /** El brillo del mbaraka del fuerte: sigue a la calabaza cuadro a cuadro, late, y crece y se acelera al cargar. */
  private updateMbaraka(deltaMs: number): void {
    const glow = this.mbaraka;
    if (!glow) return;
    const sprite = this.skin?.sprite;
    const charge = this.chargeProgress;
    this.mbarakaPhase = (this.mbarakaPhase + (deltaMs / 1000) * mbarakaPulseHz(charge) * Math.PI * 2) % (Math.PI * 2);
    // Sin hoja, sobre el lugar de la calabaza en reposo; con hoja, donde está en el cuadro que se ve.
    const frame = sprite ? Number(sprite.frame.name) : 10;
    const facing: 1 | -1 = sprite ? (sprite.flipX ? 1 : -1) : this.facing;
    const at = mbarakaOffset(frame, facing, sprite ? spriteDetail(this.scene, this.def.look ?? this.def.id) : ART_DETAIL);
    // En el lanzamiento el mbaraka no se ve: se apaga y vuelve al reposo.
    const step = deltaMs / MBARAKA.fadeMs;
    this.mbarakaFade = this.purified || !at ? Math.max(0, this.mbarakaFade - step) : Math.min(1, this.mbarakaFade + step);
    const visible = this.mbarakaFade > 0 && (sprite?.visible ?? this.visible);
    glow.setVisible(visible);
    if (!visible) return;
    const look = mbarakaGlow(charge, this.mbarakaPhase);
    if (at) glow.setPosition((sprite?.x ?? this.x) + at.x, (sprite?.y ?? this.y) + at.y);
    glow
      .setDisplaySize(look.size, look.size)
      .setAlpha(look.alpha * this.mbarakaFade * (sprite?.alpha ?? this.alpha))
      .setDepth((sprite?.depth ?? this.depth) + 0.05);
  }

  /** Fuerza del aura ahora (para el smoke y las capturas). */
  get auraLevel(): number {
    return this.auraStrength;
  }

  private get payeScale(): number {
    return this.payeScaleFor(this.slots[0]?.img instanceof Phaser.GameObjects.Image);
  }

  /** Escala del payé: con el PNG, a su detalle; el fuerte, `strong.paye.scale` veces (el círculo ya nace grande). */
  private payeScaleFor(art: boolean): number {
    return art ? this.stats.payeScale / ART_DETAIL : 1;
  }

  /** ¿Es el fuerte? (para el smoke y las capturas). */
  get strong(): boolean {
    return this.stats.strong;
  }

  /** Corazones que quita su payé (el fuerte, 2: S124). */
  override get projectileDamage(): number {
    return this.stats.damage;
  }

  /** El brillo del mbaraka ahora (para el smoke y las capturas): lado y opacidad, o null si no brilla. */
  get mbarakaLevel(): { size: number; alpha: number } | null {
    const g = this.mbaraka;
    return g?.visible ? { size: g.displayWidth, alpha: g.alpha } : null;
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    this.updateMbaraka(delta);
    // Los payé siguen volando aunque el payesero no actualice su comportamiento.
    for (const s of this.slots) {
      if (s.puffMsLeft > 0) {
        s.puffMsLeft -= delta;
        const k = Math.max(0, s.puffMsLeft / this.payeCfg.puffMs);
        s.img.setAlpha(k).setScale(this.payeScale * (2 - k));
        if (s.puffMsLeft <= 0) s.img.setVisible(false);
        continue;
      }
      if (!s.paye.alive) continue;
      stepPaye(s.paye, delta, this.targetX, this.targetY, this.payeCfg);
      s.img.setPosition(s.paye.x, s.paye.y);
      // El arte mira a la izquierda: la cabeza del cometa va hacia donde vuela.
      if (s.img instanceof Phaser.GameObjects.Image) s.img.setRotation(s.paye.heading + Math.PI);
      if (!s.paye.alive || this.solidAt?.(s.paye.x, s.paye.y)) this.dissolve(s);
    }
  }

  /** Se deshace en humo (cortado, contra una pared o al caducar). */
  private dissolve(s: PayeSlot): void {
    s.paye.alive = false;
    s.puffMsLeft = this.payeCfg.puffMs;
  }

  override projectileHits(rect: Phaser.Geom.Rectangle): boolean {
    for (const s of this.slots) {
      if (!payeTouches(s.paye, this.payeCfg.hitRadius, rect)) continue;
      this.dissolve(s);
      return true;
    }
    return false;
  }

  override cutProjectiles(rect: Phaser.Geom.Rectangle): boolean {
    let cut = false;
    for (const s of this.slots) {
      if (!payeTouches(s.paye, this.payeCfg.cutRadius, rect)) continue;
      this.dissolve(s);
      cut = true;
    }
    return cut;
  }

  /** Payé en el aire (para el smoke y las capturas). */
  get payes(): readonly Paye[] {
    return this.slots.map((s) => s.paye);
  }

  /**
   * Purificar a un humano (GDD §4.1): humo violeta que sube, destello cálido, el aura se apaga y se desvanece. Sin
   * chispas ni agrandarse: es una persona que queda libre, no un animal que huye ni algo que se disuelve.
   */
  protected override purifyEffect(): void {
    const p = CFG.purify;
    for (const s of this.slots) if (s.paye.alive) this.dissolve(s);
    this.playAnim('idle');
    this.humanPurifyEffect();
    this.scene.tweens.addCounter({
      from: this.auraStrength,
      to: 0,
      duration: p.auraOffMs,
      onUpdate: (tw) => {
        this.auraStrength = tw.getValue() ?? 0;
        if (this.aura) this.aura.outerStrength = this.auraStrength;
      },
    });
  }

  override destroy(fromScene?: boolean): void {
    for (const s of this.slots) s.img.destroy();
    this.slots.length = 0;
    this.mbaraka?.destroy();
    super.destroy(fromScene);
  }
}
