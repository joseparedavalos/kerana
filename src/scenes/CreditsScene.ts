import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/fonts';
import { t } from '../i18n';
import { AudioManager } from '../systems/AudioManager';
import { InputManager, inputDevices } from '../systems/InputManager';
import { formatPlayTime, SaveManager } from '../systems/SaveManager';
import { setupView, VIEW } from '../systems/View';

const GOLD = '#F2C14E';
const INK = '#F2EEE3';
const MUTED = '#CFE3F2';
/** Píxeles de textura por píxel del texto (con el zoom 2, nítido; como el menú del título). */
const TEXT_RESOLUTION = 2;
const ROW_HEIGHT = 17;

/** Cada fila: el rol (clave de i18n) y lo que va al lado (un nombre propio o, si empieza con «credits.», otra clave). */
const ROWS: ReadonlyArray<readonly [string, string]> = [
  ['credits.role_direction', 'Jose Paredes'],
  ['credits.role_writing', 'Jose Paredes'],
  ['credits.role_design', 'Jose Paredes'],
  ['credits.role_music', 'credits.music_value'],
  ['credits.role_sfx', 'Kenney · ZzFX (Frank Force)'],
  ['credits.role_font', 'Noto Sans Mono (SIL OFL 1.1)'],
  ['credits.role_engine', 'Phaser 4'],
];

// Créditos (GDD §8.9: con todo lo que lleva el juego, como pide CREDITS.md). Se llega del título y del final.
export class CreditsScene extends Phaser.Scene {
  private inputs!: InputManager;

  constructor() {
    super('Credits');
  }

  create(): void {
    setupView(this);
    AudioManager.music('credits');
    const { width, height } = VIEW;
    const cx = width / 2;
    this.inputs = new InputManager(this);
    this.add.rectangle(0, 0, width, height, 0x1b1a2e).setOrigin(0);

    this.label(cx, 30, t('game.title'), GOLD, 18).setOrigin(0.5);
    this.label(cx, 50, t('credits.by'), INK, 11).setOrigin(0.5);
    this.add.rectangle(cx, 64, 160, 1, 0xf2c14e, 0.5);

    const top = 82;
    ROWS.forEach(([role, value], i) => {
      const y = top + i * ROW_HEIGHT;
      this.label(cx - 8, y, t(role), MUTED, 10).setOrigin(1, 0.5);
      this.label(cx + 8, y, value.startsWith('credits.') ? t(value) : value, INK, 10).setOrigin(0, 0.5);
    });

    const after = top + ROWS.length * ROW_HEIGHT + 14;
    this.label(cx, after, t('credits.thanks_playing'), GOLD, 12).setOrigin(0.5);
    this.label(cx, after + 20, t('credits.play_time', { time: formatPlayTime(SaveManager.current.playTimeMs) }), MUTED, 10).setOrigin(0.5);

    const hint = inputDevices().current === 'touch' ? t('credits.back_hint_touch') : t('credits.back_hint', { key: this.inputs.label('pause') });
    this.label(cx, height - 18, hint, MUTED, 9).setOrigin(0.5);
    this.add.zone(cx, height / 2, width, height).setInteractive().on('pointerdown', () => this.scene.start('Title'));
  }

  override update(): void {
    this.inputs.update();
    if (this.inputs.justPressed('pause') || this.inputs.justPressed('confirm')) this.scene.start('Title');
  }

  private label(x: number, y: number, text: string, color: string, size: number): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, { fontFamily: FONT_FAMILY, fontSize: `${size}px`, color, resolution: TEXT_RESOLUTION });
  }
}
