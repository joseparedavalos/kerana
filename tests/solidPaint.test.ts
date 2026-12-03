import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { LEVELS } from '../src/data/levels';
import type { LevelDef } from '../src/data/types';
import { backingSource, breakableBacking, mostFrequentColor, type BackingSide } from '../src/entities/breakableBacking';
import { caveColumns, shellPaint, type ShellPaint } from '../src/systems/terrainLogic';
import { readPng } from '../tools/lib/tileset-check.mjs';

// S120: la roca maciza se pinta opaca. Ninguna casilla sólida de Ground, en ningún nivel, puede quedar semitransparente
// o sin dibujar sin el fondo de tierra debajo: se vería el fondo del nivel a través de la roca. Pasaba en las cuevas de
// l1 (la fila tenue de la repisa al 55 % y lo de adentro sin dibujar, sobre la imagen de la cueva: bloques claros con
// forma de escalón). La cuenta es `shellPaint`, la misma que usa LevelScene. Y el arte de la roca maciza (la casilla 15
// y sus variantes, también las del fondo de tierra) es opaco en todos sus píxeles.
const MAPS = import.meta.glob('../public/assets/maps/*.json', { eager: true, import: 'default' }) as Record<string, any>;
/** Las hojas de detalle por nombre (`cerro`, `estero`…): qué casillas son variantes del relleno. */
const MAPS_DETAIL = Object.fromEntries(
  Object.entries(import.meta.glob('../public/assets/tiles/detalle/*.json', { eager: true, import: 'default' }) as Record<string, any>).map(
    ([f, v]) => [f.replace(/^.*\/(\w+)\.json$/, '$1'), v],
  ),
) as Record<string, any>;
const T = 16;
const FILL = 15;
const BREAKABLE = 22;

function mapOf(key: string): any {
  const file = Object.keys(MAPS).find((f) => f.endsWith(`/${key.replace(/^map_/, '')}.json`));
  return file ? MAPS[file] : undefined;
}

interface Grid {
  width: number;
  height: number;
  /** Casilla del tileset (0 a 27) o -1. */
  ground: (x: number, y: number) => number;
  caves: Uint8Array;
}

function gridOf(map: any): Grid {
  const { width, height, tilewidth } = map;
  const data: number[] = map.layers.find((l: any) => l.name === 'Ground').data;
  const firstgid: number = map.tilesets[0].firstgid;
  const objects = map.layers.filter((l: any) => l.type === 'objectgroup').flatMap((l: any) => l.objects);
  const caves = caveColumns(
    objects.filter((o: any) => (o.type || o.class) === 'Cave').map((o: any) => ({ x: o.x, width: o.width ?? tilewidth })),
    width,
    tilewidth,
  );
  return { width, height, ground: (x, y) => (data[y * width + x] === 0 ? -1 : data[y * width + x] - firstgid), caves };
}

/** Lo que pinta LevelScene en el nivel. Sin repisa, Ground va entero. */
function paintOf(level: LevelDef, g: Grid): ShellPaint {
  const solid = (x: number, y: number) => g.ground(x, y) !== -1;
  if (!level.terrainShell) {
    const alpha = new Float32Array(g.width * g.height);
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (solid(x, y)) alpha[y * g.width + x] = 1;
    const none = new Uint8Array(g.width * g.height);
    return { depth: none, alpha, earth: none, caveDeep: none };
  }
  return shellPaint(solid, g.width, g.height, level.terrainShell, GAMEPLAY.backdrop.terrainFadeAlpha, {
    keepFloor: level.solidFloor !== false,
    earth: level.earthBackdrop === true,
    caves: g.caves,
  });
}

