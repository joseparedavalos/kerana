import Phaser from 'phaser';
import { t } from '../i18n';
import { AudioManager } from '../systems/AudioManager';
import { InputManager, inputDevices } from '../systems/InputManager';
import { formatPlayTime, SaveManager } from '../systems/SaveManager';
import { setupView, VIEW } from '../systems/View';
import { addMenuBackdrop, addMenuHeading, addMenuPanel, menuText, queueMenuSky } from './menu/MenuLook';

const GOLD = '#F2C14E';
const INK = '#F2EEE3';
const MUTED = '#CFE3F2';
const ROW_HEIGHT = 17;
/** Hueco entre el rol y el nombre, y margen a cada lado dentro del panel. */
const COLUMN_GAP = 16;
const PANEL_PAD_X = 22;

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

  preload(): void {
    queueMenuSky(this);
  }

  create(): void {
    setupView(this);
    AudioManager.music('credits');
    const { width, height } = VIEW;
    const cx = width / 2;
    this.inputs = new InputManager(this);
    addMenuBackdrop(this, 0.55);

    addMenuHeading(this, cx, 28, t('game.title'), 18);
    this.label(cx, 56, t('credits.by'), INK, 11).setOrigin(0.5);

    // Las dos columnas se miden en cada idioma: el panel se ajusta a la fila más larga y el bloque queda centrado
    // (con un ancho fijo, «Jose Paredes, con Gemini (Lyria)» se salía por la derecha).
    const top = 84;
    const roles = ROWS.map(([role], i) => this.label(0, top + i * ROW_HEIGHT, t(role), MUTED, 10).setOrigin(1, 0.5));
    const values = ROWS.map(([, value], i) =>
      this.label(0, top + i * ROW_HEIGHT, value.startsWith('credits.') ? t(value) : value, INK, 10).setOrigin(0, 0.5),
    );
    const roleWidth = Math.max(...roles.map((text) => text.width));
    const valueWidth = Math.max(...values.map((text) => text.width));
    const blockWidth = roleWidth + COLUMN_GAP + valueWidth;
    const split = Math.round(cx - blockWidth / 2 + roleWidth);
    roles.forEach((text) => text.setX(split - COLUMN_GAP / 2));
    values.forEach((text) => text.setX(split + COLUMN_GAP / 2));
    const panelWidth = Math.min(width - 16, Math.ceil(blockWidth) + PANEL_PAD_X * 2);
    addMenuPanel(this, cx, top + ((ROWS.length - 1) * ROW_HEIGHT) / 2, panelWidth, ROWS.length * ROW_HEIGHT + 16);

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
    return menuText(this, x, y, text, size, color);
  }
}
