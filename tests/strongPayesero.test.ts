import { describe, expect, it } from 'vitest';
import { parseAscii } from '../tools/lib/ascii-map.mjs';
import { GAMEPLAY } from '../src/config/gameplay';
import { ENEMIES, getEnemyDef, levelEnemyDef, PAYESERO_STRONG } from '../src/data/enemies';
import { LEVELS } from '../src/data/levels';
import type { LevelId } from '../src/data/types';
import { casterStats, idleAuraPulse, mbarakaGlow, mbarakaOffset, mbarakaPulseHz } from '../src/entities/enemies/casterStats';
import { hitDamage } from '../src/entities/enemies/hitLogic';
import { createPaye, launchPaye, payeTouches } from '../src/entities/enemies/payeLogic';
import { ThrowerMotor } from '../src/entities/enemies/ThrowerMotor';
import casterSrc from '../src/entities/enemies/Caster.ts?raw';
import levelSrc from '../src/scenes/LevelScene.ts?raw';
import l1Text from '../tools/levels/l1.txt?raw';
import l2Text from '../tools/levels/l2.txt?raw';
import l7Text from '../tools/levels/l7.txt?raw';
import yvagaText from '../tools/levels/yvaga.txt?raw';

// S124: el payesero fuerte de l7 e Yvága. Los de l1 y l2 quedan exactamente como estaban.
const P = GAMEPLAY.payesero;
const STRONG = P.strong;
const TEXTS: Record<string, string> = { l1: l1Text, l2: l2Text, l7: l7Text, yvaga: yvagaText };

/** Los payeseros de un nivel en su ASCII: tile y orientación. */
function payeseros(id: string): { x: number; y: number; facing: string }[] {
  const map = parseAscii(TEXTS[id]);
  const out: { x: number; y: number; facing: string }[] = [];
  const chars = Object.entries(map.enemies as Record<string, string>).filter(([, k]) => k === 'payesero').map(([c]) => c);
  (map.grid as string[]).forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (chars.includes(c)) out.push({ x, y, facing: (map.enemyFacing as Record<string, string>)[c] ?? 'left' });
    }),
  );
  return out;
}

/** El payesero que pone el nivel `id`. */
const defIn = (id: LevelId) => levelEnemyDef('payesero', LEVELS[id]!);

/**
 * ¿Lanza por primera vez a los `first` ms y después cada `gap`, a menos de dos pasos de 10 ms? (La máquina gasta un
 * paso en entrar a cada estado.)
 */
const near = (got: number[], first: number, gap: number) =>
  got.length > 1 && Math.abs(got[0] - first) <= 20 && got.slice(1).every((g, i) => Math.abs(g - got[i] - gap) <= 20);

/** Corre la máquina del payesero con Kerana a tiro y devuelve los momentos (ms) en que lanza. */
function castTimes(chargeMs: number, cooldownMs: number, untilMs: number): number[] {
  const m = new ThrowerMotor({ detectRadius: P.range, windupMs: chargeMs, cooldownMs });
  const out: number[] = [];
  for (let t = 10; t <= untilMs; t += 10) if (m.step(10, 50)) out.push(t);
  return out;
}

describe('qué payesero pone cada nivel', () => {
  it('l1 y l2, el común (sin la opción); l7 e Yvága, el fuerte (`strongPayesero`)', () => {
    expect(LEVELS.l1?.strongPayesero).toBeUndefined();
    expect(LEVELS.l2?.strongPayesero).toBeUndefined();
    expect(LEVELS.l7?.strongPayesero).toBe(true);
    expect(LEVELS.yvaga?.strongPayesero).toBe(true);
    expect(defIn('l1')).toBe(ENEMIES.payesero);
    expect(defIn('l2')).toBe(ENEMIES.payesero);
    expect(defIn('l7')).toBe(PAYESERO_STRONG);
    expect(defIn('yvaga')).toBe(PAYESERO_STRONG);
  });

  it('solo l7 e Yvága llevan la opción', () => {
    const marked = Object.values(LEVELS).filter((l) => l?.strongPayesero).map((l) => l!.id);
    expect(marked.sort()).toEqual(['l7', 'yvaga']);
  });

  it('los mapas siguen con sus payeseros donde estaban (4 en l1, 1 en l2, 1 en l7 y 3 en Yvága)', () => {
    expect(payeseros('l1')).toHaveLength(4);
    expect(payeseros('l2')).toHaveLength(1);
    expect(payeseros('l7')).toEqual([{ x: 47, y: 59, facing: 'right' }]);
    expect(payeseros('yvaga')).toHaveLength(3);
  });

  it('el fuerte es el mismo enemigo: mismo id, dibujo, cuerpo y alcance', () => {
    const { strong, telegraphMs, cooldownMs, projectilePool, ...rest } = PAYESERO_STRONG;
    const { telegraphMs: t0, cooldownMs: c0, projectilePool: p0, ...base } = ENEMIES.payesero;
    expect(strong).toBe(true);
    expect(rest).toEqual(base);
    expect([telegraphMs, cooldownMs, t0, c0]).toEqual([500, 1600, 900, 2400]);
    expect([projectilePool, p0]).toEqual([3, 2]);
    expect(PAYESERO_STRONG.id).toBe('payesero');
  });

  it('nunca lanza vacío: el pool alcanza para los payé que siguen en el aire al lanzar otro', () => {
    for (const def of [ENEMIES.payesero, PAYESERO_STRONG]) {
      const s = casterStats(def);
      const inAir = Math.ceil(P.paye.lifeMs / (s.chargeMs + s.cooldownMs));
      expect(def.projectilePool!, def.strong ? 'fuerte' : 'común').toBeGreaterThanOrEqual(inAir);
    }
  });

  it('a los otros enemigos de l7 e Yvága no los toca la opción', () => {
    for (const kind of Object.keys(ENEMIES).filter((k) => k !== 'payesero')) {
      expect(levelEnemyDef(kind, LEVELS.l7!)).toBe(getEnemyDef(kind));
      expect(levelEnemyDef(kind, LEVELS.yvaga!)).toBe(getEnemyDef(kind));
    }
  });

  it('la escena pone el payesero que dice el nivel', () => {
    expect(levelSrc).toContain('const enemy = createEnemy(this, levelEnemyDef(kind, this.def), x, y, facing);');
  });
});