/** Casillas sólidas por las que se ve el fondo: tenues o sin dibujar, y sin el fondo de tierra debajo. */
function seeThrough(g: Grid, paint: ShellPaint): { x: number; y: number; alpha: number }[] {
  const out: { x: number; y: number; alpha: number }[] = [];
  for (let y = 0; y < g.height; y++)
    for (let x = 0; x < g.width; x++) {
      const i = y * g.width + x;
      if (g.ground(x, y) !== -1 && paint.alpha[i] < 1 && paint.earth[i] !== 1) out.push({ x, y, alpha: paint.alpha[i] });
    }
  return out;
}

/** Agrupa las celdas en tramos de columnas seguidas, para un mensaje legible. */
function runsOf(cells: { x: number; y: number }[]): string {
  const cols = new Map<number, number[]>();
  for (const c of cells) cols.set(c.x, [...(cols.get(c.x) ?? []), c.y]);
  const runs: string[] = [];
  let run: { x0: number; x1: number; y0: number; y1: number } | null = null;
  for (const x of [...cols.keys()].sort((a, b) => a - b)) {
    const ys = cols.get(x)!;
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    if (run && x === run.x1 + 1) Object.assign(run, { x1: x, y0: Math.min(run.y0, y0), y1: Math.max(run.y1, y1) });
    else {
      if (run) runs.push(`x ${run.x0}-${run.x1}, filas ${run.y0}-${run.y1}`);
      run = { x0: x, x1: x, y0, y1 };
    }
  }
  if (run) runs.push(`x ${run.x0}-${run.x1}, filas ${run.y0}-${run.y1}`);
  return runs.join('; ');
}

const levels = Object.values(LEVELS).filter((l): l is LevelDef => !!l && !!mapOf(l.mapKey));

describe('roca maciza opaca: ninguna casilla sólida se pinta con transparencia ni deja ver el fondo (S120)', () => {
  it('hay mapas para revisar', () => expect(levels.length).toBeGreaterThanOrEqual(9));

  for (const l of levels) {
    it(`${l.id}: toda casilla sólida va entera o con el fondo de tierra debajo`, () => {
      const g = gridOf(mapOf(l.mapKey));
      const cells = seeThrough(g, paintOf(l, g));
      const faint = cells.filter((c) => c.alpha > 0).length;
      expect(
        cells.length,
        `${l.id}: ${cells.length} casillas sólidas dejan ver el fondo (${faint} semitransparentes y ${cells.length - faint} sin ` +
          `dibujar) en ${runsOf(cells)}. La roca maciza va opaca: tierra debajo (earthBackdrop) o la casilla entera.`,
      ).toBe(0);
    });
  }

  const l1 = LEVELS.l1!;
  const g1 = gridOf(mapOf(l1.mapKey));
  const p1 = paintOf(l1, g1);

  it('l1: los dos casos del informe van enteros (x 229-231, filas 13-17, y el techo de la entrada, x 232-251, filas 0-7)', () => {
    for (const [x0, x1, y0, y1] of [
      [229, 231, 13, 17],
      [232, 251, 0, 7],
    ]) {
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          if (g1.ground(x, y) === -1) continue;
          expect(p1.alpha[y * g1.width + x], `l1 (${x}, ${y})`).toBe(1);
        }
    }
  });

  it('l1: en las columnas de cueva toda la roca va entera y sin fondo de tierra (detrás está la imagen de la cueva)', () => {
    let rock = 0;
    let deep = 0;
    for (let y = 0; y < g1.height; y++)
      for (let x = 0; x < g1.width; x++) {
        const i = y * g1.width + x;
        if (g1.caves[x] !== 1 || g1.ground(x, y) === -1) continue;
        rock++;
        deep += p1.caveDeep[i];
        expect(p1.alpha[i]).toBe(1);
        expect(p1.earth[i]).toBe(0);
      }
    // La roca honda de las cuevas (la que antes no se veía entera) existe y se marca para dejarla sin calcomanías.
    expect(rock).toBeGreaterThan(3000);
    expect(deep).toBeGreaterThan(1000);
    expect(deep).toBeLessThan(rock);
  });

  it('l1: fuera de las cuevas la repisa y el fondo de tierra siguen como antes', () => {
    let earth = 0;
    let faint = 0;
    for (let y = 0; y < g1.height; y++)
      for (let x = 0; x < g1.width; x++) {
        const i = y * g1.width + x;
        if (g1.caves[x] === 1 || g1.ground(x, y) === -1) continue;
        earth += p1.earth[i];
        if (p1.alpha[i] > 0 && p1.alpha[i] < 1) faint++;
        expect(p1.caveDeep[i]).toBe(0);
      }
    expect(earth).toBeGreaterThan(2000);
    expect(faint).toBeGreaterThan(0);
  });

  it('el test detecta la roca transparente: con la cuenta de antes de S120, l1 deja ver la cueva y nombra las casillas', () => {
    // Antes: la repisa también en las columnas de cueva, y ahí sin fondo de tierra (S87).
    const solid = (x: number, y: number) => g1.ground(x, y) !== -1;
    const old = shellPaint(solid, g1.width, g1.height, l1.terrainShell!, GAMEPLAY.backdrop.terrainFadeAlpha, {
      keepFloor: l1.solidFloor !== false,
      earth: true,
    });
    for (let i = 0; i < old.earth.length; i++) if (g1.caves[i % g1.width] === 1) old.earth[i] = 0;
    const cells = seeThrough(g1, old);
    expect(cells.length).toBeGreaterThan(1000);
    expect(cells.every((c) => g1.caves[c.x] === 1)).toBe(true);
    expect(cells.some((c) => c.alpha > 0)).toBe(true);
    expect(cells.some((c) => c.x === 229 && c.y === 13)).toBe(true);
    expect(runsOf(cells)).toMatch(/^x 0-44, filas \d+-\d+; x 229-353, filas \d+-\d+$/);
  });
});

