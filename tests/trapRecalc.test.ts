// S131: el recálculo de la red repartido en varios cuadros da la misma red que el de una vez.
import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { findTraps, trapGridFromMap, trapNetSteps, trapReach, TrapRecalc, type TrapMapSource, type TrapObject, type TrapResult } from '../src/systems/trapLogic';

type Layer = { name: string; type: string; data?: number[]; objects?: TiledObj[] };
type TiledObj = { type?: string; class?: string; x: number; y: number; width: number; height: number; properties?: { name: string; value: unknown }[] };
type TiledMap = { width: number; height: number; tilewidth: number; layers: Layer[] };

const MAPS = import.meta.glob('../public/assets/maps/*.json', { eager: true, import: 'default' }) as Record<string, TiledMap>;
const p = GAMEPLAY.player;
const REACH = trapReach({
  gravity: GAMEPLAY.gravity,
  stepHz: 60,
  tile: 16,
  jumpVelocity: p.jumpVelocity,
  doubleJumpVelocity: p.doubleJumpVelocity,
  bounceVelocity: GAMEPLAY.jungle.bounceVelocity,
  mushroomHeight: GAMEPLAY.jungle.mushroomHeight,
  bodyHeight: p.bodyHeight,
});

/** El mapa del nivel como lo lee `LevelScene` (las capas en vivo), con `opened` sobre un conjunto que se puede cambiar. */
function level(id: string) {
  const map = MAPS[`../public/assets/maps/${id}.json`];
  const data = (name: string) => [...(map.layers.find((l) => l.name === name)?.data ?? [])];
  const ground = data('Ground');
  const objects: TrapObject[] = (map.layers.find((l) => l.type === 'objectgroup')?.objects ?? []).map((o) => ({
    cls: o.type || o.class || '',
    x: o.x,
    y: o.y,
    width: o.width,
    height: o.height,
    props: Object.fromEntries((o.properties ?? []).map((q) => [q.name, q.value])),
  }));
  const open = new Set<TrapObject>();
  const read = (d: number[]) => (x: number, y: number) => (d[y * map.width + x] ?? 0) > 0;
  const src: TrapMapSource = {
    width: map.width,
    height: map.height,
    tile: map.tilewidth,
    ground: read(ground),
    platforms: read(data('Platforms')),
    hazards: read(data('Hazards')),
    water: read(data('Water')),
    objects,
    cowReachPx: GAMEPLAY.cow.patrolDistance + 2 * map.tilewidth,
    opened: (o) => open.has(o),
  };
  /** Rompe el bloque como el juego: lo marca abierto y saca sus tiles de Ground. */
  const breakIt = (o: TrapObject) => {
    open.add(o);
    for (let y = Math.floor(o.y / 16); y < Math.ceil((o.y + o.height) / 16); y++)
      for (let x = Math.floor(o.x / 16); x < Math.ceil((o.x + o.width) / 16); x++) ground[y * map.width + x] = 0;
  };
  const breakables = objects.filter((o) => o.cls === 'Breakable');
  // Los bloques como los rompe el juego: rompibles vecinos del mismo tipo, juntos.
  const kind = (o: TrapObject) => String(o.props.kind ?? '');
  const touch = (a: TrapObject, b: TrapObject) =>
    kind(a) === kind(b) && a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
  const blocks: TrapObject[][] = [];
  const left = new Set(breakables);
  for (const first of breakables) {
    if (!left.has(first)) continue;
    left.delete(first);
    const block = [first];
    for (let i = 0; i < block.length; i++)
      for (const o of [...left]) if (touch(block[i], o)) {
        left.delete(o);
        block.push(o);
      }
    blocks.push(block);
  }
  return { src, breakIt, breakables, blocks };
}

const once = (src: TrapMapSource) => findTraps(trapGridFromMap(src), REACH);
/** Un reloj falso que avanza 1 ms por lectura: `run` con presupuesto `ms` da `ms` pasos por "cuadro". */
function fakeClock() {
  let t = 0;
  return () => t++;
}
function finish(recalc: TrapRecalc, budget: number, now: () => number): { result: TrapResult; frames: number } {
  for (let frames = 1; frames < 1e6; frames++) {
    const r = recalc.run(budget, now);
    if (r) return { result: r, frames };
  }
  throw new Error('no terminó');
}
const same = (a: TrapResult, b: TrapResult) => {
  expect(Array.from(a.trapped)).toEqual(Array.from(b.trapped));
  expect(a.trappedSpans).toEqual(b.trappedSpans);
  expect(a.spans).toEqual(b.spans);
};

describe('red de seguridad repartida en cuadros (S131)', () => {
  for (const id of ['l2', 'l5', 'l7']) {
    it(`${id}: después de romper varios bloques, la red repartida es la misma que la de una vez`, () => {
      const { src, breakIt, blocks } = level(id);
      expect(blocks.length).toBeGreaterThanOrEqual(3);
      const before = once(src);
      // Uno de cada dos bloques, del principio al final del nivel.
      blocks.filter((_, i) => i % 2 === 0).forEach((b) => b.forEach(breakIt));
      const recalc = new TrapRecalc();
      recalc.start(trapNetSteps(src, REACH, 64));
      const { result, frames } = finish(recalc, 3, fakeClock());
      expect(frames).toBeGreaterThan(10);
      same(result, once(src));
      expect(recalc.pending).toBe(false);
      // Romper cambió la grilla (si no, la comparación no probaría nada).
      expect(result.spans).not.toEqual(before.spans);
    });
  }

  it('l2: el fardo del hueco del premio, roto a medio cálculo, empieza de nuevo y la red sale sin el encierro', () => {
    const { src, breakIt, breakables } = level('l2');
    // El fardo de la base del pilar: x 233, filas 29-32 (un objeto por tile; el juego rompe el grupo entero).
    const fardo = breakables.filter((o) => o.x === 233 * 16);
    expect(fardo.length).toBe(4);
    const before = once(src);
    expect(before.trapped[32 * src.width + 236]).toBe(1);
    const recalc = new TrapRecalc();
    const now = fakeClock();
    recalc.start(trapNetSteps(src, REACH, 64));
    for (let i = 0; i < 5; i++) expect(recalc.run(3, now)).toBeUndefined();
    fardo.forEach(breakIt);
    recalc.start(trapNetSteps(src, REACH, 64));
    const { result } = finish(recalc, 3, now);
    same(result, once(src));
    expect(result.trapped[32 * src.width + 236]).toBe(0);
  });

  it('con chunk infinito no cede: el cálculo de una vez', () => {
    const { src } = level('l5');
    const recalc = new TrapRecalc();
    recalc.start(trapNetSteps(src, REACH));
    const { frames } = finish(recalc, 0, fakeClock());
    expect(frames).toBe(1);
  });

  it('cancelar deja la red vieja: nada pendiente', () => {
    const { src } = level('l7');
    const recalc = new TrapRecalc();
    recalc.start(trapNetSteps(src, REACH, 64));
    expect(recalc.pending).toBe(true);
    recalc.cancel();
    expect(recalc.pending).toBe(false);
    expect(recalc.run(3, fakeClock())).toBeUndefined();
  });
});
