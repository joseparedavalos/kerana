import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/fonts';
import { ANIMS_SUFFIX, PLAYER_KEY, PLAYER_PLACEHOLDER_KEY } from '../assets/manifest';
import type { StorySlide } from '../data/story';
import { queueBackgrounds } from '../assets/backgrounds';
import { AudioManager } from '../systems/AudioManager';
import { addDawn, addEichu, addNightSky } from '../systems/Backdrops';
import { t } from '../i18n';
import { SaveManager } from '../systems/SaveManager';
import { charsToShow } from '../systems/textReveal';
import { InputManager, inputDevices } from '../systems/InputManager';
import { setupView, VIEW } from '../systems/View';
import { paintRays, paintSoftGlow } from '../systems/glowPaint';
import { uploadAtlas } from '../systems/pixelArt';
import { paintStoryGround } from '../systems/storyPaint';
import { paintStar } from './title/titlePaint';

const HOLD_TO_SKIP_MS = 500;
/** Pulido para Steam: fundido a negro entre diapositivas (cada mitad). */
const SLIDE_FADE_MS = 220;
/** Contorno del texto, como el menú de la portada. */
const TEXT_STROKE = '#1a0c22';
/** S134: el arte del prólogo (piso, pasto y la luz de la mano), en un atlas. */
const STORY_ATLAS = 'story_art';
/** Filas de pasto sobre la tierra del piso y alto de la tierra (unidades). */
const STORY_GROUND_RISE = 8;
const STORY_GROUND_DEPTH = 14;

function ensureStoryArt(scene: Phaser.Scene, width: number): void {
  uploadAtlas(
    scene,
    STORY_ATLAS,
    [
      { name: 'ground', px: paintStoryGround(Math.ceil(width), STORY_GROUND_RISE, STORY_GROUND_DEPTH) },
      { name: 'hand_glow', px: paintSoftGlow(34, 0xf2c14e, 200, 1.3, 1.1) },
      { name: 'hand_rays', px: paintRays(44, 12, 0xf6d070) },
      { name: 'hand_core', px: paintStar(6, 0xf2c14e) },
    ],
    1024,
  );
}
/** Franja del texto sobre una imagen: alto al centro, alto abajo (entra el texto de 3 líneas y la ayuda) y centro del texto sobre el borde de abajo. */
const BAND_HEIGHT = 90;
const BAND_BOTTOM_HEIGHT = 112;
const BAND_BOTTOM_TEXT_Y = 60;

// Diapositivas genéricas (GDD §8.3): prólogo y final. Recibe `slides` y a qué escena ir al terminar.
export class StoryScene extends Phaser.Scene {
  private inputs!: InputManager;
  private slides: StorySlide[] = [];
  private nextScene = 'Map';
  private nextData?: object;
  private backdrop: Phaser.GameObjects.GameObject[] = [];
  private band!: Phaser.GameObjects.Rectangle;
  private index = -1;
  private fullText = '';
  private shownChars = 0;
  private charTimerMs = 0;
  private holdMs = 0;
  private touchAdvance = false;
  private text!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private skip!: Phaser.GameObjects.Text;

  private skipReady = false;
  private transitioning = false;

  constructor() {
    super('Story');
  }

  init(data: { slides: StorySlide[]; nextScene: string; nextData?: object }): void {
    this.slides = data.slides;
    this.nextScene = data.nextScene;
    this.nextData = data.nextData;
    this.backdrop = [];
    this.index = -1;
    this.holdMs = 0;
    // La instancia se reusa (prólogo, llegada de Tau, final): el salto vuelve a esperar (S38).
    this.skipReady = false;
    this.touchAdvance = false;
    this.transitioning = false;
  }

  /** Solo las imágenes de estas diapositivas. */
  preload(): void {
    queueBackgrounds(this, this.slides.map((s) => s.imageKey));
  }

