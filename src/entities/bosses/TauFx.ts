import Phaser from 'phaser';
import { GAMEPLAY } from '../../config/gameplay';
import { SaveManager } from '../../systems/SaveManager';
import { hasSprite } from '../../systems/SpriteSkin';
import { makePixels, type Pixels, uploadAtlas } from '../../systems/pixelArt';
import {
  boltHead,
  FX_FRAMES,
  fxAtlasFrames,
  lowestOpaqueRow,
  NOTE_PIVOT,
  paintSilhouette,
  paintSmokeStrip,
  paintSweepBand,
  repeatStrip,
  SPARK_KINDS,
  type SparkFamily,
  WISP_KINDS,
} from './tauFxPaint';

const CFG = GAMEPLAY.tau;
const FX = CFG.fx;
const K = 1 / FX.detail;
const ATLAS = 'tau_fx';
const TILE = 16;
/** Alfa con que Tau muestra cada pieza de referencia (el humo, las sombras): el dibujo se ve entero con eso. */
const SMOKE_REF_ALPHA = 0.8;
const ECHO_REF_ALPHA = 0.75;
/** El sprite de cada eco (el del hijo). */
const ECHO_SPRITES: Record<string, string> = { echo_teju: 'teju_jagua_head', echo_mboi: 'mboi_tui', echo_jasy: 'jasy_jatere' };

/** Una bala de Tau tal como la mueve Tau.ts (nota o rayo): el dibujo lee su posición y velocidad. */
export interface TauShot {
  arc: { x: number; y: number };
  vx: number;
  vy: number;
  active: boolean;
  kind: 'note' | 'bolt';
}

/** Lo que el dibujo lee de Tau en cada cuadro (las piezas de referencia ya no se dibujan; siguen siendo la lógica). */
export interface TauFxSource {
  shots: readonly TauShot[];
  ring: { x: number; y: number; visible: boolean; alpha: number };
  ringRadius: () => number;
  ringActive: () => boolean;
  smoke: { visible: boolean; alpha: number };
  beam: { x: number; y: number; visible: boolean; alpha: number; height: number };
  echoes: Record<string, Phaser.GameObjects.Ellipse>;
  sweeping: () => boolean;
  core: { x: number; y: number; visible: boolean; alpha: number; scaleX: number };
  trueSprite?: Phaser.GameObjects.Sprite;
  playerX: () => number;
  floorY: number;
  arena: Phaser.Geom.Rectangle;
}

interface ShotLook {
  glow: Phaser.GameObjects.Image;
  trail: Phaser.GameObjects.Image;
  glyph: Phaser.GameObjects.Image;
  variant: number;
  flickerMs: number;
}

interface EchoLook {
  sprite: Phaser.GameObjects.Sprite;
  /** Origen vertical: la fila de los pies (Mbói Tu'i y Jasy Jatere se apoyan) o el centro (la cabeza de Teju Jagua). */
  originY: number;
  frameH: number;
  lastX: number;
  wispMs: number;
}

/** Píxeles de un sprite ya cargado (para pintar su sombra o su borde). */
function spritePixels(scene: Phaser.Scene, key: string): Pixels | undefined {
  const src = scene.textures.get(key).getSourceImage() as CanvasImageSource & { width: number; height: number };
  if (!src || !src.width) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(src, 0, 0);
  const px = makePixels(src.width, src.height);
  px.data.set(ctx.getImageData(0, 0, src.width, src.height).data);
  return px;
}

/** Sube `px` como textura con los mismos cuadros (nombre y lugar) que la hoja `fromKey`. */
function uploadLike(scene: Phaser.Scene, key: string, px: Pixels, fromKey: string): boolean {
  if (scene.textures.exists(key)) return true;
  const tex = scene.textures.createCanvas(key, px.width, px.height);
  if (!tex) return false;
  const img = tex.context.createImageData(px.width, px.height);
  img.data.set(px.data);
  tex.context.putImageData(img, 0, 0);
  const from = scene.textures.get(fromKey);
  for (const name of from.getFrameNames()) {
    const f = from.get(name);
    tex.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
  }
  tex.refresh();
  return true;
}

