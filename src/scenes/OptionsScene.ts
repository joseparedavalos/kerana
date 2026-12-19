import Phaser from 'phaser';
import { t } from '../i18n';
import { LANG_NAMES } from '../i18n/lang';
import { AudioManager } from '../systems/AudioManager';
import { InputManager, inputDevices } from '../systems/InputManager';
import { SaveManager, type SaveSettings } from '../systems/SaveManager';
import { canToggleFullscreen, isFullscreen, toggleFullscreen } from '../systems/desktopShell';
import { wantsTouch } from '../systems/touchMode';
import { setupView, VIEW } from '../systems/View';
import { addMenuBackdrop, addMenuHeading, addMenuPanel, MENU_COLORS, MenuMarker, menuText, queueMenuSky } from './menu/MenuLook';

// Opciones (GDD §8.6): volumen, idioma, modo asistido, sacudida, destellos, velocidad del texto y borrar partida.
type Row = { labelKey: string; valueText: () => string; onChange: (dir: 1 | -1) => void };

const ROW_HEIGHT = 18;
const PANEL_WIDTH = 360;
const PANEL_TOP = 52;
const PANEL_PAD = 9;
/** Margen del rótulo y del valor dentro del panel (la estrellita va a la izquierda del rótulo). */
const ROW_INSET = 30;
const ERASE_CONFIRM_WINDOW_MS = 3000;

export class OptionsScene extends Phaser.Scene {
  private inputs!: InputManager;
  private returnScene = 'Title';
  private rows: Row[] = [];
  private labels: Phaser.GameObjects.Text[] = [];
  private values: Phaser.GameObjects.Text[] = [];
  private hint!: Phaser.GameObjects.Text;
  private marker!: MenuMarker;
  private selected = 0;
  private eraseArmedUntil = 0;

  constructor() {
    super('Options');
  }

  init(data: { returnScene?: string }): void {
    this.returnScene = data.returnScene ?? 'Title';
    this.selected = 0;
    this.eraseArmedUntil = 0;
  }

  preload(): void {
    queueMenuSky(this);
  }

  create(): void {
    setupView(this);
    const { width, height } = VIEW;
    const cx = width / 2;
    this.inputs = new InputManager(this);
    addMenuBackdrop(this);
    addMenuHeading(this, cx, 26, t('options.title'));

    this.rows = this.buildRows();
    const panelHeight = this.rows.length * ROW_HEIGHT + PANEL_PAD * 2;
    addMenuPanel(this, cx, PANEL_TOP + panelHeight / 2, PANEL_WIDTH, panelHeight);
    const left = cx - PANEL_WIDTH / 2 + ROW_INSET;
    const right = cx + PANEL_WIDTH / 2 - ROW_INSET + 8;
    this.labels = [];
    this.values = [];
    this.rows.forEach((row, i) => {
      const y = PANEL_TOP + PANEL_PAD + ROW_HEIGHT / 2 + i * ROW_HEIGHT;
      this.labels.push(menuText(this, left, y, '', 11).setOrigin(0, 0.5));
      this.values.push(menuText(this, right, y, '', 11).setOrigin(1, 0.5));
      // Toda la fila se toca, no solo las letras.
      this.add
        .zone(cx, y, PANEL_WIDTH - 8, ROW_HEIGHT)
        .setInteractive()
        .on('pointerdown', () => {
          this.selected = i;
          row.onChange(1);
        });
    });
    this.hint = menuText(this, cx, height - 16, '', 9, MENU_COLORS.muted).setOrigin(0.5);
    this.marker = new MenuMarker(this);
    this.refresh();
  }

  override update(_time: number, delta: number): void {
    this.inputs.update();
    if (this.eraseArmedUntil > 0 && this.time.now > this.eraseArmedUntil) {
      this.eraseArmedUntil = 0;
      this.refresh();
    }
    if (this.inputs.justPressed('down')) {
      this.selected = (this.selected + 1) % this.rows.length;
      AudioManager.play('uiMove');
    } else if (this.inputs.justPressed('up')) {
      this.selected = (this.selected - 1 + this.rows.length) % this.rows.length;
      AudioManager.play('uiMove');
    } else if (this.inputs.justPressed('right')) this.rows[this.selected].onChange(1);
    else if (this.inputs.justPressed('left')) this.rows[this.selected].onChange(-1);
    else if (this.inputs.justPressed('confirm')) this.rows[this.selected].onChange(1);
    else if (this.inputs.justPressed('pause')) {
      AudioManager.play('uiBack');
      this.scene.start(this.returnScene);
      return;
    }
    void delta;
    this.refresh();
  }

