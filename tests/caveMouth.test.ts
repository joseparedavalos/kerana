import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { LEVELS } from '../src/data/levels';
import {
  caveAirLight,
  caveCropEdges,
  cornerLight,
  daylight,
  findMouths,
  lightAt,
  pathDistance,
  type CaveGrid,
  type CaveRect,
} from '../src/systems/caveMouthLogic';
import { mouthBands, mouthEdge, mouthGlowPixels, paintMouthArch, paintMouthRim } from '../src/systems/caveMouthArt';

// S122: las bocas de cueva de l1. La luz se mide sobre la roca del mapa (no sobre el borde de los rect `Cave`): no hay
// ninguna recta donde se juntan la cueva y afuera, la cara de afuera del cerro va con la luz de afuera, la luz entra unos
// tiles y se apaga, y el fondo de cueva se corta dentro de la roca con un borde dentado en la abertura.
const MAPS = import.meta.glob('../public/assets/maps/*.json', { eager: true, import: 'default' }) as Record<string, any>;
const T = 16;
const CFG = GAMEPLAY.backdrop.caveMouth;
const LIGHT = { ...CFG.light, seed: 122 };

function l1(): { grid: CaveGrid; rects: CaveRect[]; units: { x: number; y: number; width: number; height: number }[] } {
  const file = Object.keys(MAPS).find((f) => f.endsWith('/l1.json'))!;
  const map = MAPS[file];
  const { width, height } = map;
  const data: number[] = map.layers.find((l: any) => l.name === 'Ground').data;
  const objects = map.layers.find((l: any) => l.type === 'objectgroup').objects.filter((o: any) => (o.type ?? o.class) === 'Cave');
  const units = objects.map((o: any) => ({ x: o.x, y: o.y, width: o.width, height: o.height }));
  const inRect = (x: number, y: number) =>
    units.some((r: any) => (x + 0.5) * T >= r.x && (x + 0.5) * T < r.x + r.width && (y + 0.5) * T >= r.y && (y + 0.5) * T < r.y + r.height);
  const grid: CaveGrid = { width, height, solid: (x, y) => data[y * width + x] > 0, inCave: inRect };
  const rects = units.map((r: any) => ({ x: r.x / T, y: r.y / T, width: r.width / T, height: r.height / T }));
  return { grid, rects, units };
}

const { grid, rects } = l1();
const air = caveAirLight(grid, LIGHT);
const corners = cornerLight(grid, air, LIGHT);
const mouths = findMouths(grid);
const cw = grid.width + 1;
const C = (x: number, y: number) => corners[y * cw + x];

describe('las bocas de l1 (S122)', () => {
  it('solo l1 tiene bocas', () => {
    const withMouths = Object.values(LEVELS).filter((d) => d.caveMouths);
    expect(withMouths.map((d) => d.id)).toEqual(['l1']);
  });

  it('encuentra las dos bocas: la de la cueva inicial (x 45) y la de la cueva del medio (x 230)', () => {
    expect(mouths).toEqual([
      { edge: 45, top: 8, bottom: 11, cave: 'left', wallTop: 8, wallBottom: 11 },
      { edge: 230, top: 4, bottom: 7, cave: 'right', wallTop: 4, wallBottom: 10 },
    ]);
  });

  it('el camino más corto no se cuela por la esquina de dos rocas', () => {
    // 3 × 3: aire en las esquinas de una diagonal, roca en las otras dos celdas de al lado.
    const solid = new Set(['1,0', '0,1']);
    const d = pathDistance(2, 2, (x, y) => x === 0 && y === 0, (x, y) => !solid.has(`${x},${y}`));
    expect(d[3]).toBe(Infinity);
  });
});