describe('el payesero común (l1 y l2): los valores de hoy', () => {
  for (const id of ['l1', 'l2'] as const) {
    it(`${id}: carga 900, espera 2400, payé de radio 3,5 a 60 px/s que quita 1`, () => {
      const s = casterStats(defIn(id));
      expect(s).toMatchObject({ strong: false, chargeMs: 900, cooldownMs: 2400, hitRadius: 3.5, speed: 60, damage: 1, payeScale: 1 });
      expect(s.damage).toBe(GAMEPLAY.damage.enemyContact);
      expect(s.payeTint).toBeNull();
      expect(s.fallbackRadius).toBe(P.paye.fallbackRadius);
      expect(s.fallbackColor).toBe(P.paye.fallbackColor);
      expect(s.mbarakaGlow).toBe(false);
    });
  }

  it('el aura, la de siempre: tenue y quieta en reposo', () => {
    const a = casterStats(ENEMIES.payesero).aura;
    expect(a).toMatchObject({ idleStrength: P.aura.idleStrength, chargeStrength: P.aura.chargeStrength, chargePulseHz: P.aura.chargePulseHz, chargePulse: P.aura.chargePulse });
    for (let t = 0; t < 2000; t += 37) expect(idleAuraPulse(a, t)).toBe(1);
  });

  it('lanza al cumplir la carga y después cada carga + espera', () => {
    const t = castTimes(900, 2400, 7000);
    expect(t).toHaveLength(2);
    expect(near(t, 900, 900 + 2400), t.join()).toBe(true);
  });
});

describe('el payesero fuerte (l7 e Yvága): los valores de strong', () => {
  for (const id of ['l7', 'yvaga'] as const) {
    it(`${id}: carga 500, espera 1600, payé 1,6 veces más grande que quita 2`, () => {
      const s = casterStats(defIn(id));
      expect(s).toMatchObject({ strong: true, chargeMs: STRONG.chargeMs, cooldownMs: STRONG.cooldownMs, damage: STRONG.damage, payeScale: STRONG.paye.scale });
      expect([STRONG.chargeMs, STRONG.cooldownMs, STRONG.damage, STRONG.paye.scale]).toEqual([500, 1600, 2, 1.6]);
      expect(s.hitRadius).toBeCloseTo(3.5 * 1.6, 9);
      expect(s.fallbackRadius).toBeCloseTo(P.paye.fallbackRadius * 1.6, 9);
      // La velocidad y el radio del sable, los del común.
      expect(s.speed).toBe(60);
      expect(s.cutRadius).toBe(P.paye.cutRadius);
      expect(s.mbarakaGlow).toBe(true);
    });
  }

  it('lanza antes y más seguido: a los 500 ms y después cada 2,1 s', () => {
    const t = castTimes(STRONG.chargeMs, STRONG.cooldownMs, 7000);
    expect(near(t, 500, 500 + 1600), t.join()).toBe(true);
    expect(t).toHaveLength(4);
  });

  it('el payé fuerte quita 2 y el común 1; los dos por `projectileDamage`, el camino de hurtPlayer', () => {
    expect(casterStats(PAYESERO_STRONG).damage).toBe(2);
    expect(casterStats(ENEMIES.payesero).damage).toBe(1);
    expect(casterSrc).toContain('override get projectileDamage(): number {\n    return this.stats.damage;');
    expect(levelSrc).toContain('if (enemy.projectileHits(this.playerRect)) this.hurtPlayer(enemy.x, enemy.projectileDamage);');
  });

  it('el radio que lastima, 1,6 veces: un payé a 5 px del cuerpo lastima si es el fuerte y no si es el común', () => {
    const rect = { x: 100, y: 100, width: 12, height: 30 };
    const p = createPaye();
    launchPaye(p, 95, 110, 0, 110);
    expect(payeTouches(p, casterStats(PAYESERO_STRONG).hitRadius, rect)).toBe(true);
    expect(payeTouches(p, casterStats(ENEMIES.payesero).hitRadius, rect)).toBe(false);
    launchPaye(p, 94, 110, 0, 110);
    expect(payeTouches(p, casterStats(PAYESERO_STRONG).hitRadius, rect)).toBe(false);
  });

  it('el dibujo, 1,6 veces y de un violeta más intenso (tinte en modo pantalla)', () => {
    const s = casterStats(PAYESERO_STRONG);
    expect(s.payeTint).toBe(STRONG.paye.tint);
    // Más saturado que el violeta del común: el azul manda y el verde casi no está.
    const [r, g, b] = [(s.payeTint! >> 16) & 0xff, (s.payeTint! >> 8) & 0xff, s.payeTint! & 0xff];
    expect(b).toBeGreaterThan(r);
    expect(g).toBeLessThan(0x20);
    expect(casterSrc).toContain('setTint(st.payeTint).setTintMode(Phaser.TintModes.SCREEN)');
    expect(casterSrc).toContain('return art ? this.stats.payeScale / ART_DETAIL : 1;');
  });

  it('la vida y el tope de S123 siguen: 3 tajos, normales o cargados', () => {
    expect(PAYESERO_STRONG.hp).toBe(3);
    expect(PAYESERO_STRONG.maxHitDamage).toBe(1);
    for (const hits of [[1, 1, 1], [3, 3, 3], [3, 1, 3]]) {
      let hp = PAYESERO_STRONG.hp;
      const left = hits.map((d) => (hp -= hitDamage(d, PAYESERO_STRONG.maxHitDamage)));
      expect(left).toEqual([2, 1, 0]);
    }
  });
});

