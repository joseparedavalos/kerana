import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { LEVELS } from '../src/data/levels';
import {
  baleCords,
  blockShape,
  bodyEdgeColor,
  BREAKABLE_LOOKS,
  breakableLookFor,
  CRACK_GLOW,
  cutPieces,
  DEFAULT_BREAKABLE_LOOK,
  paintBale,
  paintRock,
  paintRockBits,
  paintStrawWisps,
  TILE,
  type BlockShape,
  type PaintedBlock,
} from '../src/entities/breakablePaint';
import { alphaAt, colorAt } from '../src/systems/pixelArt';

// S133: el fardo y la roca que se rompen, en pixel art por código. Los bloques de verdad de l2 a l7, sacados del mapa.
const MAPS = import.meta.glob('../public/assets/maps/*.json', { eager: true, import: 'default' }) as Record<string, any>;
const ART = GAMEPLAY.breakable.art;
const M = ART.marginPx;

interface Block {
  level: string;
  biome: string;
  kind: 'rock' | 'brittle';
  x: number;
  y: number;
  shape: BlockShape;
  cells: number;
}

/** Los bloques del nivel (los rompibles de la misma clase que se tocan), con lo que hay alrededor según Ground. */
function blocksOf(id: string): Block[] {
  const file = Object.keys(MAPS).find((f) => f.endsWith(`/${id}.json`))!;
  const map = MAPS[file];
  const ground: number[] = map.layers.find((l: any) => l.name === 'Ground').data;
  const filled = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && ground[y * map.width + x] !== 0;
  const objs = map.layers.filter((l: any) => l.type === 'objectgroup').flatMap((l: any) => l.objects).filter((o: any) => (o.type || o.class) === 'Breakable');
  const cells = objs
    .map((o: any) => ({ x: o.x / TILE, y: o.y / TILE, kind: (o.properties ?? []).find((p: any) => p.name === 'kind')?.value ?? 'rock' }))
    .filter((c: any) => c.kind !== 'liana');
  const seen = new Set<string>();
  const out: Block[] = [];
  for (const c of cells) {
    if (seen.has(`${c.x},${c.y}`)) continue;
    const group = [c];
    seen.add(`${c.x},${c.y}`);
    for (let i = 0; i < group.length; i++)
      for (const d of cells)
        if (!seen.has(`${d.x},${d.y}`) && d.kind === c.kind && Math.abs(d.x - group[i].x) + Math.abs(d.y - group[i].y) === 1) {
          seen.add(`${d.x},${d.y}`);
          group.push(d);
        }
    const x0 = Math.min(...group.map((g) => g.x));
    const y0 = Math.min(...group.map((g) => g.y));
    const rel = group.map((g) => [g.x - x0, g.y - y0] as [number, number]);
    const biome = (LEVELS as any)[id].biome as string;
    out.push({ level: id, biome, kind: c.kind, x: x0, y: y0, shape: blockShape(rel, (cx, cy) => filled(x0 + cx, y0 + cy)), cells: group.length });
  }
  return out;
}

const LEVEL_IDS = ['l2', 'l3', 'l4', 'l5', 'l6', 'l7'];
const ALL = LEVEL_IDS.flatMap(blocksOf);
const seedOf = (b: Block): number => (b.x * 7 + b.y * 13) % 997;
const paint = (b: Block): PaintedBlock => {
  const look = breakableLookFor(b.biome);
  return b.kind === 'brittle' ? paintBale(b.shape, look.bale, seedOf(b), M, ART.cordGapPx, ART.pieceCellPx.brittle) : paintRock(b.shape, look.rock, seedOf(b), M, ART.pieceCellPx.rock);
};
const PAINTED = ALL.map((b) => ({ b, p: paint(b) }));