describe('la luz del día que entra por la boca', () => {
  it('siempre da lo mismo', () => {
    expect(Array.from(cornerLight(grid, caveAirLight(grid, LIGHT), LIGHT))).toEqual(Array.from(corners));
  });

  it('entra unos tiles por el aire de la cueva y se apaga', () => {
    expect(daylight(0, LIGHT)).toBe(1);
    expect(daylight(LIGHT.reach, LIGHT)).toBe(0);
    // La primera columna de aire de cada boca, casi entera; a `reach` tiles hacia adentro, nada.
    const at = (x: number, y: number) => air[y * grid.width + x];
    expect(at(44, 10)).toBeGreaterThan(0.9);
    expect(at(230, 6)).toBeGreaterThan(0.9);
    expect(at(44 - Math.ceil(LIGHT.reach) - 1, 10)).toBe(0);
    expect(at(230 + Math.ceil(LIGHT.reach) + 2, 9)).toBe(0);
    // La cámara de la reja, cerrada, y la arena, lejos: como la cueva de antes.
    expect(at(232, 25)).toBe(0);
    expect(at(330, 25)).toBe(0);
  });

  it('la cara de afuera del cerro va con la luz de afuera, arriba y abajo de cada boca', () => {
    for (let y = 0; y <= 8; y++) expect(C(45, y), `boca 1, cara x 44, esquina fila ${y}`).toBe(1);
    for (let y = 0; y <= 4; y++) expect(C(230, y), `boca 2, cara x 230, esquina fila ${y}`).toBe(1);
    for (let y = 8; y <= grid.height; y++) expect(C(227, y), `boca 2, cara x 227, esquina fila ${y}`).toBe(1);
  });

  it('la roca honda de la cueva queda como antes (luz 0) y la de afuera lejos de las cuevas, igual que siempre (luz 1)', () => {
    // Bajo la arena de Teju Jagua y en la roca entre las galerías, lejos de las bocas.
    for (const [x, y] of [
      [330, 34],
      [300, 20],
      [10, 30],
    ]) {
      expect(C(x, y), `x ${x}, fila ${y}`).toBeLessThan(0.02);
    }
    // El cerro de la ladera, lejos de las dos cuevas.
    for (let y = 0; y <= grid.height; y++) for (let x = 70; x <= 200; x++) expect(C(x, y)).toBe(1);
  });

  it('no hay costura dentro de la roca: la luz cambia de a poco entre dos esquinas vecinas, en todo el nivel', () => {
    // Esquinas rodeadas de roca (las que tocan aire toman su luz: la cara de afuera, 1; la de una cámara oscura, 0).
    const inner = (x: number, y: number) =>
      x > 0 && y > 0 && x < grid.width && y < grid.height && grid.solid(x - 1, y - 1) && grid.solid(x, y - 1) && grid.solid(x - 1, y) && grid.solid(x, y);
    let worst = { d: 0, at: '' };
    for (let y = 0; y <= grid.height; y++) {
      for (let x = 0; x <= grid.width; x++) {
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ]) {
          if (x + dx > grid.width || y + dy > grid.height || !inner(x, y) || !inner(x + dx, y + dy)) continue;
          const d = Math.abs(C(x + dx, y + dy) - C(x, y));
          if (d > worst.d) worst = { d, at: `${x},${y} → ${x + dx},${y + dy}` };
        }
      }
    }
    // Antes, el borde del rect: de 0 a 1 de golpe, en el borde de una casilla. Ahora el tinte se interpola entre las
    // esquinas: lo más que cambia es un degradado de una casilla entera, donde la roca es fina entre una cueva oscura y
    // el cielo (el techo de la cueva inicial, x 42-43).
    expect(worst.d, worst.at).toBeLessThan(0.55);
  });

  it('el límite de la luz no es una recta vertical: la media luz cae en columnas distintas y la luz cambia a lo largo de la columna', () => {
    for (const [m, x0, x1, rows] of [
      [mouths[0], 20, 46, [12, 14, 16, 18, 20, 22, 24]],
      [mouths[1], 226, 250, [12, 14, 16, 18, 20]],
    ] as const) {
      const cols: number[] = [];
      for (const y of rows) {
        // Primera columna, desde afuera, en que la luz baja de la mitad.
        const order = m.cave === 'left' ? [...Array(x1 - x0).keys()].map((i) => x1 - i) : [...Array(x1 - x0).keys()].map((i) => x0 + i);
        const hit = order.find((x) => C(x, y) < 0.5);
        if (hit !== undefined) cols.push(hit);
      }
      expect(new Set(cols).size, `boca x ${m.edge}: ${cols.join(', ')}`).toBeGreaterThanOrEqual(2);
      // En la columna media del límite, la luz no es la misma de arriba abajo (si lo fuera, el borde sería una recta).
      const mid = Math.round(cols.reduce((a, b) => a + b, 0) / cols.length);
      const along = rows.map((y) => C(mid, y));
      expect(Math.max(...along) - Math.min(...along), `boca x ${m.edge}, columna ${mid}: ${along.map((v) => v.toFixed(2)).join(' ')}`).toBeGreaterThan(0.25);
    }
  });

  it('interpola la luz dentro de la casilla', () => {
    expect(lightAt(corners, grid.width, grid.height, T, 45 * T, 4 * T)).toBe(C(45, 4));
    const mid = lightAt(corners, grid.width, grid.height, T, 40.5 * T, 12 * T);
    expect(mid).toBeCloseTo((C(40, 12) + C(41, 12)) / 2, 5);
  });
});

