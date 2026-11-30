import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { shownState, SwitchBoard, SwitchMotor, switchLinks, type SwitchTarget } from '../src/entities/SwitchMotor';
import { es } from '../src/i18n/es';
import { buildTiledMap, parseAscii } from '../tools/lib/ascii-map.mjs';

// S125: la salida de la cueva inicial de l1 es una reja (reja_salida, x 41, filas 8-11) en lugar de la liana. La piedra
// de abajo (x 27) abre solo la reja del nicho (reja_cueva) por 5 s; la de adentro (x 39, fila 5) abre la salida para
// siempre y la del nicho otros 5 s, para salir de ahí.

const T = 16;
type Obj = { type: string; x: number; y: number; width: number; height: number; properties?: { name: string; value: unknown }[] };
type TiledMap = { width: number; height: number; layers: { name: string; type: string; data?: number[]; objects?: Obj[] }[] };
const MAPS = import.meta.glob('../public/assets/maps/*.json', { eager: true, import: 'default' }) as Record<string, TiledMap>;
const map = MAPS['../public/assets/maps/l1.json'];
const objs = (map.layers.find((l) => l.type === 'objectgroup')?.objects ?? []).map((o) => ({
  ...o,
  props: Object.fromEntries((o.properties ?? []).map((q) => [q.name, q.value])) as Record<string, unknown>,
}));
const of = (type: string) => objs.filter((o) => o.type === type);
const tiles = (o: Obj) => [o.x / T, o.y / T, o.width / T, o.height / T];
const gate = (id: string) => of('Gate').find((o) => o.props.id === id)!;
const switchAt = (x: number, y: number) => of('Switch').find((o) => o.x === x * T && o.y === y * T)!;
const WARN = GAMEPLAY.switches.warnMs;

/** Reja de mentira: guarda si tiene energía. */
class FakeGate implements SwitchTarget {
  open = false;
  setPowered(on: boolean): void {
    this.open = on;
  }
}

/** El tablero de la cueva inicial armado con los datos del mapa, como en LevelScene. */
function caveBoard() {
  const board = new SwitchBoard();
  const gates = { reja_cueva: new FakeGate(), reja_salida: new FakeGate() };
  for (const [id, g] of Object.entries(gates)) board.addTarget(id, g);
  const make = (o: (typeof objs)[number]) => {
    const motors = switchLinks((k) => o.props[k]).map((l) => {
      const motor = new SwitchMotor({ timerMs: l.timerMs, warnMs: WARN });
      board.addSwitch(l.targetId, motor);
      return motor;
    });
    return {
      motors,
      hit: () => motors.forEach((m) => m.hit()),
      step: (ms: number) => {
        for (let t = 0; t < ms; t += 100) motors.forEach((m) => m.step(Math.min(100, ms - t)));
        board.update();
      },
    };
  };
  return { board, gates, below: make(switchAt(27, 11)), inside: make(switchAt(39, 5)) };
}

