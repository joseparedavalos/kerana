import Phaser from 'phaser';
import { getEnemyDef, type EnemyDef } from '../../data/enemies';
import { Caster } from './Caster';
import { Charger } from './Charger';
import { Diver } from './Diver';
import type { EnemyBase } from './EnemyBase';
import { Flyer } from './Flyer';
import { Guard } from './Guard';
import { Jumper } from './Jumper';
import { Lurker } from './Lurker';
import { Pouncer } from './Pouncer';
import { Swarm } from './Swarm';
import { Thrower } from './Thrower';
import { Walker } from './Walker';

/**
 * `kind`: el id del enemigo o su definición ya elegida (el payesero fuerte de l7 e Yvága, S124: `levelEnemyDef`).
 * `oneShot`: enjambre llamado por un jefe (persigue enseguida y desaparece al dispersarse).
 */
export function createEnemy(scene: Phaser.Scene, kind: string | EnemyDef, x: number, y: number, facing: 1 | -1, oneShot = false): EnemyBase {
  const def = typeof kind === 'string' ? getEnemyDef(kind) : kind;
  switch (def.archetype) {
    case 'swarm':
      return new Swarm(scene, x, y, def, facing, oneShot);
    case 'charger':
      // El yaguareté avá (S76) es un Charger que salta un hueco.
      return def.pounces ? new Pouncer(scene, x, y, def, facing) : new Charger(scene, x, y, def, facing);
    case 'flyer':
      return new Flyer(scene, x, y, def, facing);
    case 'lurker':
      return new Lurker(scene, x, y, def, facing);
    case 'jumper':
      return new Jumper(scene, x, y, def, facing);
    case 'thrower':
      return new Thrower(scene, x, y, def, facing);
    case 'caster':
      return new Caster(scene, x, y, def, facing);
    case 'guard':
      return new Guard(scene, x, y, def, facing);
    case 'diver':
      return new Diver(scene, x, y, def, facing);
    default:
      return new Walker(scene, x, y, def, facing);
  }
}

export { Caster } from './Caster';
export { EnemyBase } from './EnemyBase';
export { Guard } from './Guard';
export { Pouncer } from './Pouncer';
export { Thrower } from './Thrower';