describe('el fuerte se reconoce antes de atacar: su mbaraka brilla más', () => {
  const common = casterStats(ENEMIES.payesero).aura;
  const strong = casterStats(PAYESERO_STRONG).aura;

  it('el aura, más fuerte y con un latido más rápido; quieto también late', () => {
    expect(strong.idleStrength).toBeGreaterThan(common.idleStrength);
    expect(strong.chargeStrength).toBeGreaterThan(common.chargeStrength);
    expect(strong.chargePulseHz).toBeGreaterThan(common.chargePulseHz);
    const seen = new Set<number>();
    for (let t = 0; t < 1000; t += 25) seen.add(Math.round(idleAuraPulse(strong, t) * 100));
    expect(Math.max(...seen) / 100).toBeCloseTo(1 + strong.idlePulse, 1);
    expect(Math.min(...seen) / 100).toBeCloseTo(1 - strong.idlePulse, 1);
  });

  it('el brillo del mbaraka crece y se acelera al cargar', () => {
    expect(mbarakaGlow(1, 0).size).toBeGreaterThan(mbarakaGlow(0, 0).size);
    expect(mbarakaGlow(1, 0).alpha).toBeGreaterThan(mbarakaGlow(0, 0).alpha);
    expect(mbarakaPulseHz(1)).toBeGreaterThan(mbarakaPulseHz(0));
    expect(mbarakaPulseHz(1)).toBeGreaterThan(common.chargePulseHz);
    // Late: el lado y la opacidad suben y bajan con el latido, sin pasar de opacidad 1.
    expect(mbarakaGlow(0, Math.PI / 2).size).toBeGreaterThan(mbarakaGlow(0, -Math.PI / 2).size);
    for (let ph = 0; ph < 7; ph += 0.3) expect(mbarakaGlow(1, ph).alpha).toBeLessThanOrEqual(1);
  });

  it('sigue a la calabaza: en reposo y al cargar está sobre la mano, en el lanzamiento se apaga', () => {
    const frames = STRONG.mbaraka.frames;
    expect(frames).toHaveLength(20);
    for (const f of [5, 6, 7, 8, 9]) expect(mbarakaOffset(f, -1, 2)).toBeNull();
    for (const f of [0, 1, 2, 3, 4, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]) {
      const left = mbarakaOffset(f, -1, 2)!;
      const right = mbarakaOffset(f, 1, 2)!;
      // Delante del cuerpo (la hoja mira a la izquierda) y arriba de los pies; mirando a la derecha, el espejo.
      expect(left.x).toBeLessThan(0);
      expect(right.x).toBeCloseTo(-left.x, 9);
      expect(left.y).toBeLessThan(-30);
      expect(left.y).toBeGreaterThan(-71);
    }
    // Al levantarlo en la carga sube: la esfera queda sobre la cabeza.
    expect(mbarakaOffset(3, -1, 2)!.y).toBeLessThan(mbarakaOffset(10, -1, 2)!.y - 10);
  });

  it('solo el fuerte tiene el brillo; el payesero lo enciende con luz propia (también en la noche de l7)', () => {
    expect(casterStats(ENEMIES.payesero).mbarakaGlow).toBe(false);
    expect(casterSrc).toContain('if (st.mbarakaGlow) {');
    expect(casterSrc).toContain('this.glowParts.push(this.mbaraka);');
  });
});