describe('l1: la reja de la salida de la cueva inicial (S125)', () => {
  it('la liana de x 41 ya no está; la de x 285 sí', () => {
    const lianas = of('Breakable').filter((o) => o.props.kind === 'liana');
    expect(lianas.map(tiles)).toEqual([[285, 11, 1, 3]]);
  });

  it('una reja como la del nicho, en x 41 y de las filas 8 a 11 (la altura que tenía la liana)', () => {
    expect(tiles(gate('reja_salida'))).toEqual([41, 8, 1, 4]);
    expect(gate('reja_salida').type).toBe(gate('reja_cueva').type);
    // La del nicho no cambia.
    expect(tiles(gate('reja_cueva'))).toEqual([38, 3, 1, 3]);
    expect(of('Gate').length).toBe(4);
  });

  it('la piedra de abajo abre solo la del nicho, por 5 s; la de adentro, la salida para siempre y la del nicho 5 s', () => {
    expect(switchLinks((k) => switchAt(27, 11).props[k])).toEqual([{ targetId: 'reja_cueva', timerMs: 5000 }]);
    expect(switchLinks((k) => switchAt(39, 5).props[k])).toEqual([
      { targetId: 'reja_salida', timerMs: 0 },
      { targetId: 'reja_cueva', timerMs: 5000 },
    ]);
    // Ninguna otra piedra ni farol del nivel nombra la salida.
    const naming = objs.filter((o) => o.props.target === 'reja_salida' || o.props.target2 === 'reja_salida');
    expect(naming.map(tiles)).toEqual([[39, 5, 1, 1]]);
  });

  it('el acertijo: la de abajo abre el nicho, la de adentro abre la salida y deja salir del nicho', () => {
    const { gates, below, inside } = caveBoard();
    below.hit();
    below.step(0);
    expect(gates).toMatchObject({ reja_cueva: { open: true }, reja_salida: { open: false } });
    below.step(5000);
    expect(gates).toMatchObject({ reja_cueva: { open: false }, reja_salida: { open: false } });
    // Encerrada en el nicho: la de adentro abre las dos.
    inside.hit();
    inside.step(0);
    expect(gates).toMatchObject({ reja_cueva: { open: true }, reja_salida: { open: true } });
    inside.step(4900);
    expect(gates.reja_cueva.open).toBe(true);
    inside.step(200);
    expect(gates).toMatchObject({ reja_cueva: { open: false }, reja_salida: { open: true } });
    inside.step(10 * 60000);
    expect(gates.reja_salida.open).toBe(true);
    // Otro golpe vuelve a abrir la del nicho otros 5 s.
    inside.hit();
    inside.step(0);
    expect(gates.reja_cueva.open).toBe(true);
  });

  it('la piedra de adentro avisa mientras la del nicho está por cerrarse y después queda encendida', () => {
    const { inside } = caveBoard();
    expect(shownState(inside.motors)).toBe('off');
    inside.hit();
    expect(shownState(inside.motors)).toBe('on');
    inside.step(5000 - WARN + 100);
    expect(shownState(inside.motors)).toBe('closing');
    inside.step(WARN);
    expect(shownState(inside.motors)).toBe('on');
  });

  it('no hay otro camino para salir: con la salida cerrada, ningún hueco de la cueva llega afuera', () => {
    const ground = map.layers.find((l) => l.name === 'Ground')!.data!;
    const W = map.width;
    const H = map.height;
    const spawn = of('PlayerSpawn')[0]!;
    // Todo lo que no es terreno se da por recorrible (más que lo que Kerana puede de verdad): si así no sale, no sale.
    // La reja del nicho, abierta (la peor). La de la salida, cerrada o abierta.
    const reach = (exitClosed: boolean) => {
      const wall = (x: number, y: number) =>
        ground[y * W + x] !== 0 || (exitClosed && x === 41 && y >= 8 && y <= 11);
      const seen = new Set<number>();
      const stack = [[Math.floor(spawn.x / T), Math.floor((spawn.y - 1) / T)]];
      let maxX = 0;
      while (stack.length > 0) {
        const [x, y] = stack.pop()!;
        if (x < 0 || y < 0 || x >= W || y >= H || seen.has(y * W + x) || wall(x, y)) continue;
        seen.add(y * W + x);
        maxX = Math.max(maxX, x);
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      return maxX;
    };
    expect(reach(true)).toBe(40);
    expect(reach(false)).toBeGreaterThan(44);
  });

  it('el cartel 3 dice «{attack}: abrir» y está al lado de la piedra de abajo, sin taparla', () => {
    const signs = of('Sign').filter((o) => o.x < 45 * T);
    const sign = signs.find((o) => o.props.textKey === 'hint.l1.switch')!;
    expect(es['hint.l1.switch']).toBe('{attack}: abrir');
    // Su poste (un tile) va en x 26: entre el bloque de x 22-24 y la piedra de x 27.
    expect(sign.x / T - 0.5).toBe(26);
    expect(signs.map((o) => o.props.textKey)).toEqual(['hint.l1.move', 'hint.l1.jump', 'hint.l1.switch']);
    expect(objs.some((o) => o.props.textKey === 'hint.l1.attack')).toBe(false);
  });
});

describe('Switch con dos objetivos en el ASCII (S125)', () => {
  const build = (header: string, grid: string) => {
    const parsed = parseAscii(`${header}\n---\n${grid}`);
    const tiled = buildTiledMap(parsed);
    const objects = (tiled.layers.at(-1) as unknown as { objects: Obj[] }).objects;
    return { parsed, switches: objects.filter((o) => o.type === 'Switch') };
  };
  const GRID = ['.....||.', 'P.*..||.', '########'].join('\n');

  it('target2 y ms2 llegan al mapa y cuentan como Switch de esa reja', () => {
    const { parsed, switches } = build('size 8x3\nat 5,0 id=a\nat 6,0 id=b\nat 2,1 target=a ms=0 target2=b ms2=3000', GRID);
    const props = Object.fromEntries((switches[0].properties ?? []).map((p) => [p.name, p.value]));
    expect(props).toEqual({ target: 'a', ms: 0, target2: 'b', ms2: 3000 });
    // Las dos rejas tienen quien las abra: ningún aviso de reja sin Switch.
    expect(parsed.warnings).toEqual([]);
    expect(switchLinks((k) => props[k])).toEqual([
      { targetId: 'a', timerMs: 0 },
      { targetId: 'b', timerMs: 3000 },
    ]);
  });

  it('un target2 que no existe, que repite target o un ms2 suelto: error', () => {
    expect(() => build('size 8x3\nat 5,0 id=a\nat 6,0 id=b\nat 2,1 target=a target2=nada', GRID)).toThrow(/id "nada"/);
    expect(() => build('size 8x3\nat 5,0 id=a\nat 6,0 id=b\nat 2,1 target=a target2=a', GRID)).toThrow(/repite/);
    expect(() => build('size 8x3\nat 5,0 id=a\nat 6,0 id=b\nat 2,1 target=a ms2=100', GRID)).toThrow(/ms2/);
  });

  it('un Switch de un solo objetivo sigue igual', () => {
    expect(switchLinks((k) => ({ target: 'a', ms: 4000 })[k as 'target' | 'ms'])).toEqual([{ targetId: 'a', timerMs: 4000 }]);
    expect(switchLinks((k) => ({ target: 'a' })[k as 'target'])).toEqual([{ targetId: 'a', timerMs: 0 }]);
  });
});
