import Phaser from 'phaser';
import { WORLD_LEVELS } from '../data/levels';
import { EICHU_MAP } from '../data/story';
import type { LevelDef } from '../data/types';
import { t } from '../i18n';
import { GAMEPLAY } from '../config/gameplay';
import { AudioManager } from '../systems/AudioManager';
import { addEichu, addNightSky } from '../systems/Backdrops';
import { InputManager } from '../systems/InputManager';
import { formatLevelTime, SaveManager } from '../systems/SaveManager';
import { setupView, VIEW } from '../systems/View';
import { addMenuHeading, addMenuPanel, ensureMenuAtlas, MENU_ATLAS, MENU_COLORS, menuText, STAR_FRAMES } from './menu/MenuLook';

// Mapa del mundo (GDD §8.4): silueta del Paraguay en pixeles, sin departamentos.
// Los nodos usan la latitud y longitud de la tabla. Asunción, Capiatá y Paraguarí
// están a pocos kilómetros: se abren un poco alrededor de ese punto para poder tocarlos.
type NodeState = 'blocked' | 'available' | 'completed';

interface MapNode {
  level: LevelDef;
  x: number;
  y: number;
  dot: Phaser.GameObjects.Arc;
  star?: Phaser.GameObjects.Image;
}

// Contorno simplificado del país (lon, lat). El río Paraguay, el Paraná y el Pilcomayo son el borde.
const OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [-62.685, -22.249], [-62.291, -21.052], [-62.266, -20.514], [-61.786, -19.634], [-60.044, -19.343],
  [-59.115, -19.357], [-58.183, -19.868], [-58.166, -20.177], [-57.871, -20.733], [-57.937, -22.09],
  [-56.882, -22.282], [-56.473, -22.086], [-55.798, -22.357], [-55.611, -22.656], [-55.518, -23.572],
  [-55.401, -23.957], [-55.028, -24.001], [-54.653, -23.84], [-54.293, -24.021], [-54.293, -24.571],
  [-54.429, -25.162], [-54.625, -25.739], [-54.789, -26.622], [-55.696, -27.388], [-56.487, -27.548],
  [-57.61, -27.396], [-58.618, -27.124], [-57.634, -25.604], [-57.777, -25.162], [-58.807, -24.771],
  [-60.029, -24.033], [-60.847, -23.881],
];

const LON0 = -62.685;
const LON1 = -54.293;
const LAT_N = -19.343;
const LAT_S = -27.548;
const CELL = 4;
/** Altura del nombre en el panel (desde abajo); sube un renglón cuando hay mejor marca debajo. */
const PANEL_NAME_Y = 46;
const PANEL_NAME_Y_WITH_BEST = 58;
/** Borde de arriba del país: deja lugar a Eichu entre el título y el Chaco. */
const LAND_TOP = 60;
/** Camino punteado (GDD §8.4): un punto cada tanto, su opacidad y el hueco que deja alrededor de cada nodo. */
const PATH_STEP = 6;
const PATH_DOT = 2;
const PATH_ALPHA = 0.85;
const PATH_ALPHA_BLOCKED = 0.35;
const PATH_NODE_GAP = 9;
/** Río Paraguay por dentro del país (lon, lat): separa el Chaco de la Región Oriental, de Bahía Negra a Asunción. */
const RIVER: ReadonlyArray<readonly [number, number]> = [
  [-57.937, -22.09], [-57.86, -22.9], [-57.83, -23.45], [-57.6, -24.05], [-57.55, -24.6], [-57.66, -25.28], [-57.634, -25.604],
];
/** Ancho del río (en grados de longitud, ya corregidos por la latitud). */
const RIVER_HALF_WIDTH = 0.13;
/** Panel de abajo con el nombre del lugar. */
const PANEL_WIDTH = 300;
const PANEL_HEIGHT = 62;
/** Dos lugares más cerca que esto (fracción del alto del país) se abren en abanico. */
const FAN_NEAR = 0.103;

export class WorldMapScene extends Phaser.Scene {
  private inputs!: InputManager;
  private nodes: MapNode[] = [];
  private spots: { x: number; y: number }[] = [];
  private selected = 0;
  private panelName!: Phaser.GameObjects.Text;
  private panelSubtitle!: Phaser.GameObjects.Text;
  private panelFeathers!: Phaser.GameObjects.Text;
  private panelBest!: Phaser.GameObjects.Text;
  private healed = false;
  private halo?: Phaser.GameObjects.Arc;
  private haloRing?: Phaser.GameObjects.Arc;

  constructor() {
    super('Map');
  }