  create(): void {
    setupView(this);
    // El prólogo y el final, con el canto de Eichu; la llegada de Tau ya suena a Yvága.
    const next = (this.nextData as { levelId?: string } | undefined)?.levelId;
    AudioManager.music(next === 'yvaga' ? 'yvaga' : 'title');
    const { width, height } = VIEW;
    this.inputs = new InputManager(this);
    this.add.rectangle(0, 0, width, height, 0x1b1a2e).setOrigin(0);
    // Franja para leer el texto sobre una imagen.
    this.band = this.add.rectangle(0, height / 2, width, BAND_HEIGHT, 0x1b1a2e, 0.75).setOrigin(0, 0.5).setDepth(1).setVisible(false);
    this.text = this.add
      .text(width / 2, height / 2, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#F2EEE3',
        wordWrap: { width: width - 140 },
        align: 'center',
        lineSpacing: 6,
        stroke: TEXT_STROKE,
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setDepth(2);
    this.hint = this.add
      .text(width / 2, height - 12, '', { fontFamily: FONT_FAMILY, fontSize: '9px', color: '#CFE3F2', stroke: TEXT_STROKE, strokeThickness: 2, resolution: 2 })
      .setOrigin(0.5)
      .setDepth(2);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => SaveManager.persist());
    this.add.zone(width / 2, height / 2, width, height).setInteractive().on('pointerdown', () => {
      this.touchAdvance = true;
    });
    // Saltar siempre visible: en el celular no hay botón de pausa durante la historia.
    this.skip = this.add
      .text(width - 12, 12, t('story.skip'), { fontFamily: FONT_FAMILY, fontSize: '11px', color: '#F2C14E', stroke: TEXT_STROKE, strokeThickness: 2, resolution: 2 })
      .setOrigin(1, 0)
      .setDepth(3)
      .setInteractive({ useHandCursor: true });
    this.skip.on('pointerdown', () => {
      if (this.skipReady) this.finish();
    });
    this.time.delayedCall(600, () => {
      this.skipReady = true;
    });
    this.advanceSlide();
    this.cameras.main.fadeIn(SLIDE_FADE_MS * 2, 0, 0, 0);
  }

  override update(_time: number, delta: number): void {
    this.inputs.update();
    SaveManager.addPlayTime(delta);
    const advance = this.skipReady && (this.inputs.justPressed('jump') || this.inputs.justPressed('attack') || this.touchAdvance);
    this.touchAdvance = false;

    if (this.skipReady && this.inputs.isDown('pause')) {
      this.holdMs += delta;
      if (this.holdMs >= HOLD_TO_SKIP_MS) {
        this.finish();
        return;
      }
    } else {
      this.holdMs = 0;
    }

    if (this.transitioning) return;

    if (this.shownChars < this.fullText.length) {
      this.charTimerMs += delta;
      const chars = charsToShow(this.charTimerMs, SaveManager.current.settings.textSpeed);
      this.shownChars = advance ? this.fullText.length : Math.min(this.fullText.length, Math.max(this.shownChars, chars));
      this.text.setText(this.fullText.slice(0, this.shownChars));
      return;
    }

    // S63: en el celular se avanza tocando la pantalla (en el prólogo no hay botones en pantalla).
    this.hint.setText(inputDevices().current === 'touch' ? t('story.advance_hint_touch') : t('story.advance_hint', { key: this.inputs.label('attack') }));
    if (advance) this.fadeToNextSlide();
  }