  private setting<K extends keyof SaveSettings>(key: K, value: SaveSettings[K]): void {
    SaveManager.updateSettings({ [key]: value } as Partial<SaveSettings>);
    // Los volúmenes se oyen al cambiarlos: la música enseguida, y un efecto de muestra.
    if (key === 'music') AudioManager.refreshVolumes();
    AudioManager.play('uiConfirm');
  }

  private buildRows(): Row[] {
    const s = () => SaveManager.current.settings;
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    return [
      {
        labelKey: 'options.music',
        valueText: () => pct(s().music),
        onChange: (d) => this.setting('music', Phaser.Math.Clamp(s().music + d * 0.1, 0, 1)),
      },
      {
        labelKey: 'options.sfx',
        valueText: () => pct(s().sfx),
        onChange: (d) => this.setting('sfx', Phaser.Math.Clamp(s().sfx + d * 0.1, 0, 1)),
      },
      {
        labelKey: 'options.lang',
        valueText: () => LANG_NAMES[s().lang],
        onChange: () => this.setting('lang', ({ es: 'en', en: 'pt', pt: 'es' } as const)[s().lang]),
      },
      // Steam pide poder cambiarla desde el juego; la app de escritorio la recuerda al volver a abrir.
      ...(canToggleFullscreen()
        ? [
            {
              labelKey: 'options.fullscreen',
              valueText: () => t(isFullscreen() ? 'options.on' : 'options.off'),
              onChange: () => {
                toggleFullscreen();
                AudioManager.play('uiConfirm');
              },
            },
          ]
        : []),
      {
        labelKey: 'options.assist',
        valueText: () => t(s().assist ? 'options.on' : 'options.off'),
        onChange: () => this.setting('assist', !s().assist),
      },
      {
        labelKey: 'options.auto_attack',
        valueText: () => t(s().autoAttack ? 'options.on' : 'options.off'),
        onChange: () => this.setting('autoAttack', !s().autoAttack),
      },
      // Mover los botones en pantalla solo tiene sentido si se ven (en la PC o la Steam Deck, desde el primer toque).
      ...(wantsTouch()
        ? [
            {
              labelKey: 'options.buttons',
              valueText: () => '',
              onChange: () => this.scene.start('Buttons', { optionsReturn: this.returnScene }),
            },
          ]
        : []),
      {
        labelKey: 'options.shake',
        valueText: () => t(s().shake ? 'options.on' : 'options.off'),
        onChange: () => this.setting('shake', !s().shake),
      },
      {
        labelKey: 'options.flashes',
        valueText: () => t(s().flashes ? 'options.on' : 'options.off'),
        onChange: () => this.setting('flashes', !s().flashes),
      },
      {
        labelKey: 'options.text_speed',
        valueText: () => t(`options.text_speed.${(['slow', 'normal', 'fast'] as const)[s().textSpeed - 1]}`),
        onChange: (d) => this.setting('textSpeed', (((s().textSpeed - 1 + d + 3) % 3) + 1) as SaveSettings['textSpeed']),
      },
      {
        labelKey: 'options.erase_save',
        valueText: () => '',
        onChange: () => this.onEraseChange(),
      },
      { labelKey: 'options.back', valueText: () => '', onChange: () => this.scene.start(this.returnScene) },
    ];
  }

  private onEraseChange(): void {
    if (this.eraseArmedUntil > 0) {
      SaveManager.startNewGame();
      this.eraseArmedUntil = 0;
      this.scene.start('Title');
      return;
    }
    this.eraseArmedUntil = this.time.now + ERASE_CONFIRM_WINDOW_MS;
  }

  private refresh(): void {
    this.rows.forEach((row, i) => {
      const on = i === this.selected;
      const color = on ? MENU_COLORS.selected : MENU_COLORS.ink;
      this.labels[i].setText(t(row.labelKey)).setColor(color);
      this.values[i].setText(row.valueText()).setColor(on ? MENU_COLORS.selected : MENU_COLORS.muted);
    });
    this.marker.mark(this.labels[this.selected] ?? null);
    this.hint.setText(this.hintText());
  }

  /** Abajo: cómo se usa la pantalla, o el aviso de borrar partida mientras espera la confirmación. */
  private hintText(): string {
    const touch = inputDevices().current === 'touch';
    if (this.eraseArmedUntil > 0) return touch ? t('options.erase_confirm_touch') : t('options.erase_confirm', { key: this.inputs.label('confirm') });
    if (touch) return t('options.hint_touch');
    return t('options.hint', { change: `${this.inputs.label('left')} ${this.inputs.label('right')}`, back: this.inputs.label('pause') });
  }
}