  create(): void {
    setupView(this);
    this.halo = undefined;
    this.haloRing = undefined;
    AudioManager.music('map');
    const { width, height } = VIEW;
    this.inputs = new InputManager(this);
    // Con Tau sellado, la tierra guaraní sana y el mapa recupera sus colores (GDD §7).
    this.healed = SaveManager.current.freed.includes('tau');
    if (this.healed) this.add.graphics().fillGradientStyle(0x1a3058, 0x1a3058, 0x1e4a32, 0x1e4a32, 1).fillRect(0, 0, width, height).setDepth(-10);
    else for (const part of addNightSky(this, width, height)) (part as unknown as Phaser.GameObjects.Components.Depth).setDepth(-10);
    addMenuHeading(this, width / 2, 16, t('map.title')).setDepth(5);

    this.buildSky();
    this.paintLand();
    this.spots = this.layoutSpots();
    this.buildPath();
    this.nodes = WORLD_LEVELS.map((level, i) => this.buildNode(level, i));
    this.selected = this.firstSelectableIndex();
    this.refreshNodeStyles();

    addMenuPanel(this, width / 2, height - 4 - PANEL_HEIGHT / 2, PANEL_WIDTH, PANEL_HEIGHT, 0.72).setDepth(4);
    this.panelName = menuText(this, width / 2, height - PANEL_NAME_Y, '', 13).setOrigin(0.5).setDepth(5);
    this.panelSubtitle = menuText(this, width / 2, height - 30, '', 9, MENU_COLORS.muted).setOrigin(0.5).setDepth(5);
    this.panelBest = menuText(this, width / 2, height - 44, '', 9, MENU_COLORS.muted).setOrigin(0.5).setDepth(5);
    this.panelFeathers = menuText(this, width / 2, height - 16, '', 9, MENU_COLORS.selected).setOrigin(0.5).setDepth(5);
    this.updatePanel();
  }

  override update(): void {
    this.inputs.update();
    const selectable = this.selectableIndices();
    if (selectable.length > 0) {
      if (this.inputs.justPressed('right')) this.moveSelection(selectable, 1);
      else if (this.inputs.justPressed('left')) this.moveSelection(selectable, -1);
      if (this.inputs.justPressed('confirm') || this.inputs.justPressed('jump')) this.enterSelected();
    }
    if (this.inputs.justPressed('pause')) {
      AudioManager.play('uiBack');
      this.scene.start('Title');
    }
  }

  private frame(): { ox: number; oy: number; drawW: number; drawH: number; spanx: number; spanlat: number; xs: number } {
    const { width, height } = VIEW;
    const xs = Math.cos((((LAT_N + LAT_S) / 2) * Math.PI) / 180);
    const spanx = (LON1 - LON0) * xs;
    const spanlat = LAT_N - LAT_S;
    const oy = LAND_TOP;
    const drawH = height - oy - 68;
    const drawW = drawH * (spanx / spanlat);
    return { ox: (width - drawW) / 2, oy, drawW, drawH, spanx, spanlat, xs };
  }

  private project(lon: number, lat: number): { x: number; y: number } {
    const { ox, oy, drawW, drawH, spanx, spanlat, xs } = this.frame();
    return {
      x: ox + ((lon - LON0) * xs * drawW) / spanx,
      y: oy + ((LAT_N - lat) * drawH) / spanlat,
    };
  }