  /** Fundido corto a negro, cambia la diapositiva y vuelve. La última sale con el fundido hacia la escena siguiente. */
  private fadeToNextSlide(): void {
    const camera = this.cameras.main;
    this.transitioning = true;
    this.hint.setText('');
    camera.fadeOut(SLIDE_FADE_MS, 0, 0, 0);
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.transitioning = false;
      this.advanceSlide();
      if (this.index < this.slides.length) camera.fadeIn(SLIDE_FADE_MS, 0, 0, 0);
    });
  }

  private advanceSlide(): void {
    this.index++;
    if (this.index >= this.slides.length) {
      this.finish();
      return;
    }
    const slide = this.slides[this.index];
    this.showBackdrop(slide);
    this.fullText = t(slide.textKey);
    this.shownChars = 0;
    this.charTimerMs = 0;
    this.text.setText('');
    this.hint.setText('');
  }

  /** Imagen (o su placeholder), cielo de noche y Eichu de la diapositiva; la franja no tapa lo principal. */
  private showBackdrop(slide: StorySlide): void {
    const { width, height } = VIEW;
    for (const part of this.backdrop) {
      this.tweens.killTweensOf(part);
      part.destroy();
    }
    this.backdrop = [];
    if (slide.imageKey) this.backdrop.push(...addDawn(this, slide.imageKey, width, height));
    else if (slide.night) this.backdrop.push(...addNightSky(this, width, height));
    if (slide.eichu) this.backdrop.push(...addEichu(this, slide.eichu, width, height));
    if (slide.figures) this.backdrop.push(...this.addFigures(slide.figures, width, height));

    const bottom = slide.band === 'bottom';
    const bandHeight = bottom ? BAND_BOTTOM_HEIGHT : BAND_HEIGHT;
    this.band.setVisible(slide.imageKey !== undefined || bottom).setSize(width, bandHeight).setY(bottom ? height - bandHeight / 2 : height / 2);
    this.text.setY(bottom ? height - BAND_BOTTOM_TEXT_Y : height / 2);
  }

  /** Sprites del prólogo, parados sobre la franja del texto. Kerana y Tau miran a la derecha. */
  private addFigures(kind: NonNullable<StorySlide['figures']>, width: number, height: number): Phaser.GameObjects.GameObject[] {
    const feet = height - BAND_BOTTOM_HEIGHT + 6;
    const parts: Phaser.GameObjects.GameObject[] = [];
    // S134: el piso de noche en pixel art, con el borde de pasto y las matas que asoman (`storyPaint`).
    ensureStoryArt(this, width);
    parts.push(this.add.image(0, feet - 4 - STORY_GROUND_RISE, STORY_ATLAS, 'ground').setOrigin(0, 0).setDepth(0));
    // Pulido para Steam: la creación del mundo (diapositiva 1) es solo la tierra bajo Eichu, todavía sin Kerana.
    if (kind === 'land') return parts;

    const keranaX = kind === 'taken' || kind === 'asleep' ? width * 0.58 : kind === 'wake' ? width * 0.42 : width * 0.3;
    // Las hojas de Kerana y de Tau miran a la derecha. En el rapto se miran.
    const keranaFacesRight = kind !== 'taken';
    const kerana = this.placeFigure(PLAYER_KEY, `${PLAYER_KEY}_idle`, keranaX, feet, keranaFacesRight);
    if (kerana) parts.push(kerana);

    if (kind === 'asleep') {
      // «Tau durmió a Kerana con un hechizo»: Kerana acostada y apagada, con el «Zzz» del nivel, y Tau de pie.
      if (kerana) {
        kerana.stop();
        kerana.setOrigin(0.5, 0.5).setAngle(-90).setTint(0x8f96c4);
        kerana.setY(feet - kerana.displayWidth * 0.3);
        const zzz = this.add
          .text(kerana.x + kerana.displayHeight * 0.3, kerana.y - kerana.displayWidth * 0.5, t('status.zzz'), {
            fontFamily: FONT_FAMILY,
            fontSize: '10px',
            color: '#CFE3F2',
            stroke: TEXT_STROKE,
            strokeThickness: 2,
            resolution: 2,
          })
          .setOrigin(0.5)
          .setDepth(0);
        this.tweens.add({ targets: zzz, y: zzz.y - 6, alpha: 0.4, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        parts.push(zzz);
      }
      const tau = this.placeFigure('tau_disguise', 'tau_disguise_idle', width * 0.38, feet, true, 1.08);
      if (tau) parts.push(tau);
    }

    if (kind === 'taken') {
      // El cuadro de Tau es más chico: sin este factor queda a la mitad de Kerana.
      const tau = this.placeFigure('tau_disguise', 'tau_disguise_idle', width * 0.38, feet, true, 1.08);
      if (tau) parts.push(tau);
    }

    if (kind === 'wake' && kerana) {
      const handX = kerana.x + (kerana.flipX ? -1 : 1) * kerana.displayWidth * 0.16;
      const handY = kerana.y - kerana.displayHeight * 0.42;
      // S134: la luz de Angatupyry en la mano: un halo cálido en escalones, rayos suaves que giran despacio y una
      // estrellita en el centro. Respira; con «Destellos» apagado, quieta.
      const K = 2;
      const glow = this.add.image(handX, handY, STORY_ATLAS, 'hand_glow').setScale(1 / K).setBlendMode(Phaser.BlendModes.ADD).setDepth(0);
      const rays = this.add.image(handX, handY, STORY_ATLAS, 'hand_rays').setScale(1 / K).setBlendMode(Phaser.BlendModes.ADD).setDepth(0);
      const core = this.add.image(handX, handY, STORY_ATLAS, 'hand_core').setScale(1 / K).setBlendMode(Phaser.BlendModes.ADD).setDepth(0);
      if (SaveManager.current.settings.flashes) {
        this.tweens.add({ targets: glow, alpha: 0.7, scale: 0.92 / K, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.tweens.add({ targets: rays, angle: 360, duration: 24000, repeat: -1 });
        this.tweens.add({ targets: rays, alpha: 0.6, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      }
      parts.push(glow, rays, core);
    }
    return parts;
  }

  /** Un sprite ya cargado. Las hojas miran a la derecha: `flipX` solo si tiene que mirar a la izquierda. */
  private placeFigure(
    key: string,
    anim: string,
    x: number,
    feet: number,
    facesRight: boolean,
    scale?: number,
  ): Phaser.GameObjects.Sprite | null {
    const animated = this.textures.exists(key) && this.anims.exists(anim);
    const texture = animated ? key : key === PLAYER_KEY && this.textures.exists(PLAYER_PLACEHOLDER_KEY) ? PLAYER_PLACEHOLDER_KEY : null;
    if (!texture) return null;
    const sprite = this.add.sprite(x, feet, texture).setOrigin(0.5, 1).setDepth(0).setFlipX(!facesRight);
    if (animated) {
      const meta = this.cache.json.get(key + ANIMS_SUFFIX) as { detail?: number } | undefined;
      sprite.setScale(scale ?? 1.5 / (meta?.detail ?? 2));
      sprite.play(anim);
    } else {
      sprite.setScale(scale ?? 2);
    }
    return sprite;
  }

  private finish(): void {
    this.scene.start(this.nextScene, this.nextData);
  }
}
