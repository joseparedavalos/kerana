import Phaser from 'phaser';
import { FONT_FAMILY } from '../config/fonts';
import { t } from '../i18n';
import { AudioManager } from '../systems/AudioManager';
import { EventBus, GameEvents } from '../systems/EventBus';
import { inputDevices, InputManager } from '../systems/InputManager';
import { canQuitGame, quitGame } from '../systems/desktopShell';
import { centerHitArea } from '../systems/hitArea';
import { setupView, VIEW } from '../systems/View';

// Pausa (GDD §8.6): Continuar · (Volver a buscar chipas, S36) · Volver al último fuego (S39; antes «Reiniciar desde el fuego») · Opciones · (Botones, S90, solo en táctil) · Salir al mapa · (Salir del juego, solo en escritorio).
export class PauseScene extends Phaser.Scene {
  private inputs!: InputManager;
  private items: { labelKey: string; action: () => void }[] = [];
  private texts: Phaser.GameObjects.Text[] = [];
  private selected = 0;

  constructor() {
    super('Pause');
  }

  create(): void {
    setupView(this);
    const { width, height } = VIEW;
    this.inputs = new InputManager(this);
    this.add.rectangle(0, 0, width, height, 0x1b1a2e, 0.85).setOrigin(0);
    this.add.text(width / 2, height / 2 - 70, t('pause.title'), { fontFamily: FONT_FAMILY, fontSize: '16px', color: '#F2C14E' }).setOrigin(0.5);

    this.items = [
      { labelKey: 'pause.continue', action: () => this.resumeLevel() },
      // S36: volver a buscar las chipas que faltan (S39: en cualquier punto del nivel con la puerta cerrada, no solo frente a ella).
      ...(this.registry.get('chipaReturn') === true ? [{ labelKey: 'pause.chipa_return', action: () => this.returnForChipas() }] : []),
      { labelKey: 'pause.restart', action: () => this.restart() },
      { labelKey: 'pause.options', action: () => this.scene.start('Options', { returnScene: 'Pause' }) },
      // S90: en el celular, el editor de botones a un toque (es el mismo de Opciones) y al cerrar vuelve acá.
      ...(inputDevices().current === 'touch' ? [{ labelKey: 'pause.buttons', action: () => this.scene.start('Buttons', { returnTo: 'Pause' }) }] : []),
      { labelKey: 'pause.exit_to_map', action: () => this.exitToMap() },
      // Steam pide poder salir desde un menú del juego: solo en la versión de escritorio.
      ...(canQuitGame() ? [{ labelKey: 'pause.quit_game', action: () => quitGame() }] : []),
    ];
    this.selected = 0;
    this.texts = this.items.map((item, i) => {
      const text = this.add
        .text(width / 2, height / 2 - 30 + i * 22, t(item.labelKey), { fontFamily: FONT_FAMILY, fontSize: '12px', color: '#F2EEE3' })
        .setOrigin(0.5);
      centerHitArea(text, 180, 24);
      text.on('pointerdown', () => item.action());
      return text;
    });
    this.refresh();
  }

  override update(): void {
    this.inputs.update();
    if (this.inputs.justPressed('down')) {
      this.selected = (this.selected + 1) % this.items.length;
      AudioManager.play('uiMove');
    } else if (this.inputs.justPressed('up')) {
      this.selected = (this.selected - 1 + this.items.length) % this.items.length;
      AudioManager.play('uiMove');
    } else if (this.inputs.justPressed('confirm') || this.inputs.justPressed('jump')) {
      AudioManager.play('uiConfirm');
      this.items[this.selected].action();
    } else if (this.inputs.justPressed('pause')) {
      AudioManager.play('uiBack');
      this.resumeLevel();
    }
    this.refresh();
  }

  private resumeLevel(): void {
    this.scene.resume('Level');
    this.scene.stop();
  }

  private restart(): void {
    EventBus.emit(GameEvents.restartFromCheckpoint);
    this.resumeLevel();
  }

  private returnForChipas(): void {
    EventBus.emit(GameEvents.returnForChipas);
    this.resumeLevel();
  }

  private exitToMap(): void {
    this.scene.stop('Level');
    this.scene.start('Map');
  }

  private refresh(): void {
    this.texts.forEach((text, i) => text.setColor(i === this.selected ? '#F2C14E' : '#F2EEE3'));
  }
}
