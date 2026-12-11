import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/fonts';
import { t } from '../i18n';
import { LANG_NAMES } from '../i18n/lang';
import { AudioManager } from '../systems/AudioManager';
import { InputManager, inputDevices } from '../systems/InputManager';
import { SaveManager, type SaveSettings } from '../systems/SaveManager';
import { canToggleFullscreen, isFullscreen, toggleFullscreen } from '../systems/desktopShell';
import { centerHitArea } from '../systems/hitArea';
import { wantsTouch } from '../systems/touchMode';
import { setupView, VIEW } from '../systems/View';

// Opciones (GDD §8.6): volumen, idioma, modo asistido, sacudida, destellos, velocidad del texto y borrar partida.
type Row = { labelKey: string; valueText: () => string; onChange: (dir: 1 | -1) => void };

const ROW_HEIGHT = 20;
const ERASE_CONFIRM_WINDOW_MS = 3000;

export class OptionsScene extends Phaser.Scene {
  private inputs!: InputManager;
  private returnScene = 'Title';
  private rows: Row[] = [];
  private texts: Phaser.GameObjects.Text[] = [];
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

  create(): void {
    setupView(this);
    const { width, height } = VIEW;
    this.inputs = new InputManager(this);
    this.add.rectangle(0, 0, width, height, 0x1b1a2e).setOrigin(0);
    this.add.text(width / 2, 24, t('options.title'), { fontFamily: FONT_FAMILY, fontSize: '16px', color: '#F2C14E', resolution: 2 }).setOrigin(0.5);

    this.rows = this.buildRows();
    const startY = 48;
    this.texts = this.rows.map((row, i) => {
      const text = this.add
        .text(width / 2, startY + i * ROW_HEIGHT, '', { fontFamily: FONT_FAMILY, fontSize: '11px', color: '#F2EEE3', resolution: 2 })
        .setOrigin(0.5);
      text.setInteractive();
      text.on('pointerdown', () => row.onChange(1));
      return text;
    });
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
        valueText: () => {
          if (this.eraseArmedUntil <= 0) return '';
          return inputDevices().current === 'touch' ? t('options.erase_confirm_touch') : t('options.erase_confirm', { key: this.inputs.label('confirm') });
        },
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
      const label = t(row.labelKey);
      const value = row.valueText();
      const line = value ? `${label}: ${value}` : label;
      const text = this.texts[i];
      text.setText(i === this.selected ? `> ${line}` : line);
      text.setColor(i === this.selected ? '#F2C14E' : '#F2EEE3');
      // El texto cambia de ancho (valor, «> »): la zona de clic lo sigue.
      centerHitArea(text, 280, 22);
    });
  }
}