describe('el fondo de cueva se corta dentro de la roca', () => {
  const crops = caveCropEdges(grid, rects, T, CFG.cropInset);

  it('el corte de cada rect cae dentro de una casilla de roca en toda fila con roca en el borde', () => {
    expect(crops).toEqual([
      { left: 0, right: 45 * T - CFG.cropInset },
      { left: 230 * T + CFG.cropInset, right: 354 * T },
      { left: 228 * T - CFG.cropInset, right: 231 * T },
    ]);
  });

  it('en la abertura, el fondo de cueva llega a un borde dentado más allá del corte, sin una recta', () => {
    for (const [i, m] of mouths.entries()) {
      const rect = rects.find((r) => (m.cave === 'left' ? m.edge - 1 : m.edge) >= r.x && (m.cave === 'left' ? m.edge - 1 : m.edge) < r.x + r.width)!;
      const crop = m.cave === 'left' ? crops[rects.indexOf(rect)].right : crops[rects.indexOf(rect)].left;
      const bands = mouthBands(m, T, CFG.edge, 122 * 7 + i, crop);
      expect(bands.length).toBeLessThanOrEqual(48);
      const edges = new Set<number>();
      for (let y = m.top * T; y < (m.bottom + 1) * T; y++) {
        const b = bands.find((r) => y >= r.y0 && y < r.y1);
        expect(b, `boca ${m.edge}, y ${y}`).toBeDefined();
        const reach = m.cave === 'left' ? b!.x1 - m.edge * T : m.edge * T - b!.x0;
        expect(reach).toBeGreaterThanOrEqual(1);
        edges.add(reach);
      }
      expect(edges.size, `boca ${m.edge}`).toBeGreaterThanOrEqual(4);
      // En la pared que sigue la boca (boca 2, filas 8 a 10), el fondo entra en la roca de afuera: sus muescas, cueva.
      for (let y = (m.bottom + 1) * T; y < (m.wallBottom + 1) * T; y++) expect(mouthEdge(m, T, CFG.edge, 122 * 7 + i, y)).toBe(CFG.edge.wallIn);
    }
  });
});

