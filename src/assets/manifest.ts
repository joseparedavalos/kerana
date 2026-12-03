import { BIOMES } from '../data/types';

// Lista única de assets (GDD §11.8). Rutas relativas a public/assets.
export type AssetEntry =
  | { type: 'image'; key: string; path: string; width: number; height: number; codePlaceholder?: boolean }
  | { type: 'spritesheet'; key: string; path: string; frameWidth: number; frameHeight: number; frames: number }
  | { type: 'tilemap'; key: string; path: string }
  | { type: 'json'; key: string; path: string }
  | { type: 'atlas'; key: string; path: string; json: string };

export const TILE_SIZE = 16;
/** Tileset placeholder: 4 columnas × 7 filas (ver tools/make-placeholder-tiles.mjs). */
export const TILESET_COLUMNS = 4;
export const TILESET_ROWS = 7;
/** Casillas de la plataforma de un solo sentido (como `TILES` de tools/lib/tileset-layout.mjs). */
export const PLATFORM_TILES = { left: 16, center: 17, right: 18 } as const;

/** Kerana provisional (se genera en PreloadScene) si falta el sprite real. */
export const PLAYER_PLACEHOLDER_KEY = 'kerana_placeholder';
/** Sprite real de Kerana (`npm run sprites`) y sus animaciones (`kerana_idle`, `kerana_run`…). */
export const PLAYER_KEY = 'kerana';
/** Lado del frame en píxeles de textura (kerana.json: detail 2 → 64 unidades del mundo). */
export const PLAYER_FRAME = 128;
/** Sufijo de la clave del JSON de animaciones que genera el pipeline (`kerana` → `kerana_anims`). */
export const ANIMS_SUFFIX = '_anims';

/**
 * Fondos de los niveles y del final (`raw/backgrounds/<nombre>.jpg` → `backgrounds/<nombre>.jpg`, 1280 × 720).
 * No van en el manifest: cada nivel (y StoryScene) carga solo los suyos (`queueBackgrounds`). Clave de textura: `bg_<nombre>`.
 */
export const BACKGROUND_PREFIX = 'bg_';
export const backgroundPath = (key: string): string => `backgrounds/${key.slice(BACKGROUND_PREFIX.length)}.jpg`;
/** Ancho del arte de todos los fondos grandes (px): se dibujan a escala 0,5 en la vista de 640. */
export const BACKGROUND_ART_WIDTH = 1280;
/**
 * S130: lado máximo de textura (MAX_TEXTURE_SIZE de WebGL) desde el que un fondo más grande ya no carga. Con ese límite o
 * menos se pide la versión a la mitad (`backgrounds/half/<nombre>.jpg`), si la hay; hoy solo la subida a Yvága (1280 × 2264).
 */
export const SMALL_TEXTURE_LIMIT = 2048;
export const backgroundHalfPath = (key: string): string => `backgrounds/half/${key.slice(BACKGROUND_PREFIX.length)}.jpg`;

/**
 * S130: qué archivo cargar para el fondo `key`: la mitad si el WebGL no pasa de `SMALL_TEXTURE_LIMIT` y esa versión existe;
 * si no, la grande. `maxTextureSize` es Infinity sin WebGL (el lienzo no tiene ese límite).
 */
export function pickBackgroundPath(key: string, maxTextureSize: number, exists: (path: string) => boolean): string {
  const half = backgroundHalfPath(key);
  return maxTextureSize <= SMALL_TEXTURE_LIMIT && exists(half) ? half : backgroundPath(key);
}

/** Sprites de los jefes y de Mainumby (`npm run sprites`): clave → frame en píxeles de textura (ver raw/<id>/sprite.json). */
export const CHARACTER_SPRITES: Record<string, [number, number]> = {
  teju_jagua_head: [112, 96],
  mboi_tui: [128, 96],
  monai_head: [76, 68],
  jasy_jatere: [64, 72],
  kurupi: [64, 96],
  ao_ao: [128, 64],
  luison: [104, 72],
  tau_disguise: [64, 68],
  tau_true: [88, 80],
  mainumby: [40, 28],
};

