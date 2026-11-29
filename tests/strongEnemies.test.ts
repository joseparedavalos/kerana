import { describe, expect, it } from 'vitest';
import { GAMEPLAY } from '../src/config/gameplay';
import { BOSSES, type BossDef } from '../src/data/bosses';
import { ENEMIES, type EnemyDef } from '../src/data/enemies';
import { BossBrain } from '../src/entities/bosses/BossBrain';
import { hitDamage } from '../src/entities/enemies/hitLogic';

// Enemigos fuertes (S123): el payesero, el Jaguarú, el Yaguareté avá y el Karaí Vosá piden siempre 3 tajos.
const STRONG = ['payesero', 'jaguaru', 'yaguarete_ava', 'karai_vosa'] as const;
const NORMAL = GAMEPLAY.attack.damage;
const CHARGED = GAMEPLAY.chargedSlash.damage;

/** Como EnemyBase.hit: cada golpe resta su daño con el tope; devuelve en qué golpe se purifica (o null). */
function purifiedOnHit(def: EnemyDef, hits: readonly number[]): number | null {
  let hp = def.hp;
  for (let i = 0; i < hits.length; i++) {
    hp -= hitDamage(hits[i], def.maxHitDamage);
    if (hp <= 0) return i + 1;
  }
  return null;
}

/** Todas las secuencias de `n` tajos normales y cargados. */
function combos(n: number): number[][] {
  if (n === 0) return [[]];
  return combos(n - 1).flatMap((c) => [
    [...c, NORMAL],
    [...c, CHARGED],
  ]);
}

describe('enemigos fuertes: siempre 3 tajos', () => {
  it('el tajo cargado pega más que el normal (si no, el tope no se pondría a prueba)', () => {
    expect(NORMAL).toBe(1);
    expect(CHARGED).toBeGreaterThan(NORMAL);
  });

  for (const id of STRONG) {
    const def = ENEMIES[id];

    it(`${id}: 3 de vida y tope de 1 por golpe, desde GAMEPLAY`, () => {
      expect(def.hp).toBe(3);
      expect(def.maxHitDamage).toBe(1);
    });

    it(`${id}: se purifica con 3 tajos normales`, () => {
      expect(purifiedOnHit(def, [NORMAL, NORMAL, NORMAL])).toBe(3);
    });

    it(`${id}: se purifica con 3 tajos cargados, no antes`, () => {
      expect(purifiedOnHit(def, [CHARGED])).toBeNull();
      expect(purifiedOnHit(def, [CHARGED, CHARGED])).toBeNull();
      expect(purifiedOnHit(def, [CHARGED, CHARGED, CHARGED])).toBe(3);
    });

    it(`${id}: con cualquier mezcla, en el tercer tajo y nunca con menos`, () => {
      for (const seq of combos(3)) expect(purifiedOnHit(def, seq), JSON.stringify(seq)).toBe(3);
      for (const seq of [...combos(1), ...combos(2)]) expect(purifiedOnHit(def, seq), JSON.stringify(seq)).toBeNull();
    });
  }

  it('los valores salen de GAMEPLAY (Karaí Vosá pasa de 2 a 3)', () => {
    expect(GAMEPLAY.karaiVosa.hp).toBe(3);
    for (const g of [GAMEPLAY.payesero, GAMEPLAY.jaguaru, GAMEPLAY.yaguareteAva, GAMEPLAY.karaiVosa]) expect(g.maxHitDamage).toBe(1);
  });
});

describe('los demás no cambian', () => {
  it('solo los cuatro fuertes tienen tope', () => {
    const capped = Object.values(ENEMIES)
      .filter((d) => d.maxHitDamage !== undefined)
      .map((d) => d.id)
      .sort();
    expect(capped).toEqual([...STRONG].sort());
  });

  it('sin tope, el golpe quita su daño entero', () => {
    expect(hitDamage(NORMAL)).toBe(NORMAL);
    expect(hitDamage(CHARGED)).toBe(CHARGED);
    expect(hitDamage(CHARGED, 1)).toBe(1);
    expect(hitDamage(NORMAL, 1)).toBe(NORMAL);
  });

  it('el walker: un tajo cargado lo purifica, con normales hacen falta sus 2', () => {
    const walker = ENEMIES.walker;
    expect(walker.maxHitDamage).toBeUndefined();
    expect(purifiedOnHit(walker, [CHARGED])).toBe(1);
    expect(purifiedOnHit(walker, [NORMAL, NORMAL])).toBe(walker.hp);
  });

  it('el ñakurutu guasu (5) y el jakare guasu (6) siguen contando el tajo cargado entero: 2 cargados', () => {
    for (const id of ['nakurutu_guasu', 'jakare_guasu']) {
      const def = Object.values(ENEMIES).find((d) => d.id === id);
      expect(def, id).toBeDefined();
      expect(def!.maxHitDamage).toBeUndefined();
      expect(purifiedOnHit(def!, [CHARGED, CHARGED]), id).toBe(2);
    }
  });

  it('un jefe recibe el daño de siempre: el tajo cargado le quita chargedSlash.damage', () => {
    const teju = BOSSES.teju_jagua as BossDef;
    const brain = new BossBrain(teju);
    brain.damage(CHARGED);
    expect(brain.hp).toBe(teju.hp - CHARGED);
    brain.damage(NORMAL);
    expect(brain.hp).toBe(teju.hp - CHARGED - NORMAL);
  });
});
