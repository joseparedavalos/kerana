import Phaser from 'phaser';
import { GAMEPLAY } from '../../config/gameplay';
import { uploadAtlas } from '../../systems/pixelArt';
import type { Biome } from '../../data/types';
import { WindCycle, type WindPhase } from './WindCycle';
import { frameForBend, tuftFrame, WIND_GRASS_LOOKS, WIND_GRASS_TALL, windGrassFrames } from './windGrassPaint';
import { wispAtlasFrames, wispFrame } from './windWispPaint';

const CFG = GAMEPLAY.wind;
const GRASS = CFG.grassArt;
const STREAK_TINT = 0xf2eee3;
const WISP_ATLAS = 'wind_wisps';

// Zona de viento (GDD §4.8, §6.3): ráfagas que empujan a Kerana en una dirección.
// Aviso: el pasto se inclina y aparecen partículas 1 s antes de soplar.
export class WindZone {
  readonly cycle: WindCycle;
  /** S134: las matas de pasto en pixel art (un cuadro por doblez). */
  private readonly tufts: Phaser.GameObjects.Image[] = [];
  private swayMs = 0;
  private sway = GRASS.swayCalm;
  private readonly streaks: Phaser.GameObjects.Particles.ParticleEmitter;
  /** S118: jirones de nube que corren con la ráfaga (solo sin pasto: el viento del cielo). */
  private readonly wisps?: Phaser.GameObjects.Particles.ParticleEmitter;
  private lean = 0;

  constructor(
    scene: Phaser.Scene,
    readonly zone: Phaser.Geom.Rectangle,
    /** 1 = sopla hacia la derecha, -1 = hacia la izquierda. */
    readonly dir: 1 | -1,
    private readonly speed: number,
    offsetMs: number,
    private readonly onPhase?: (phase: WindPhase, zone: WindZone) => void,
    /** false (S92, `grass=false` en el mapa): sin las matas de pasto; el aviso son solo las rayas (Yvága, en el aire). */
    grass = true,
    /** El bioma elige el color del pasto (S134). */
    biome?: Biome,
  ) {
    this.cycle = new WindCycle(CFG, offsetMs);
    if (grass) {
      const ramp = (biome && WIND_GRASS_LOOKS[biome]) || WIND_GRASS_LOOKS.default;
      const key = `wind_grass_${biome ?? 'default'}`;
      const tall = (biome && WIND_GRASS_TALL[biome]) || 1;
      const size = { height: Math.round(CFG.grassHeight * tall), reach: Math.round(GRASS.reachPx * tall) };
      uploadAtlas(scene, key, windGrassFrames(ramp, size, GRASS.variants, GRASS.frames, GRASS.minBend));
      let i = 0;
      for (let x = zone.left + 4; x < zone.right; x += CFG.grassSpacing, i++) {
        const v = i % GRASS.variants;
        this.tufts.push(scene.add.image(x, zone.bottom, key, tuftFrame(v, 0)).setOrigin(0.5, 1).setDepth(11).setFlipX(dir < 0));
      }
    }
    this.streaks = scene.add
      .particles(0, 0, 'fx_particle', {
        x: { min: zone.left, max: zone.right },
        y: { min: zone.top, max: zone.bottom - 4 },
        speedX: dir * CFG.streakSpeed,
        speedY: { min: -6, max: 6 },
        scaleX: 3,
        scaleY: 0.5,
        lifespan: CFG.streakLifeMs,
        alpha: { start: 0.7, end: 0 },
        tint: STREAK_TINT,
        frequency: -1,
      })
      .setDepth(12);
    if (!grass) {
      const W = CFG.wisps;
      uploadAtlas(scene, WISP_ATLAS, wispAtlasFrames());
      // Nacen del lado de donde viene el viento y cruzan la zona (con la cabeza hacia donde sopla).
      const from = dir > 0 ? zone.left - 30 : zone.right + 30;
      this.wisps = scene.add
        .particles(0, 0, WISP_ATLAS, {
          frame: W.sizes.map((_, i) => wispFrame(i)),
          x: { min: from - 20, max: from + 20 },
          y: { min: zone.top + 4, max: zone.bottom - 6 },
          speedX: { min: dir * W.speed * 0.8, max: dir * W.speed * 1.2 },
          speedY: { min: -4, max: 4 },
          lifespan: W.lifeMs,
          // Aparece y se apaga suave (sube en el primer cuarto de la vida, baja en el último).
          alpha: { onEmit: () => 0, onUpdate: (_p: unknown, _k: string, t: number) => Math.min(1, t * 4, (1 - t) * 4) },
          scaleX: dir,
          frequency: -1,
        })
        .setDepth(11);
    }
  }

  /**
   * Las matas se doblan con el viento (el doblez de la ráfaga, `lean`) y se mecen con su fuerza: quietas casi, en calma;
   * más y más rápido en el aviso y en la ráfaga. Cada mata con su fase, para que la onda corra a lo largo de la zona.
   */
  private updateTufts(deltaMs: number, phase: WindPhase): void {
    if (this.tufts.length === 0) return;
    const target = phase === 'gust' ? GRASS.swayGust : phase === 'warn' ? GRASS.swayWarn : GRASS.swayCalm;
    this.sway += (target - this.sway) * Math.min(1, deltaMs / 250);
    const speed = phase === 'gust' ? GRASS.swaySpeedGust : GRASS.swaySpeed;
    this.swayMs += deltaMs * speed;
    const bend = this.lean / CFG.gustLeanDeg;
    for (let i = 0; i < this.tufts.length; i++) {
      const b = bend + this.sway * Math.sin(this.swayMs / 1000 - i * GRASS.phaseStep);
      this.tufts[i].setFrame(tuftFrame(i % GRASS.variants, frameForBend(b, GRASS.frames, GRASS.minBend)));
    }
  }

  /** Velocidad (px/s) que suma a Kerana si está adentro y sopla. */
  pushFor(x: number, y: number): number {
    return this.cycle.blowing && this.zone.contains(x, y) ? this.dir * this.speed : 0;
  }

  update(deltaMs: number): void {
    const changed = this.cycle.step(deltaMs);
    if (changed) this.onPhase?.(changed, this);
    const phase = this.cycle.phase;
    const target = phase === 'gust' ? CFG.gustLeanDeg : phase === 'warn' ? CFG.warnLeanDeg : 0;
    this.lean += (target - this.lean) * Math.min(1, deltaMs / 150);
    this.updateTufts(deltaMs, phase);
    if (phase !== 'calm' && Math.random() < (phase === 'gust' ? CFG.streakChanceGust : CFG.streakChanceWarn)) this.streaks.explode(1);
    if (this.wisps && phase !== 'calm' && Math.random() < (phase === 'gust' ? CFG.wisps.chanceGust : CFG.wisps.chanceWarn)) this.wisps.explode(1);
  }
}