/** El píxel del cuerpo en el bloque (px relativos a la esquina del bloque). */
const bodyAlpha = (p: PaintedBlock, x: number, y: number): number => alphaAt(p.body, x + M, y + M);
const inBlock = (b: Block, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < b.shape.cols * TILE && y < b.shape.rows * TILE && b.shape.at(x >> 4, y >> 4) === 'block';
/** ¿El píxel queda a menos de `d` px de un borde del bloque que da al aire? */
const nearAir = (b: Block, x: number, y: number, d: number): boolean => {
  for (let j = -d; j <= d; j++)
    for (let i = -d; i <= d; i++) {
      const xx = x + i;
      const yy = y + j;
      if (!inBlock(b, xx, yy) && b.shape.at(Math.floor(xx / TILE), Math.floor(yy / TILE)) === 'air') return true;
    }
  return false;
};

describe('el fardo y la roca de l2 a l7 (S133)', () => {
  it('los bloques de los mapas: 105 casillas de fardo y 95 de roca', () => {
    expect(ALL.filter((b) => b.kind === 'brittle').reduce((n, b) => n + b.cells, 0)).toBe(105);
    expect(ALL.filter((b) => b.kind === 'rock').reduce((n, b) => n + b.cells, 0)).toBe(95);
  });

  it('cada bioma con rompibles tiene su fardo; campo, montaña y ciudad, además su roca', () => {
    for (const id of LEVEL_IDS) expect(BREAKABLE_LOOKS[(LEVELS as any)[id].biome]).toBeDefined();
    const bales = new Set(LEVEL_IDS.map((id) => BREAKABLE_LOOKS[(LEVELS as any)[id].biome].bale.straw.join()));
    expect(bales.size).toBeGreaterThanOrEqual(5);
    const rocks = ['campo', 'montana', 'ciudad'].map((b) => BREAKABLE_LOOKS[b].rock);
    expect(new Set(rocks.map((r) => r.texture)).size).toBe(3);
    for (const r of rocks) expect(r.stone).not.toEqual(DEFAULT_BREAKABLE_LOOK.rock.stone);
    // La luz de todas las grietas es el dorado del tajo cargado.
    for (const r of rocks) expect(r.glow).toContain(GAMEPLAY.breakable.rockGlowColor);
    expect(CRACK_GLOW).toContain(GAMEPLAY.breakable.rockGlowColor);
  });

  it('el fardo tapa entero su bloque (debajo está la casilla 22 del tileset, que no se tiene que asomar)', () => {
    for (const { b, p } of PAINTED.filter((q) => q.b.kind === 'brittle'))
      for (let y = 0; y < b.shape.rows * TILE; y++)
        for (let x = 0; x < b.shape.cols * TILE; x++) if (inBlock(b, x, y)) expect(bodyAlpha(p, x, y), `${b.level} ${b.x},${b.y} (${x},${y})`).toBe(255);
  });

  it('la roca tapa su bloque salvo las mordidas del borde que da al aire', () => {
    for (const { b, p } of PAINTED.filter((q) => q.b.kind === 'rock'))
      for (let y = 0; y < b.shape.rows * TILE; y++)
        for (let x = 0; x < b.shape.cols * TILE; x++)
          if (inBlock(b, x, y) && bodyAlpha(p, x, y) < 255) expect(nearAir(b, x, y, 3), `${b.level} ${b.x},${b.y} (${x},${y})`).toBe(true);
  });

  it('nada del dibujo sale hacia el suelo vecino: solo las puntas de la paja salen al aire', () => {
    for (const { b, p } of PAINTED) {
      for (let y = -M; y < b.shape.rows * TILE + M; y++)
        for (let x = -M; x < b.shape.cols * TILE + M; x++) {
          if (inBlock(b, x, y) || bodyAlpha(p, x, y) === 0) continue;
          expect(b.kind, `${b.level} ${b.x},${b.y} (${x},${y})`).toBe('brittle');
          expect(b.shape.at(Math.floor(x / TILE), Math.floor(y / TILE)), `${b.level} ${b.x},${b.y} (${x},${y})`).toBe('air');
        }
    }
  });

  it('el fardo lleva sus cuerdas y la paja de su bioma; las puntas al aire, de paja', () => {
    for (const { b, p } of PAINTED.filter((q) => q.b.kind === 'brittle')) {
      const look = breakableLookFor(b.biome).bale;
      const colors = new Set<number>();
      for (let y = 0; y < p.body.height; y++) for (let x = 0; x < p.body.width; x++) if (alphaAt(p.body, x, y)) colors.add(colorAt(p.body, x, y));
      expect(look.rope.filter((c) => colors.has(c)).length, `${b.level} ${b.x},${b.y}`).toBeGreaterThanOrEqual(2);
      expect(look.straw.filter((c) => colors.has(c)).length, `${b.level} ${b.x},${b.y}`).toBeGreaterThanOrEqual(4);
    }
    // Una cuerda por fardo de una casilla; en los altos, una cada 17 a 23 px.
    expect(baleCords(16, 3)).toHaveLength(1);
    for (const h of [32, 48, 64, 80]) {
      const c = baleCords(h, 5, ART.cordGapPx);
      expect(c.length).toBeGreaterThanOrEqual(Math.floor(h / ART.cordGapPx[1]));
      for (let i = 1; i < c.length; i++) expect(c[i].y - c[i - 1].y).toBeGreaterThanOrEqual(ART.cordGapPx[0]);
    }
  });

  it('la roca tiene grietas hondas con luz (el cuadro aparte), y la luz solo cae sobre la piedra', () => {
    for (const { b, p } of PAINTED.filter((q) => q.b.kind === 'rock')) {
      const look = breakableLookFor(b.biome).rock;
      let core = 0;
      for (let y = 0; y < p.glow!.height; y++)
        for (let x = 0; x < p.glow!.width; x++) {
          if (!alphaAt(p.glow!, x, y)) continue;
          expect(alphaAt(p.body, x, y), `${b.level} ${b.x},${b.y} (${x},${y})`).toBe(255);
          if (alphaAt(p.glow!, x, y) === 255 && (colorAt(p.glow!, x, y) === look.glow[2] || colorAt(p.glow!, x, y) === look.glow[3])) core++;
        }
      // Lo hondo: al menos 6 px de luz plena por casilla.
      expect(core, `${b.level} ${b.x},${b.y}`).toBeGreaterThanOrEqual(6 * b.cells);
    }
  });

  it('la grieta grande atraviesa el bloque de punta a punta (en los de una columna, de arriba abajo)', () => {
    for (const { b, p } of PAINTED.filter((q) => q.b.kind === 'rock' && q.b.shape.cols === 1)) {
      const H = b.shape.rows * TILE;
      const lit = (y: number): boolean => {
        for (let x = 0; x < TILE; x++) if (alphaAt(p.glow!, x + M, y + M) >= 210) return true;
        return false;
      };
      let rows = 0;
      for (let y = 0; y < H; y++) if (lit(y)) rows++;
      expect(rows / H, `${b.level} ${b.x},${b.y}`).toBeGreaterThan(0.8);
    }
  });

  it('no se repite el mismo cuadrito: las casillas de un bloque son distintas, y dos bloques iguales también', () => {
    const tileOf = (p: PaintedBlock, c: number, r: number): string => {
      const out: number[] = [];
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) out.push(colorAt(p.body, c * TILE + x + M, r * TILE + y + M));
      return out.join();
    };
    for (const { b, p } of PAINTED) {
      if (b.cells < 2) continue;
      const seen = new Set<string>();
      for (let r = 0; r < b.shape.rows; r++) for (let c = 0; c < b.shape.cols; c++) if (b.shape.at(c, r) === 'block') seen.add(tileOf(p, c, r));
      expect(seen.size, `${b.level} ${b.x},${b.y}`).toBe(b.cells);
    }
    // Dos fardos de 1 × 2 en el mismo nivel no salen iguales.
    const twins = PAINTED.filter((q) => q.b.level === 'l7' && q.b.kind === 'brittle' && q.b.cells === 2);
    expect(twins.length).toBeGreaterThan(1);
    expect(tileOf(twins[0].p, 0, 0)).not.toBe(tileOf(twins[1].p, 0, 0));
  });

  it('siempre sale igual (sin azar del juego)', () => {
    for (const { b, p } of PAINTED.slice(0, 8)) {
      const again = paint(b).body.data;
      expect(again.every((v, i) => v === p.body.data[i])).toBe(true);
    }
  });

  it('los pedazos al romperse son el mismo dibujo: entre todos suman el bloque', () => {
    for (const { b, p } of PAINTED) {
      const pieces = cutPieces(p.body, p.labels, 0, 0);
      let sum = 0;
      for (const q of pieces) for (let i = 3; i < q.px.data.length; i += 4) if (q.px.data[i]) sum++;
      let body = 0;
      for (let i = 3; i < p.body.data.length; i += 4) if (p.body.data[i]) body++;
      expect(sum, `${b.level} ${b.x},${b.y}`).toBe(body);
      // Al menos tres pedazos por casilla (un fardo de una casilla no vuela entero), y ninguno del tamaño del bloque.
      expect(pieces.length, `${b.level} ${b.x},${b.y}`).toBeGreaterThanOrEqual(b.kind === 'brittle' ? 3 * b.cells : 2);
      for (const q of pieces) expect(q.px.width * q.px.height).toBeLessThan(p.body.width * p.body.height);
    }
  });

  it('los sueltos de «Destellos»: briznas de paja y chispas de la luz', () => {
    for (const id of LEVEL_IDS) {
      const look = breakableLookFor((LEVELS as any)[id].biome);
      for (const w of paintStrawWisps(look.bale)) {
        let x = 0;
        while (!alphaAt(w, x, 0)) x++;
        expect(look.bale.straw).toContain(colorAt(w, x, 0));
      }
      const [spark] = paintRockBits(look.rock);
      expect(look.rock.glow).toContain(colorAt(spark, 0, 0));
    }
  });

  it('el respaldo (S130) toma el color del borde del dibujo nuevo que da a la vecina: paja o piedra, no el contorno', () => {
    const SIDES = [['above', 0, -1], ['below', 0, 1], ['left', -1, 0], ['right', 1, 0]] as const;
    let strips = 0;
    const bodyColors = new Map<PaintedBlock, Set<number>>();
    for (const { b, p } of PAINTED) {
      const look = breakableLookFor(b.biome);
      const outline = b.kind === 'brittle' ? look.bale.outline : look.rock.outline;
      if (!bodyColors.has(p)) {
        const set = new Set<number>();
        for (let y = 0; y < p.body.height; y++) for (let x = 0; x < p.body.width; x++) if (alphaAt(p.body, x, y) === 255) set.add(colorAt(p.body, x, y));
        bodyColors.set(p, set);
      }
      for (let r = 0; r < b.shape.rows; r++)
        for (let c = 0; c < b.shape.cols; c++)
          for (const [side, dx, dy] of SIDES) {
            if (b.shape.at(c, r) !== 'block' || b.shape.at(c + dx, r + dy) !== 'solid') continue;
            const color = bodyEdgeColor(p, c, r, side, GAMEPLAY.breakable.backing.px, outline);
            expect(color, `${b.level} ${b.x},${b.y} ${side}`).not.toBeNull();
            expect(color).not.toBe(outline);
            // Un color del dibujo mismo (la paja, la piedra o la sombra del pie), no uno inventado.
            expect(bodyColors.get(p)!.has(color!), `${b.level} ${b.x},${b.y} ${side}`).toBe(true);
            strips++;
          }
    }
    expect(strips).toBeGreaterThan(50);
  });
});