function uploadPixels(scene: Phaser.Scene, key: string, px: Pixels): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, px.width, px.height);
  if (!tex) return;
  const img = tex.context.createImageData(px.width, px.height);
  img.data.set(px.data);
  tex.context.putImageData(img, 0, 0);
  tex.refresh();
}

const frac = (v: number): number => v - Math.floor(v);

/**
 * El dibujo de los ataques de Tau (S132): notas con brillo, estela y vaivén; rayos rojos quebrados con chispas al nacer
 * y al chocar; el rayo dorado de la estrella; el aro de la hipnosis en espiral con ondas; el humo de la fase 3 en dos
 * tiras que corren, con cresta y jirones; las sombras de los tres hijos con borde de color, humo y bocanadas; y el halo
 * y el borde de luz fría de la forma real. Solo dibujo: Tau.ts sigue moviendo sus piezas de referencia (las balas, el
 * aro, el humo, el rayo, las sombras), que dejan de dibujarse, y de ahí salen las cajas de daño de siempre. Todo se crea
 * una vez; en cada cuadro solo se mueve. Con «Destellos» apagado: sin chispas, jirones ni bocanadas, y nada titila.
 */
export class TauFx {
  private readonly shotLooks: ShotLook[] = [];
  private readonly sparks: Record<SparkFamily | 'boltHit', Phaser.GameObjects.Particles.ParticleEmitter>;
  private readonly dashes: Phaser.GameObjects.Image[] = [];
  private readonly waveDots: Phaser.GameObjects.Image[] = [];
  /**
   * Los pools van en contenedores: en la lista de dibujo de la escena cuentan como uno solo (ordenarla y recorrerla en
   * cada cuadro con cientos de piezas apagadas costaba FPS en el celular), y el contenedor se apaga entero.
   */
  private readonly shotLayer: Phaser.GameObjects.Container;
  private readonly ringLayer: Phaser.GameObjects.Container;
  private readonly smokeBack: Phaser.GameObjects.Image;
  private readonly smokeFront: Phaser.GameObjects.Image;
  /** Cuánto corrió cada tira (píxeles de arte, dentro de un período). */
  private readonly smokeScroll = [0, 0];
  private readonly smokeWisps: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly echoWisps: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly puffs: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly beam: Phaser.GameObjects.Image;
  private readonly sweepBand?: Phaser.GameObjects.Image;
  private readonly echoLooks: Record<string, EchoLook> = {};
  private readonly halo: Phaser.GameObjects.Image;
  private readonly rim?: Phaser.GameObjects.Sprite;
  private readonly beamH: number;
  private smokeState: 'off' | 'warn' | 'on' | 'fade' = 'off';
  private smokeT0 = 0;
  private smokeWarnMs = 1;
  private smokeWispMs = 0;
  private ringT0 = 0;
  /** Dónde salen las bocanadas de un eco (su silueta). */
  private readonly puffRect = new Phaser.Geom.Rectangle();
  private beamVariant = 0;
  private beamFlickerMs = 0;
  /** Reloj propio (ms): avanza solo con el juego (congelado, nada se mueve). */
  private clock = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly src: TauFxSource,
  ) {
    uploadAtlas(scene, ATLAS, fxAtlasFrames());
    const piece = (frame: string) => new Phaser.GameObjects.Image(scene, 0, 0, ATLAS, frame).setScale(K).setVisible(false);
    // Balas: brillo, estela y el dibujo (nota o rayo), una terna por bala del pool de Tau (los brillos debajo de todo).
    for (let i = 0; i < src.shots.length; i++) {
      this.shotLooks.push({
        glow: piece(FX_FRAMES.noteGlow),
        trail: piece(FX_FRAMES.noteTrail).setOrigin(1, 0.5),
        glyph: piece(FX_FRAMES.quarter),
        variant: i % FX.bolt.variants,
        flickerMs: 0,
      });
    }
    this.shotLayer = scene.add
      .container(0, 0, [...this.shotLooks.map((l) => l.glow), ...this.shotLooks.map((l) => l.trail), ...this.shotLooks.map((l) => l.glyph)])
      .setDepth(7.9)
      .setVisible(false);
    const sparkFrames = (fam: SparkFamily) => Array.from({ length: SPARK_KINDS }, (_, i) => FX_FRAMES.spark(fam, i));
    const sparkEmitter = (fam: SparkFamily, s: { lifeMs: readonly number[]; speed: readonly number[]; gravity?: number }, depth: number) =>
      scene.add
        .particles(0, 0, ATLAS, {
          frame: sparkFrames(fam),
          emitting: false,
          lifespan: { min: s.lifeMs[0], max: s.lifeMs[1] },
          speed: { min: s.speed[0], max: s.speed[1] },
          angle: { min: 0, max: 360 },
          gravityY: s.gravity ?? 0,
          scale: { start: K * 2, end: K },
          alpha: { start: 1, end: 0 },
        })
        .setDepth(depth);
    this.sparks = {
      note: sparkEmitter('note', FX.note.sparks, 8.1),
      bolt: sparkEmitter('bolt', FX.bolt.sparksBirth, 8.1),
      boltHit: sparkEmitter('bolt', FX.bolt.sparksHit, 8.1),
      beam: sparkEmitter('beam', FX.beam.sparks, 7.1),
    };
    // El aro de la hipnosis: trazos del aro y de las ondas (un pool fijo).
    const R = FX.ring;
    for (let i = 0; i < R.maxDashes; i++) this.dashes.push(piece(FX_FRAMES.dash(i % 2)));
    for (let i = 0; i < R.waves * R.maxWaveDots; i++) this.waveDots.push(piece(FX_FRAMES.dash(1)));
    // Las ondas, debajo del aro.
    this.ringLayer = scene.add.container(0, 0, [...this.waveDots, ...this.dashes]).setDepth(6.05).setVisible(false);
    // El humo: dos tiras a lo ancho de la arena, apoyadas en las nubes. Son imágenes recortadas que corren dentro de
    // una textura con un período de más (van en el mismo lote que el resto); de la de atrás, solo la franja de arriba.
    const S = FX.smoke;
    const arena = src.arena;
    const periods = Math.ceil(arena.width / S.tileWidth) + 1;
    uploadPixels(scene, 'tau_smoke_back', repeatStrip(paintSmokeStrip(false), periods, Math.round((S.fringeBack + S.backBody) * FX.detail)));
    uploadPixels(scene, 'tau_smoke_front', repeatStrip(paintSmokeStrip(true), periods));
    const strip = (key: string, depth: number) => scene.add.image(arena.left, src.floorY, key).setOrigin(0, 0).setScale(K).setDepth(depth).setVisible(false);
    this.smokeBack = strip('tau_smoke_back', 8.9);
    this.smokeFront = strip('tau_smoke_front', 9);
    const wispFrames = Array.from({ length: WISP_KINDS }, (_, i) => FX_FRAMES.wisp(i));
    const wispEmitter = (depth: number, rise: readonly number[], life: readonly number[]) =>
      scene.add
        .particles(0, 0, ATLAS, {
          frame: wispFrames,
          emitting: false,
          lifespan: { min: life[0], max: life[1] },
          speedY: { min: -rise[1], max: -rise[0] },
          speedX: { min: -S.wisps.drift, max: S.wisps.drift },
          scale: { start: K, end: K * 1.3 },
          alpha: { start: 0.85, end: 0 },
        })
        .setDepth(depth);
    this.smokeWisps = wispEmitter(9.1, S.wisps.rise, S.wisps.lifeMs);
    this.echoWisps = wispEmitter(6.2, S.wisps.rise, S.wisps.lifeMs);
    const E = FX.echo;
    this.puffs = scene.add
      .particles(0, 0, ATLAS, {
        frame: FX.puff.sizes.map((_, i) => FX_FRAMES.puff(i)),
        emitting: false,
        lifespan: { min: E.puffLifeMs[0], max: E.puffLifeMs[1] },
        speed: { min: E.puffSpeed[0], max: E.puffSpeed[1] },
        angle: { min: 0, max: 360 },
        scale: { start: K * E.puffScale[0], end: K * E.puffScale[1] },
        alpha: { start: 0.95, end: 0 },
        // Por toda la silueta del eco (no en un punto): la bocanada la tapa al aparecer y al irse.
        emitZone: {
          type: 'random',
          source: {
            getRandomPoint: (p: Phaser.Types.Math.Vector2Like) => {
              const r = this.puffRect;
              p.x = r.x + Math.random() * r.width;
              p.y = r.y + Math.random() * r.height;
            },
          },
        },
      })
      .setDepth(6.3);
    // El rayo de la estrella: el más alto pintado, recortado desde arriba según la estrella.
    this.beamH = Math.round(FX.beam.height * FX.detail);
    this.beam = scene.add.image(0, 0, ATLAS, FX_FRAMES.beam(0)).setOrigin(0.5, 1).setScale(K).setDepth(7).setVisible(false);
    // Los ecos: la sombra de cada hijo, de su sprite (si no cargó, queda la elipse de siempre).
    for (const [id, key] of Object.entries(ECHO_SPRITES)) {
      const shadow = src.echoes[id];
      if (!shadow || !hasSprite(scene, key)) continue;
      const look = this.makeEcho(id, key, shadow);
      if (!look) continue;
      this.echoLooks[id] = look;
      shadow.removeFromDisplayList();
    }
    const mboi = src.echoes.echo_mboi;
    if (mboi) {
      uploadPixels(scene, 'tau_sweep_band', paintSweepBand(mboi.width, CFG.sweepHeight, mboi.strokeColor));
      this.sweepBand = scene.add.image(0, 0, 'tau_sweep_band').setOrigin(0.5, 1).setScale(K).setDepth(6.15).setVisible(false);
    }
    // La forma real: halo y borde de luz fría detrás del sprite.
    this.halo = scene.add.image(0, 0, ATLAS, FX_FRAMES.trueHalo).setDepth(4.8).setVisible(false);
    if (src.trueSprite) this.rim = this.makeRim(src.trueSprite);
    // El halo y el borde copian al sprite de la forma real después de que este se acomoda (SpriteSkin, en POST_UPDATE).
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.updateTrue, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, this.updateTrue, this));
  }

  private makeEcho(id: string, key: string, shadow: Phaser.GameObjects.Ellipse): EchoLook | undefined {
    const scene = this.scene;
    const texKey = `tau_echo_${id}`;
    const frame0 = scene.textures.get(key).get(0);
    const fw = frame0.cutWidth;
    const fh = frame0.cutHeight;
    let foot = fh - 1;
    if (!scene.textures.exists(texKey)) {
      const px = spritePixels(scene, key);
      if (!px) return undefined;
      foot = lowestOpaqueRow(px, fh);
      const color = shadow.strokeColor;
      const sil = paintSilhouette(px, fw, fh, FX.echo.shadow, [
        { color, alpha: 1 },
        { color, alpha: 1 },
        { color, alpha: FX.echo.haloAlpha },
      ]);
      if (!uploadLike(scene, texKey, sil, key)) return undefined;
      scene.registry.set(`${texKey}_foot`, foot);
    } else {
      foot = (scene.registry.get(`${texKey}_foot`) as number | undefined) ?? foot;
    }
    const anim = `${texKey}_idle`;
    const srcAnim = scene.anims.get(`${key}_idle`);
    if (!scene.anims.exists(anim) && srcAnim) {
      scene.anims.create({ key: anim, frames: srcAnim.frames.map((f) => ({ key: texKey, frame: f.textureFrame })), frameRate: srcAnim.frameRate, repeat: -1 });
    }
    const sprite = scene.add.sprite(0, 0, texKey, 0).setScale(K).setDepth(6).setVisible(false);
    if (scene.anims.exists(anim)) sprite.play(anim);
    // La cabeza de Teju Jagua flota (centro); Mbói Tu'i y Jasy Jatere se apoyan con los pies (la fila más baja + 1).
    const originY = id === 'echo_teju' ? 0.5 : (foot + 1) / fh;
    return { sprite, originY, frameH: fh, lastX: shadow.x, wispMs: 0 };
  }

  private makeRim(trueSprite: Phaser.GameObjects.Sprite): Phaser.GameObjects.Sprite | undefined {
    const scene = this.scene;
    const key = trueSprite.texture.key;
    const texKey = 'tau_true_rim';
    if (!scene.textures.exists(texKey)) {
      const px = spritePixels(scene, key);
      if (!px) return undefined;
      const f0 = scene.textures.get(key).get(0);
      const G = FX.trueGlow;
      const rim = paintSilhouette(px, f0.cutWidth, f0.cutHeight, [], [
        { color: G.rim[0], alpha: G.rimAlpha[0] },
        { color: G.rim[1], alpha: G.rimAlpha[1] },
      ]);
      if (!uploadLike(scene, texKey, rim, key)) return undefined;
    }
    return scene.add.sprite(0, 0, texKey, trueSprite.frame.name).setDepth(4.9).setVisible(false);
  }

  // ── Eventos (los llama Tau.ts) ──────────────────────────────────────────

  /** Una bala sale (de la marca de Tau): el rayo, con chispas. */
  shotFired(i: number): void {
    const shot = this.src.shots[i];
    const look = this.shotLooks[i];
    look.flickerMs = 0;
    if (shot.kind === 'bolt' && this.flashes()) this.sparks.bolt.explode(FX.bolt.sparksBirth.count, shot.arc.x, shot.arc.y);
  }

  /** Una bala choca (con las nubes o con Kerana) en (x, y): chispas. */
  shotImpact(i: number, x: number, y: number): void {
    if (!this.flashes()) return;
    if (this.src.shots[i].kind === 'bolt') this.sparks.boltHit.explode(FX.bolt.sparksHit.count, x, y);
    else this.sparks.note.explode(FX.note.sparks.count, x, y);
  }

  /** La melodía empieza (el aro nace en el centro). */
  ringStarted(): void {
    this.ringT0 = this.clock;
  }

  /** El humo empieza a subir (aviso de `ms`). */
  smokeWarn(ms: number): void {
    this.smokeState = 'warn';
    this.smokeT0 = this.clock;
    this.smokeWarnMs = Math.max(1, ms);
  }

  /** El humo cubre las nubes (daña). */
  smokeOn(): void {
    this.smokeState = 'on';
  }

  /** El humo se va (se apaga con la pieza de referencia). */
  smokeOff(): void {
    if (this.smokeState !== 'off') this.smokeState = 'fade';
  }

  /** El rayo de la estrella cae de lo alto (`top`) a la estrella (`bottom`) en x `cx`: chispas arriba y abajo. */
  beamFired(cx: number, top: number, bottom: number): void {
    this.beamVariant = 0;
    this.beamFlickerMs = 0;
    if (!this.flashes()) return;
    this.sparks.beam.explode(Math.ceil(FX.beam.sparks.count / 2), cx, top + 4);
    this.sparks.beam.explode(FX.beam.sparks.count, cx, bottom);
  }

  /** Bocanada al aparecer o irse una sombra: grumos por toda su silueta. */
  echoPuff(id: string): void {
    if (!this.flashes()) return;
    const look = this.echoLooks[id];
    const e = this.src.echoes[id];
    if (!e) return;
    const w = look ? look.sprite.displayWidth : e.width;
    const h = look ? look.sprite.displayHeight : e.height;
    // El centro del dibujo: la cabeza de Teju Jagua flota en su centro; los otros dos, desde los pies hacia arriba.
    const cy = look && id !== 'echo_teju' ? this.echoY(id, e) - (h * look.originY) / 2 : e.y;
    this.puffRect.setTo(e.x - w * 0.35, cy - h * 0.35, w * 0.7, h * 0.7);
    this.puffs.explode(FX.echo.puffs, 0, 0);
  }

  /** Todo apagado (al reiniciar la pelea). */
  reset(): void {
    for (const l of this.shotLooks) for (const o of [l.glow, l.trail, l.glyph]) o.setVisible(false);
    this.shotLayer.setVisible(false);
    this.ringLayer.setVisible(false);
    this.smokeState = 'off';
    this.smokeBack.setVisible(false);
    this.smokeFront.setVisible(false);
    this.beam.setVisible(false);
    this.sweepBand?.setVisible(false);
    for (const l of Object.values(this.echoLooks)) l.sprite.setVisible(false);
    this.halo.setVisible(false);
    this.rim?.setVisible(false);
    for (const e of [...Object.values(this.sparks), this.smokeWisps, this.echoWisps, this.puffs]) e.killAll();
  }

  // ── Cada cuadro ──────────────────────────────────────────────────────────

  update(deltaMs: number): void {
    this.clock += deltaMs;
    const fx = this.flashes();
    this.updateShots(deltaMs, fx);
    this.updateRing();
    this.updateSmoke(deltaMs, fx);
    this.updateBeam(deltaMs, fx);
    this.updateEchoes(deltaMs, fx);
  }

  private flashes(): boolean {
    return SaveManager.current.settings.flashes;
  }

  private updateShots(deltaMs: number, fx: boolean): void {
    const N = FX.note;
    let any = false;
    this.src.shots.forEach((shot, i) => {
      const l = this.shotLooks[i];
      if (!shot.active) {
        if (l.glyph.visible) for (const o of [l.glow, l.trail, l.glyph]) o.setVisible(false);
        return;
      }
      any = true;
      const { x, y } = shot.arc;
      const heading = Math.atan2(shot.vy, shot.vx);
      if (shot.kind === 'note') {
        // Negra o corchea (alternadas), derecha con un vaivén; el centro de la cabeza, en la caja de daño.
        const rock = Math.sin(((this.clock + i * 137) / N.rockMs) * Math.PI * 2) * N.rockDeg;
        l.glyph
          .setFrame(i % 2 === 0 ? FX_FRAMES.eighth : FX_FRAMES.quarter)
          .setOrigin((NOTE_PIVOT.x + 0.5) / NOTE_PIVOT.width, (NOTE_PIVOT.y + 0.5) / NOTE_PIVOT.height)
          .setPosition(x, y)
          .setAngle(rock)
          .setVisible(true);
        const breath = fx ? N.glow.breath[0] + (N.glow.breath[1] - N.glow.breath[0]) * (0.5 + 0.5 * Math.sin((this.clock + i * 97) / N.glow.breathMs)) : 1;
        l.glow.setFrame(FX_FRAMES.noteGlow).setPosition(x, y).setAlpha(breath).setVisible(true);
        l.trail.setPosition(x, y).setRotation(heading).setVisible(true);
      } else {
        // Rayo: apunta hacia donde va, con la cabeza caliente (la caja de daño) adelante; cambia de forma si hay destellos.
        if (fx) {
          l.flickerMs += deltaMs;
          if (l.flickerMs >= FX.bolt.flickerMs) {
            l.flickerMs = 0;
            l.variant = (l.variant + 1) % FX.bolt.variants;
          }
        }
        const head = boltHead();
        l.glyph
          .setFrame(FX_FRAMES.bolt(l.variant))
          .setOrigin(head.x / head.width, head.y / head.height)
          .setPosition(x, y)
          .setRotation(heading)
          .setVisible(true);
        l.glow.setFrame(FX_FRAMES.boltGlow).setPosition(x, y).setAlpha(1).setVisible(true);
        l.trail.setVisible(false);
      }
    });
    if (this.shotLayer.visible !== any) this.shotLayer.setVisible(any);
  }

  private updateRing(): void {
    const R = FX.ring;
    const ring = this.src.ring;
    const on = this.src.ringActive() && ring.visible;
    if (!on) {
      if (this.ringLayer.visible) this.ringLayer.setVisible(false);
      return;
    }
    this.ringLayer.setVisible(true);
    const r = this.src.ringRadius();
    const twist = (r * R.twistDegPerUnit * Math.PI) / 180;
    const a = ring.alpha;
    // El aro que hipnotiza: una vuelta de espiral en trazos, de r + paso / 2 a r − paso / 2 (dentro de la banda de siempre).
    const pitch = Math.min(R.spiralPitch, 2 * CFG.melodyBandPx, r * 0.3);
    const n = Phaser.Math.Clamp(Math.round((2 * Math.PI * r) / R.dashSpacing), 6, R.maxDashes);
    for (let i = 0; i < this.dashes.length; i++) {
      const d = this.dashes[i];
      if (i >= n) {
        d.setVisible(false);
        continue;
      }
      const f = i / n;
      const th = f * Math.PI * 2 + twist;
      const rr = r + pitch * (0.5 - f);
      d.setPosition(ring.x + Math.cos(th) * rr, ring.y + Math.sin(th) * rr)
        .setRotation(th + Math.PI / 2)
        .setAlpha(a * (1 - f * 0.25))
        .setVisible(true);
    }
    // Ondas en espiral que nacen en el centro y se abren detrás del aro, una y otra vez mientras dura; giran al revés.
    const elapsed = this.clock - this.ringT0;
    for (let w = 0; w < R.waves; w++) {
      const phase = frac(elapsed / R.waveMs + w / R.waves);
      const rw = r * phase * 0.9;
      const m = Phaser.Math.Clamp(Math.round((2 * Math.PI * rw) / R.waveSpacing), 4, R.maxWaveDots);
      for (let i = 0; i < R.maxWaveDots; i++) {
        const dot = this.waveDots[w * R.maxWaveDots + i];
        if (i >= m || rw < 6) {
          dot.setVisible(false);
          continue;
        }
        const f = i / m;
        const th = -f * Math.PI * 2 - twist * (1 + phase);
        const rr = rw * (1 - R.wavePitch * f);
        dot
          .setPosition(ring.x + Math.cos(th) * rr, ring.y + Math.sin(th) * rr)
          .setRotation(th + Math.PI / 2)
          .setScale(K * (0.6 + 0.4 * phase))
          .setAlpha(a * 0.85 * (1 - phase * 0.55) * (1 - f * 0.5))
          .setVisible(true);
      }
    }
  }

  /** Corre una tira de humo (`units` a la derecha) y la recorta al ancho de la arena; `top`: su borde de arriba. */
  private placeStrip(img: Phaser.GameObjects.Image, i: number, units: number, top: number, alpha: number): void {
    const period = FX.smoke.tileWidth * FX.detail;
    this.smokeScroll[i] = (((this.smokeScroll[i] + units * FX.detail) % period) + period) % period;
    const off = Math.floor(this.smokeScroll[i]);
    img
      .setCrop(off, 0, Math.ceil(this.src.arena.width * FX.detail), img.height)
      .setPosition(this.src.arena.left - off * K, top)
      .setAlpha(alpha)
      .setVisible(true);
  }

  private updateSmoke(deltaMs: number, fx: boolean): void {
    const S = FX.smoke;
    const ref = this.src.smoke;
    if (!ref.visible || this.smokeState === 'off') {
      this.smokeState = ref.visible ? this.smokeState : 'off';
      if (this.smokeFront.visible) {
        this.smokeFront.setVisible(false);
        this.smokeBack.setVisible(false);
      }
      if (!ref.visible) return;
    }
    let alpha: number;
    let rise = 0;
    if (this.smokeState === 'warn') {
      // Sube desde abajo hasta la cresta (el alto que va a dañar) mientras dura el aviso, tenue.
      const p = Phaser.Math.Clamp((this.clock - this.smokeT0) / this.smokeWarnMs, 0, 1);
      rise = S.riseFrom * (1 - Phaser.Math.Easing.Sine.Out(p));
      alpha = S.warnAlpha * Phaser.Math.Clamp((this.clock - this.smokeT0) / 400, 0, 1);
    } else if (this.smokeState === 'on') {
      alpha = 1;
    } else {
      alpha = Phaser.Math.Clamp(ref.alpha / SMOKE_REF_ALPHA, 0, 1);
    }
    const dt = deltaMs / 1000;
    const bob = Math.sin((this.clock / S.bob.periodMs) * Math.PI * 2) * S.bob.amp;
    const floor = this.src.floorY;
    const crest = floor + rise - CFG.smokeTiles * TILE;
    this.placeStrip(this.smokeBack, 0, S.scroll[0] * dt, crest + bob - S.fringeBack, alpha);
    this.placeStrip(this.smokeFront, 1, S.scroll[1] * dt, crest - S.fringeFront, alpha);
    // Jirones que suben de la cresta (no con «Destellos» apagado).
    if (fx && (this.smokeState === 'on' || this.smokeState === 'warn')) {
      this.smokeWispMs += deltaMs;
      while (this.smokeWispMs >= S.wisps.everyMs) {
        this.smokeWispMs -= S.wisps.everyMs;
        const x = this.src.arena.left + Math.random() * this.src.arena.width;
        this.smokeWisps.emitParticleAt(x, floor + rise - CFG.smokeTiles * TILE - 2);
      }
    }
  }

  private updateBeam(deltaMs: number, fx: boolean): void {
    const ref = this.src.beam;
    if (!ref.visible) {
      if (this.beam.visible) this.beam.setVisible(false);
      return;
    }
    if (fx) {
      this.beamFlickerMs += deltaMs;
      if (this.beamFlickerMs >= FX.beam.flickerMs) {
        this.beamFlickerMs = 0;
        this.beamVariant = (this.beamVariant + 1) % FX.beam.variants;
      }
    }
    const h = Math.min(this.beamH, Math.round(ref.height * FX.detail));
    const w = Math.round(FX.beam.width * FX.detail);
    this.beam
      .setFrame(FX_FRAMES.beam(this.beamVariant))
      .setCrop(0, this.beamH - h, w, h)
      .setPosition(ref.x, ref.y + ref.height)
      .setAlpha(Math.min(1, ref.alpha / 0.9))
      .setVisible(true);
  }

  /** Dónde se apoya el dibujo del eco (y del mundo del origen). */
  private echoY(id: string, e: Phaser.GameObjects.Ellipse): number {
    if (id === 'echo_mboi') return this.src.floorY + FX.echo.mboiSink;
    if (id === 'echo_jasy') return e.y + e.height / 2 + 1;
    return e.y;
  }

  private updateEchoes(deltaMs: number, fx: boolean): void {
    const px = this.src.playerX();
    for (const [id, l] of Object.entries(this.echoLooks)) {
      const e = this.src.echoes[id];
      const s = l.sprite;
      if (!e.visible) {
        if (s.visible) s.setVisible(false);
        l.lastX = e.x;
        continue;
      }
      // Miran a Kerana (las hojas miran a la izquierda); la serpiente, hacia donde barre.
      const moving = e.x - l.lastX;
      const faceRight = id === 'echo_mboi' && Math.abs(moving) > 0.05 ? moving > 0 : px > e.x;
      l.lastX = e.x;
      s.setPosition(e.x, this.echoY(id, e))
        .setOrigin(0.5, l.originY)
        .setFlipX(faceRight)
        .setAlpha(Math.min(1, e.alpha / ECHO_REF_ALPHA))
        .setVisible(true);
      // Humo que se desprende de la sombra.
      if (fx && e.alpha > 0.3) {
        l.wispMs += deltaMs;
        while (l.wispMs >= FX.echo.wispEveryMs) {
          l.wispMs -= FX.echo.wispEveryMs;
          const b = s.getBounds();
          this.echoWisps.emitParticleAt(b.x + Math.random() * b.width, b.y + b.height * (0.15 + Math.random() * 0.5));
        }
      }
    }
    // La banda que arrastra la serpiente: la caja de la barrida, tenue en el aviso y espesa mientras barre.
    const band = this.sweepBand;
    const mboi = this.src.echoes.echo_mboi;
    if (band && mboi) {
      const sweeping = this.src.sweeping();
      if (mboi.visible) band.setPosition(mboi.x, this.src.floorY).setAlpha((sweeping ? 1 : 0.4) * Math.min(1, mboi.alpha / ECHO_REF_ALPHA)).setVisible(true);
      else if (band.visible) band.setVisible(false);
    }
  }

  private updateTrue(): void {
    const fx = this.flashes();
    const core = this.src.core;
    const G = FX.trueGlow;
    if (!core.visible) {
      if (this.halo.visible) this.halo.setVisible(false);
      if (this.rim?.visible) this.rim.setVisible(false);
      return;
    }
    const breath = fx ? G.breath[0] + (G.breath[1] - G.breath[0]) * (0.5 + 0.5 * Math.sin((this.clock / G.breathMs) * Math.PI * 2)) : 1;
    const a = Math.min(1, core.alpha / 0.85);
    this.halo
      .setPosition(core.x, core.y)
      .setScale(core.scaleX * K)
      .setAlpha(a * breath)
      .setVisible(true);
    const t = this.src.trueSprite;
    if (this.rim && t) {
      this.rim
        .setFrame(t.frame.name)
        .setPosition(t.x, t.y)
        .setOrigin(t.originX, t.originY)
        .setScale(t.scaleX, t.scaleY)
        .setFlipX(t.flipX)
        .setAngle(t.angle)
        .setAlpha(t.alpha)
        .setVisible(t.visible);
    }
  }
}