describe('el arte de las bocas', () => {
  const light = { at: (x: number, y: number) => lightAt(corners, grid.width, grid.height, T, x, y), dark: GAMEPLAY.backdrop.caveRockTint };
  const count = (data: Uint8ClampedArray) => {
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n++;
    return n;
  };

  it('siempre da lo mismo, y tiene roca, musgo, raíces y lianas', () => {
    for (const [i, m] of mouths.entries()) {
      const a = paintMouthArch(grid, m, T, CFG.arch, CFG.palette, 122 * 13 + i, light);
      const b = paintMouthArch(grid, m, T, CFG.arch, CFG.palette, 122 * 13 + i, light);
      expect(Array.from(a.px.data)).toEqual(Array.from(b.px.data));
      expect(count(a.px.data)).toBeGreaterThan(400);
      // Hay pasto/musgo (verde dominante) y raíces (rojo sobre azul, oscuras).
      let green = 0;
      let brown = 0;
      for (let p = 0; p < a.px.data.length; p += 4) {
        const [r, g, bl, al] = [a.px.data[p], a.px.data[p + 1], a.px.data[p + 2], a.px.data[p + 3]];
        if (al === 0) continue;
        if (g > r + 10 && g > bl + 10) green++;
        if (r > bl + 12 && r > g) brown++;
      }
      expect(green, `boca ${m.edge}: verde`).toBeGreaterThan(40);
      expect(brown, `boca ${m.edge}: raíces`).toBeGreaterThan(15);
    }
  });

  it('no cuelga nada sobre lo que ya cuelga (la liana que se corta)', () => {
    const m = mouths[0];
    const clear: [number, number][] = [[40 * T, 46 * T]];
    const a = paintMouthArch(grid, m, T, CFG.arch, CFG.palette, 1, light, clear);
    const b = paintMouthArch(grid, m, T, CFG.arch, CFG.palette, 1, light);
    // Las raíces y las lianas de esa franja no están: el dibujo tiene menos píxeles por debajo del techo.
    const below = (p: typeof a) => {
      let n = 0;
      const ceilRow = (m.top * T - p.y) * p.detail + CFG.arch.browDown * p.detail + 4;
      for (let y = ceilRow; y < p.px.height; y++) for (let x = 0; x < p.px.width; x++) if (p.px.data[(y * p.px.width + x) * 4 + 3] > 0) n++;
      return n;
    };
    expect(below(a)).toBeLessThan(below(b));
  });

  it('el filo va del lado de la cueva del borde dentado, en toda la abertura', () => {
    for (const [i, m] of mouths.entries()) {
      const rim = paintMouthRim(m, T, CFG.edge, CFG.palette, 122 * 7 + i, light);
      expect(rim.px.height).toBe((m.bottom - m.top + 1) * T);
      for (let row = 0; row < rim.px.height; row++) {
        const y = rim.y + row;
        const ub = mouthEdge(m, T, CFG.edge, 122 * 7 + i, y)!;
        const xs: number[] = [];
        for (let x = 0; x < rim.px.width; x++) if (rim.px.data[(row * rim.px.width + x) * 4 + 3] > 0) xs.push(rim.x + x);
        expect(xs.length, `boca ${m.edge}, y ${y}`).toBeGreaterThan(0);
        for (const x of xs) {
          const u = m.cave === 'left' ? x - m.edge * T : m.edge * T - 1 - x;
          expect(u).toBeLessThan(ub);
        }
      }
    }
  });

  it('la luz sobre el fondo: adentro cerca de la boca sí, del lado del cielo más allá del borde no', () => {
    const color = 0xffffff;
    for (const [i, m] of mouths.entries()) {
      const g = mouthGlowPixels(grid, air, m, T, CFG.edge, 122 * 7 + i, CFG.light.reach, color, 1, CFG.glow.res);
      const at = (wx: number, wy: number) => {
        const tx = Math.floor((wx - g.x) / g.res);
        const ty = Math.floor((wy - g.y) / g.res);
        return g.px.data[(ty * g.px.width + tx) * 4];
      };
      const s = m.cave === 'left' ? 1 : -1;
      const yMid = ((m.top + m.bottom + 1) / 2) * T;
      expect(at(m.edge * T - s * 8, yMid), `boca ${m.edge}: adentro`).toBeGreaterThan(200);
      expect(at(m.edge * T + s * (CFG.edge.outTop + CFG.edge.outJag + 4), yMid), `boca ${m.edge}: afuera`).toBe(0);
    }
  });
});