/**
 * Sprites de los enemigos y de la vaca (S13c): id del enemigo (= clave del sprite) → frame en píxeles de textura
 * (ver raw/<id>/sprite.json). Una hoja por enemigo: `<id>_walk`, `_run`, `_idle` o `_hang`.
 */
export const ENEMY_SPRITES: Record<string, [number, number]> = {
  teju_i: [64, 24],
  mbopi: [56, 28],
  jakare: [92, 32],
  nakurutu: [32, 40],
  mboi: [56, 28],
  mboi_colgante: [16, 64],
  nandu: [64, 64],
  karakara: [60, 40],
  jagua: [64, 36],
  kuati: [76, 32],
  kai: [48, 48],
  vaca: [96, 52],
  vaca_embrujada: [84, 52],
  taitetu: [44, 32],
  ao_ao_cria: [40, 32],
  pora: [44, 60],
  jagua_hu: [52, 40],
  payesero: [108, 142],
  karai_vosa: [112, 114],
  yaguarete_ava: [184, 84],
  jaguaru: [200, 88],
};

/** Píxeles de arte por unidad del mundo de los props e íconos (raw/props y raw/hud → `sprite.json`). */
export const ART_DETAIL = 2;

/** Props e íconos (`npm run sprites`: raw/props → props/, raw/hud → ui/): clave de textura → ruta. */
export const ART_IMAGES = {
  ui_heart_full: 'ui/heart_full.png',
  ui_heart_empty: 'ui/heart_empty.png',
  ui_feather: 'ui/feather.png',
  ui_feather_empty: 'ui/feather_empty.png',
  ui_chipa: 'ui/chipa.png',
  ui_chipa_empty: 'ui/chipa_empty.png',
  ui_guavira: 'ui/guavira.png',
  ui_luz_arasy: 'ui/luz_arasy.png',
  ui_terere: 'ui/terere.png',
  ui_icon_left: 'ui/icon_left.png',
  ui_icon_right: 'ui/icon_right.png',
  ui_icon_jump: 'ui/icon_jump.png',
  ui_icon_attack: 'ui/icon_attack.png',
  ui_icon_dash: 'ui/icon_dash.png',
  ui_icon_pause: 'ui/icon_pause.png',
  prop_sign: 'props/sign.png',
  prop_fire_off: 'props/fire_off.png',
  prop_fire_on: 'props/fire_on.png',
  prop_lantern_off: 'props/lantern_off.png',
  prop_lantern_on: 'props/lantern_on.png',
  prop_nest: 'props/nest.png',
  prop_tacuru: 'props/tacuru.png',
  prop_fence: 'props/fence.png',
  prop_chair: 'props/chair.png',
  prop_hammock: 'props/hammock.png',
  prop_trunk: 'props/trunk.png',
  prop_liana: 'props/liana.png',
  // S99: el panal de los enjambres (raw/abejas/panal.jpg, `npm run sprites`). Sin arte, la elipse de siempre.
  sprite_panal: 'sprites/panal.png',
  // Piezas (S58, `npm run pieces`: raw/piezas → pieces/). Sin arte, cada pieza se dibuja por código.
  piece_mushroom: 'pieces/mushroom.png',
  piece_gate_top: 'pieces/gate_top.png',
  piece_gate_mid: 'pieces/gate_mid.png',
  piece_gate_bottom: 'pieces/gate_bottom.png',
  piece_switch_off: 'pieces/switch_off.png',
  piece_switch_on: 'pieces/switch_on.png',
  piece_raft_32: 'pieces/raft_32.png',
  piece_raft_48: 'pieces/raft_48.png',
  piece_paye: 'pieces/paye.png',
} as const;
export type ArtKey = keyof typeof ART_IMAGES;

/**
 * Props por bioma (S46): un atlas por carpeta de raw/props (`npm run sprites` → props/<carpeta>.png + .json).
 * El orden es el de la vitrina. Cada frame es un prop; su tamaño está en raw/props/<carpeta>/sprite.json.
 */