describe('el arte de la roca maciza es opaco (S120)', () => {
  type Img = { width: number; height: number; data: Uint8Array };
  /** Píxeles con alfa por debajo de 255 en la casilla `i` de una hoja de `cols` columnas. */
  const clear = (img: Img, i: number, cols: number): number => {
    let n = 0;
    const x0 = (i % cols) * T;
    const y0 = Math.floor(i / cols) * T;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (img.data[((y0 + y) * img.width + x0 + x) * 4 + 3] < 255) n++;
    return n;
  };

  it('el fondo de tierra usa la casilla de relleno', () => expect(GAMEPLAY.backdrop.earth.fillTile).toBe(FILL));

  for (const l of levels) {
    it(`${l.id}: la roca rodeada de roca usa la casilla 15 (sin contar la que está junto a la roca que se rompe)`, () => {
      const g = gridOf(mapOf(l.mapKey));
      const at = (x: number, y: number) => (x < 0 || y < 0 || x >= g.width || y >= g.height ? FILL : g.ground(x, y));
      const wrong: { x: number; y: number; tile: number }[] = [];
      for (let y = 0; y < g.height; y++)
        for (let x = 0; x < g.width; x++) {
          const t = g.ground(x, y);
          if (t === -1 || t === BREAKABLE) continue;
          let mass = true;
          // La roca que se rompe tiene su borde propio en el autotile: lo tapa el respaldo del bloque (S130, abajo).
          for (let dy = -1; dy <= 1 && mass; dy++)
            for (let dx = -1; dx <= 1 && mass; dx++) {
              const n = at(x + dx, y + dy);
              if (n === -1 || n === BREAKABLE) mass = false;
            }
          if (mass && t !== FILL) wrong.push({ x, y, tile: t });
        }
      expect(wrong, `${l.id}: roca maciza con una casilla de borde (${JSON.stringify(wrong.slice(0, 5))})`).toEqual([]);
    });
  }

  const biomes = [...new Set(levels.map((l) => l.biome))];
  for (const biome of biomes) {
    it(`${biome}: la casilla 15 del tileset y todas sus variantes de la hoja de detalle son opacas`, () => {
      const tileset = readPng(`public/assets/tiles/${biome}.png`) as Img;
      expect(clear(tileset, FILL, tileset.width / T), `${biome}: casilla 15`).toBe(0);
      const sheet = levels.find((l) => l.biome === biome && l.terrainDetail)?.terrainDetail?.sheet;
      if (!sheet) return;
      const layout = MAPS_DETAIL[sheet];
      expect(layout, `falta public/assets/tiles/detalle/${sheet}.json`).toBeDefined();
      const ids = new Set<number>([
        ...layout.fill,
        ...Object.values((layout.zones ?? {}) as Record<string, Record<string, number[]>>).flatMap((z) => z[String(FILL)] ?? []),
        ...((layout.submerged?.[String(FILL)] ?? []) as number[]),
      ]);
      expect(ids.size).toBeGreaterThan(0);
      const img = readPng(`public/assets/tiles/detalle/${sheet}.png`) as Img;
      const holey = [...ids].filter((id) => clear(img, id, layout.columns) > 0);
      expect(holey, `${sheet}: variantes del relleno con píxeles transparentes`).toEqual([]);
    });
  }
});