  private contains(lon: number, lat: number): boolean {
    let hit = false;
    for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
      const [xi, yi] = OUTLINE[i];
      const [xj, yj] = OUTLINE[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  private paintLand(): void {
    const { ox, oy, drawW, drawH, spanx, spanlat, xs } = this.frame();
    const g = this.add.graphics();
    const fill = this.healed ? 0x2c6a3e : 0x1c3c30;
    const dither = this.healed ? 0x3d8450 : 0x2a5644;
    const shore = this.healed ? 0x9ed48a : 0x6aa890;
    const river = this.healed ? 0x5aa6d8 : 0x3a6f94;
    const shadow = this.add.graphics().setDepth(-1);
    shadow.fillStyle(0x05040e, 0.55);
    const x0 = Math.floor(ox / CELL) * CELL;
    const y0 = Math.floor(oy / CELL) * CELL;
    for (let py = y0; py < oy + drawH; py += CELL) {
      for (let px = x0; px < ox + drawW; px += CELL) {
        const lon = LON0 + ((px + CELL / 2 - ox) * spanx) / drawW / xs;
        const lat = LAT_N - ((py + CELL / 2 - oy) * spanlat) / drawH;
        if (!this.contains(lon, lat)) continue;
        let edge = false;
        for (const [dx, dy] of [
          [CELL, 0],
          [-CELL, 0],
          [0, CELL],
          [0, -CELL],
        ] as const) {
          const lon2 = LON0 + ((px + dx + CELL / 2 - ox) * spanx) / drawW / xs;
          const lat2 = LAT_N - ((py + dy + CELL / 2 - oy) * spanlat) / drawH;
          if (!this.contains(lon2, lat2)) edge = true;
        }
        const speck = ((px / CELL + py / CELL) % 5) === 0;
        // Celdas llenas (sin la grilla de antes) y una sombra corrida que despega el país del cielo.
        shadow.fillRect(px + 2, py + 3, CELL, CELL);
        g.fillStyle(edge ? shore : !edge && this.nearRiver(lon, lat) ? river : speck ? dither : fill);
        g.fillRect(px, py, CELL, CELL);
      }
    }
  }

  /** ¿La celda cae sobre el río Paraguay? Distancia al tramo más cercano, en grados (longitud corregida). */
  private nearRiver(lon: number, lat: number): boolean {
    const xs = Math.cos((lat * Math.PI) / 180);
    for (let i = 0; i < RIVER.length - 1; i++) {
      const [ax, ay] = RIVER[i];
      const [bx, by] = RIVER[i + 1];
      const dx = (bx - ax) * xs;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const k = Phaser.Math.Clamp((((lon - ax) * xs) * dx + (lat - ay) * dy) / len2, 0, 1);
      const ex = (lon - ax) * xs - dx * k;
      const ey = lat - ay - dy * k;
      if (ex * ex + ey * ey < RIVER_HALF_WIDTH * RIVER_HALF_WIDTH) return true;
    }
    return false;
  }

  /** Proyección real y, si dos lugares caen encima, un abanico corto alrededor de ese punto. */
  private layoutSpots(): { x: number; y: number }[] {
    const raw = WORLD_LEVELS.map((level) => this.project(level.mapNode.x, level.mapNode.y));
    const near = FAN_NEAR * this.frame().drawH;
    const seen = raw.map(() => false);
    for (let i = 0; i < raw.length; i++) {
      if (seen[i]) continue;
      const group = [i];
      seen[i] = true;
      for (let k = 0; k < group.length; k++) {
        for (let j = 0; j < raw.length; j++) {
          if (seen[j]) continue;
          if (Phaser.Math.Distance.Between(raw[group[k]].x, raw[group[k]].y, raw[j].x, raw[j].y) < near) {
            seen[j] = true;
            group.push(j);
          }
        }
      }
      if (group.length < 2) continue;
      const cx = group.reduce((sum, idx) => sum + raw[idx].x, 0) / group.length;
      const cy = group.reduce((sum, idx) => sum + raw[idx].y, 0) / group.length;
      const west = group.reduce((a, b) => (raw[a].x < raw[b].x ? a : b));
      const south = group.reduce((a, b) => (raw[a].y > raw[b].y ? a : b));
      if (group.length === 3 && west !== south) {
        const east = group.find((idx) => idx !== west && idx !== south) ?? west;
        raw[west] = { x: cx - 16, y: cy - 4 };
        raw[east] = { x: cx + 15, y: cy - 6 };
        raw[south] = { x: cx + 2, y: cy + 16 };
      }
    }
    return raw;
  }

  /** Eichu sobre el mapa (GDD §8.4): la estrella `i` se enciende cuando se libera al hijo del nivel `i` de WORLD_LEVELS. */
  private buildSky(): void {
    const freed = SaveManager.current.freed;
    const lit = WORLD_LEVELS.map((level) => level.boss != null && freed.includes(level.boss));
    addEichu(this, EICHU_MAP, VIEW.width, VIEW.height, lit).forEach((part) => (part as Phaser.GameObjects.Arc).setDepth(1));
  }

  /** Camino de puntos entre los nodos, en el verde del contorno; el tramo hacia un nivel bloqueado, más apagado. */
  private buildPath(): void {
    const color = this.healed ? 0x9ed48a : 0x6aa890;
    const g = this.add.graphics().setDepth(2);
    const points = this.spots;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const blocked = this.nodeState(WORLD_LEVELS[i + 1]) === 'blocked';
      g.fillStyle(color, blocked ? PATH_ALPHA_BLOCKED : PATH_ALPHA);
      const dist = Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
      for (let d = PATH_NODE_GAP; d <= dist - PATH_NODE_GAP; d += PATH_STEP) {
        const t = d / dist;
        g.fillRect(Math.round(a.x + (b.x - a.x) * t) - PATH_DOT / 2, Math.round(a.y + (b.y - a.y) * t) - PATH_DOT / 2, PATH_DOT, PATH_DOT);
      }
    }
  }

  private buildNode(level: LevelDef, index: number): MapNode {
    const { x, y } = this.spots[index];
    const dot = this.add.circle(x, y, 5).setStrokeStyle(1, 0x1a0c22).setDepth(3);
    dot.setInteractive(new Phaser.Geom.Circle(5, 5, 16), Phaser.Geom.Circle.Contains);
    dot.on('pointerdown', () => this.tapNode(index));
    menuText(this, x, y + 9, String(level.order), 8).setOrigin(0.5, 0).setDepth(4);
    return { level, x, y, dot };
  }

  private tapNode(index: number): void {
    if (this.nodeState(this.nodes[index].level) === 'blocked') return;
    if (this.selected === index) {
      this.enterSelected();
      return;
    }
    this.selected = index;
    this.refreshNodeStyles();
    this.updatePanel();
  }

  private nodeState(level: LevelDef): NodeState {
    const save = SaveManager.current;
    if (level.boss && save.freed.includes(level.boss)) return 'completed';
    return level.order <= save.unlockedLevel ? 'available' : 'blocked';
  }

  private selectableIndices(): number[] {
    return this.nodes.map((_n, i) => i).filter((i) => this.nodeState(this.nodes[i].level) !== 'blocked');
  }

  private firstSelectableIndex(): number {
    const selectable = this.selectableIndices();
    return selectable[selectable.length - 1] ?? 0;
  }

  private moveSelection(selectable: number[], dir: 1 | -1): void {
    const pos = selectable.indexOf(this.selected);
    const nextPos = Phaser.Math.Clamp(pos + dir, 0, selectable.length - 1);
    if (selectable[nextPos] !== this.selected) AudioManager.play('uiMove');
    this.selected = selectable[nextPos];
    this.refreshNodeStyles();
    this.updatePanel();
  }

  private refreshNodeStyles(): void {
    const colors: Record<NodeState, number> = { blocked: 0x2a2946, available: 0xcfe3f2, completed: 0xf2c14e };
    this.nodes.forEach((node, i) => {
      const state = this.nodeState(node.level);
      node.dot.setFillStyle(colors[state]);
      node.dot.setScale(i === this.selected ? 1.4 : 1);
      if (state === 'completed' && !node.star) {
        // La estrellita de la portada en vez del «★» de la fuente (más nítida y del mismo estilo).
        ensureMenuAtlas(this);
        node.star = this.add.image(node.x, node.y - 13, MENU_ATLAS, STAR_FRAMES[0]).setDepth(4);
      }
    });
    this.placeHalo();
  }

  /** Un halo dorado que respira detrás del lugar elegido. */
  private placeHalo(): void {
    const node = this.nodes[this.selected];
    if (!this.halo) {
      this.halo = this.add.circle(0, 0, 11, MENU_COLORS.gold, 0.22).setDepth(2.5);
      this.haloRing = this.add.circle(0, 0, 10).setStrokeStyle(1, MENU_COLORS.gold, 0.8).setDepth(2.6);
      this.tweens.add({ targets: [this.halo, this.haloRing], scale: 1.25, alpha: 0.45, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const show = node != null && this.nodeState(node.level) !== 'blocked';
    this.halo.setVisible(show);
    this.haloRing?.setVisible(show);
    if (show) {
      this.halo.setPosition(node.x, node.y);
      this.haloRing?.setPosition(node.x, node.y);
    }
  }

  private updatePanel(): void {
    const node = this.nodes[this.selected];
    if (!node) {
      this.panelName.setText(t('map.locked'));
      this.panelSubtitle.setText('');
      this.panelFeathers.setText('');
      this.panelBest.setText('');
      this.panelName.setY(VIEW.height - PANEL_NAME_Y);
      return;
    }
    const feathers = SaveManager.getFeathers(node.level.id).filter(Boolean).length;
    this.panelName.setText(t(node.level.nameKey));
    this.panelSubtitle.setText(t(node.level.subtitleKey));
    this.panelFeathers.setText(t('map.feathers', { current: feathers, max: GAMEPLAY.hud.featherMax }));
    // La mejor marca va debajo del nombre; sin marca no se muestra nada y el nombre vuelve a su sitio.
    const best = SaveManager.getBestTime(node.level.id);
    this.panelBest.setText(best === undefined ? '' : t('map.best', { time: formatLevelTime(best) }));
    this.panelName.setY(VIEW.height - (best === undefined ? PANEL_NAME_Y : PANEL_NAME_Y_WITH_BEST));
  }

  private enterSelected(): void {
    const node = this.nodes[this.selected];
    if (!node || this.nodeState(node.level) === 'blocked') return;
    AudioManager.play('uiConfirm');
    this.scene.start('Level', { levelId: node.level.id });
  }
}