export const PROP_ATLASES = [
  'l1_cueva',
  'l1_ladera',
  'l2_agua',
  'l2_tierra',
  'l3_arboles',
  'l3_pastizal',
  'l4_calle',
  'l4_patio',
  'l5_altura',
  'l5_suelo',
  'l6_agua',
  'l6_roca',
  'l7_calle',
  'l7_camposanto',
] as const;
export const propAtlasKey = (folder: string): string => `props_${folder}`;

export const tilesetKey = (biome: string): string => `tiles_${biome}`;
/** Hoja de detalle del terreno (S109) y su JSON: `tiles/detalle/<hoja>.png` y `.json` (tools/make-terrain-tiles.mjs). */
export const terrainDetailKey = (sheet: string): string => `tiles_detail_${sheet}`;
export const terrainDetailLayoutKey = (sheet: string): string => `tiles_detail_${sheet}_layout`;
const TERRAIN_DETAIL_SHEETS = { cerro: [128, 176], estero: [128, 144], campo: [128, 144], pueblo: [128, 320], selva: [128, 256], montana: [128, 192], cielo: [128, 192] } as const;

export const MANIFEST: AssetEntry[] = [
  ...BIOMES.map(
    (b): AssetEntry => ({
      type: 'image',
      key: tilesetKey(b),
      path: `tiles/${b}.png`,
      width: TILE_SIZE * TILESET_COLUMNS,
      height: TILE_SIZE * TILESET_ROWS,
    }),
  ),
  ...Object.entries(TERRAIN_DETAIL_SHEETS).flatMap(([sheet, [width, height]]): AssetEntry[] => [
    { type: 'image', key: terrainDetailKey(sheet), path: `tiles/detalle/${sheet}.png`, width, height },
    { type: 'json', key: terrainDetailLayoutKey(sheet), path: `tiles/detalle/${sheet}.json` },
  ]),
  { type: 'tilemap', key: 'map_test', path: 'maps/test.json' },
  { type: 'tilemap', key: 'map_vitrina', path: 'maps/vitrina.json' },
  { type: 'tilemap', key: 'map_l1', path: 'maps/l1.json' },
  { type: 'tilemap', key: 'map_l2', path: 'maps/l2.json' },
  { type: 'tilemap', key: 'map_l3', path: 'maps/l3.json' },
  { type: 'tilemap', key: 'map_l4', path: 'maps/l4.json' },
  { type: 'tilemap', key: 'map_l5', path: 'maps/l5.json' },
  { type: 'tilemap', key: 'map_l6', path: 'maps/l6.json' },
  { type: 'tilemap', key: 'map_l7', path: 'maps/l7.json' },
  { type: 'tilemap', key: 'map_yvaga', path: 'maps/yvaga.json' },

  // Sprites del pipeline: PNG en grilla de frames iguales + JSON con las animaciones.
  { type: 'spritesheet', key: PLAYER_KEY, path: 'sprites/kerana.png', frameWidth: PLAYER_FRAME, frameHeight: PLAYER_FRAME, frames: 1 },
  { type: 'json', key: PLAYER_KEY + ANIMS_SUFFIX, path: 'sprites/kerana.json' },
  ...Object.entries({ ...CHARACTER_SPRITES, ...ENEMY_SPRITES }).flatMap(([key, [frameWidth, frameHeight]]): AssetEntry[] => [
    { type: 'spritesheet', key, path: `sprites/${key}.png`, frameWidth, frameHeight, frames: 1 },
    { type: 'json', key: key + ANIMS_SUFFIX, path: `sprites/${key}.json` },
  ]),

  // Props e íconos de la interfaz (S13d): sin arte, cada uso dibuja su placeholder (`artOrPlaceholder`).
  ...Object.entries(ART_IMAGES).map(
    ([key, path]): AssetEntry => ({ type: 'image', key, path, width: 1, height: 1, codePlaceholder: true }),
  ),
  // Props por bioma (S46): sin atlas, cada prop dibuja su placeholder (`propLook`).
  ...PROP_ATLASES.map(
    (folder): AssetEntry => ({ type: 'atlas', key: propAtlasKey(folder), path: `props/${folder}.png`, json: `props/${folder}.json` }),
  ),
];