// S130 (pendiente 81): al pie de los rompibles se veía 1 o 2 px de fondo. El autotile trata la casilla 22 como aire, así
// que la vecina sólida lleva su borde hacia el bloque (puntas de pasto, sombra y muescas del techo) y por sus huecos se
// veía el cielo. Detrás de cada vecina va una franja del material del bloque (`breakableBacking`, la misma cuenta que usa
// BreakableLook): se ve solo por esos huecos y se borra al romperse, y entonces el borde queda contra el aire.
describe('el respaldo al pie de los rompibles tapa la banda de fondo (S130)', () => {
  const PX = GAMEPLAY.breakable.backing.px;
  /** Las casillas del informe (pendiente 81): la vecina y de qué lado del rompible queda. */
  const REPORTED: Record<string, [number, number, BackingSide][]> = {
    l2: [
      [239, 15, 'above'],
      ...([157, 158, 159, 178, 239] as const).map((x): [number, number, BackingSide] => [x, x === 239 ? 19 : 18, 'below']),
      [146, 22, 'above'],
      [146, 26, 'below'],
      [160, 27, 'left'],
      ...([14, 15, 16, 233] as const).map((x): [number, number, BackingSide] => [x, 28, 'above']),
      [5, 29, 'above'],
      ...([5, 14, 15, 16, 55, 233] as const).map((x): [number, number, BackingSide] => [x, 33, 'below']),
    ],
    l3: [
      [207, 9, 'below'],
      [208, 9, 'below'],
      [221, 9, 'below'],
      [184, 26, 'below'],
      ...([6, 7, 13, 14, 88, 184] as const).map((x): [number, number, BackingSide] => [x, 33, 'below']),
    ],
    l4: [
      [104, 23, 'below'],
      [105, 23, 'below'],
      [259, 25, 'below'],
      ...([50, 166, 169, 173] as const).map((x): [number, number, BackingSide] => [x, 32, 'above']),
      [369, 33, 'below'],
      [204, 35, 'below'],
      ...([9, 50, 166, 169, 173] as const).map((x): [number, number, BackingSide] => [x, 37, 'below']),
    ],
    l5: [
      [176, 10, 'below'],
      [177, 10, 'below'],
      [131, 14, 'below'],
      [145, 16, 'below'],
      [229, 26, 'below'],
      [203, 36, 'below'],
      [100, 49, 'above'],
      [100, 54, 'below'],
      [261, 74, 'above'],
      [261, 80, 'below'],
      [120, 84, 'below'],
      [8, 92, 'below'],
      [27, 92, 'below'],
    ],
    l6: [
      [201, 9, 'below'],
      [106, 17, 'below'],
      [297, 22, 'below'],
      [154, 26, 'below'],
      [155, 26, 'below'],
      [80, 45, 'below'],
      [81, 45, 'below'],
      [82, 45, 'below'],
      [8, 60, 'below'],
      [69, 62, 'below'],
    ],
  };
  /** Dónde queda la vecina respecto del rompible, en casillas. */
  const STEP: Record<BackingSide, [number, number]> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0] };
  /** El borde puro de cada lado (máscara con solo ese vecino de aire): su banda es la que la vecina muestra al bloque. */
  const EDGE: Record<BackingSide, number> = { below: 14, above: 11, right: 7, left: 13 };

  function stripsOf(g: Grid) {
    const cells: [number, number][] = [];
    for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) if (g.ground(x, y) === BREAKABLE) cells.push([x * T, y * T]);
    const solid = (x: number, y: number) => {
      const t = x < 0 || y < 0 || x >= g.width * T || y >= g.height * T ? -1 : g.ground(x / T, y / T);
      return t !== -1 && t !== BREAKABLE;
    };
    return breakableBacking(cells, solid, T, PX);
  }

  for (const [id, cells] of Object.entries(REPORTED)) {
    it(`${id}: cada casilla del informe lleva su franja, del lado del rompible y de ${PX} px`, () => {
      const l = LEVELS[id as keyof typeof LEVELS]!;
      const g = gridOf(mapOf(l.mapKey));
      const strips = stripsOf(g);
      for (const [x, y, side] of cells) {
        const [dx, dy] = STEP[side];
        const s = strips.find((k) => k.side === side && k.cellX === (x - dx) * T && k.cellY === (y - dy) * T);
        expect(s, `${id} (${x}, ${y}): sin franja del lado ${side}`).toBeDefined();
        expect(g.ground(x - dx, y - dy), `${id} (${x}, ${y}): el rompible`).toBe(BREAKABLE);
        // La franja cae dentro de la vecina, pegada al borde que comparte con el bloque.
        const inside = s!.x >= x * T && s!.x + s!.width <= (x + 1) * T && s!.y >= y * T && s!.y + s!.height <= (y + 1) * T;
        expect(inside, `${id} (${x}, ${y})`).toBe(true);
        expect(Math.min(s!.width, s!.height)).toBe(PX);
      }
    });
  }

  it('l1 no tiene rompibles en Ground (la liana no es suelo): ninguna franja', () => {
    expect(stripsOf(gridOf(mapOf(LEVELS.l1!.mapKey)))).toEqual([]);
  });

  for (const l of levels) {
    it(`${l.id}: toda vecina sólida de un rompible lleva franja y se pinta entera (la franja no se ve a través)`, () => {
      const g = gridOf(mapOf(l.mapKey));
      const strips = stripsOf(g);
      const paint = paintOf(l, g);
      let neighbors = 0;
      for (let y = 0; y < g.height; y++)
        for (let x = 0; x < g.width; x++) {
          if (g.ground(x, y) !== BREAKABLE) continue;
          for (const side of Object.keys(STEP) as BackingSide[]) {
            const [dx, dy] = STEP[side];
            const t = g.ground(x + dx, y + dy);
            if (x + dx < 0 || y + dy < 0 || x + dx >= g.width || y + dy >= g.height || t === -1 || t === BREAKABLE) continue;
            neighbors++;
            expect(strips.some((s) => s.side === side && s.cellX === x * T && s.cellY === y * T), `${l.id} (${x + dx}, ${y + dy})`).toBe(true);
            expect(paint.alpha[(y + dy) * g.width + x + dx], `${l.id} (${x + dx}, ${y + dy}) semitransparente`).toBe(1);
          }
        }
      expect(strips.length).toBe(neighbors);
    });
  }

  const breakableBiomes = [...new Set(levels.filter((l) => stripsOf(gridOf(mapOf(l.mapKey))).length > 0).map((l) => l.biome))];
  it('hay biomas con rompibles en el suelo', () => expect(breakableBiomes.length).toBeGreaterThanOrEqual(5));

  for (const biome of breakableBiomes) {
    it(`${biome}: la banda transparente del borde, de cada lado y en todas sus variantes, no pasa de ${PX} px`, () => {
      const tileset = readPng(`public/assets/tiles/${biome}.png`) as { width: number; height: number; data: Uint8Array };
      const sheet = levels.find((l) => l.biome === biome && l.terrainDetail)?.terrainDetail?.sheet;
      const layout = sheet ? MAPS_DETAIL[sheet] : undefined;
      const detail = layout ? (readPng(`public/assets/tiles/detalle/${sheet}.png`) as typeof tileset) : undefined;
      /** Filas (o columnas) desde el borde de `side` de la vecina que tienen algún píxel transparente. */
      const band = (img: typeof tileset, id: number, cols: number, side: BackingSide): number => {
        const x0 = (id % cols) * T;
        const y0 = Math.floor(id / cols) * T;
        let deepest = 0;
        for (let d = 0; d < T; d++)
          for (let k = 0; k < T; k++) {
            // La vecina de abajo da al bloque con su borde de arriba, y así.
            const [px, py] = side === 'below' ? [k, d] : side === 'above' ? [k, T - 1 - d] : side === 'right' ? [d, k] : [T - 1 - d, k];
            if (img.data[((y0 + py) * img.width + x0 + px) * 4 + 3] < 255) deepest = d + 1;
          }
        return deepest;
      };
      for (const side of Object.keys(EDGE) as BackingSide[]) {
        const edge = EDGE[side];
        expect(band(tileset, edge, tileset.width / T, side), `${biome}: casilla ${edge}`).toBeLessThanOrEqual(PX);
        for (const v of (layout?.edges?.[String(edge)] ?? []) as number[]) {
          expect(band(detail!, v, layout.columns, side), `${biome}: variante ${v} de la casilla ${edge}`).toBeLessThanOrEqual(PX);
        }
      }
    });
  }
});

describe('breakableBacking: las franjas de un bloque (S130)', () => {
  it('una franja por vecina sólida, dentro de ella y pegada al bloque; ni el aire ni otro rompible llevan', () => {
    // Bloque de 2 casillas en (16,16) y (32,16): piso abajo de las dos, techo arriba de la primera, pared a la derecha.
    const solid = new Set(['16,32', '32,32', '16,0', '48,16']);
    const strips = breakableBacking(
      [
        [16, 16],
        [32, 16],
      ],
      (x, y) => solid.has(`${x},${y}`),
      16,
      8,
    );
    expect(strips).toEqual([
      { cellX: 16, cellY: 16, side: 'above', x: 16, y: 8, width: 16, height: 8 },
      { cellX: 16, cellY: 16, side: 'below', x: 16, y: 32, width: 16, height: 8 },
      { cellX: 32, cellY: 16, side: 'below', x: 32, y: 32, width: 16, height: 8 },
      { cellX: 32, cellY: 16, side: 'right', x: 48, y: 16, width: 8, height: 16 },
    ]);
    expect(breakableBacking([[16, 16]], () => true, 16, 0)).toEqual([]);
  });

  it('el color de la franja de la roca del tileset: el que más se repite (el barro, no la grieta)', () => {
    expect(mostFrequentColor([0x111111, 0x5a4030, 0x5a4030, 0xd0b080, 0x5a4030])).toBe(0x5a4030);
    expect(mostFrequentColor([])).toBeNull();
  });

  it('de dónde sale el color: las filas o columnas del bloque que dan a la vecina', () => {
    expect(backingSource('below', 16, 8)).toEqual({ x: 0, y: 8, width: 16, height: 8 });
    expect(backingSource('above', 16, 8)).toEqual({ x: 0, y: 0, width: 16, height: 8 });
    expect(backingSource('left', 16, 3)).toEqual({ x: 0, y: 0, width: 3, height: 16 });
    expect(backingSource('right', 16, 3)).toEqual({ x: 13, y: 0, width: 3, height: 16 });
  });
});
