// El payesero común y el fuerte (S124), lógica pura: sin Phaser. Lo prueba tests/strongPayesero.test.ts.
//
// El común (l1 y l2) usa GAMEPLAY.payesero tal cual. El fuerte (l7 e Yvága, `strongPayesero` en levels.ts) carga y
// espera menos, su payé es más grande y de un violeta más intenso y quita 2, y su mbaraka brilla y late: se lo
// reconoce antes de que ataque. La vida y el tope de daño (3 tajos, S123) son los mismos.

import { GAMEPLAY } from '../../config/gameplay';
import type { EnemyDef } from '../../data/enemies';

const CFG = GAMEPLAY.payesero;
const STRONG = CFG.strong;
const MBARAKA = STRONG.mbaraka;

export interface CasterAura {
  idleStrength: number;
  chargeStrength: number;
  chargePulseHz: number;
  chargePulse: number;
  /** Latido en reposo (Hz) y cuánto oscila; 0 en el común, que quieto no late. */
  idlePulseHz: number;
  idlePulse: number;
}

export interface CasterStats {
  strong: boolean;
  /** Carga del hechizo y espera después de lanzar (ms). */
  chargeMs: number;
  cooldownMs: number;
  /** Corazones que quita el payé. */
  damage: number;
  /** El payé: cuántas veces el del común (el dibujo y el radio que lastima). */
  payeScale: number;
  /** Radio que lastima (px) y radio que corta el sable (px; el mismo en los dos). */
  hitRadius: number;
  cutRadius: number;
  /** Velocidad (px/s; la misma en los dos). */
  speed: number;
  /** Tinte del payé en modo pantalla; null, el dibujo tal cual. */
  payeTint: number | null;
  /** Sin el PNG: radio y color del círculo. */
  fallbackRadius: number;
  fallbackColor: number;
  aura: CasterAura;
  /** El mbaraka brilla (solo el fuerte). */
  mbarakaGlow: boolean;
}

/** Los números de un payesero según su definición (`PAYESERO_STRONG` para el fuerte). */
export function casterStats(def: EnemyDef): CasterStats {
  const strong = def.strong === true;
  const scale = strong ? STRONG.paye.scale : 1;
  return {
    strong,
    chargeMs: def.telegraphMs ?? CFG.chargeMs,
    cooldownMs: def.cooldownMs ?? CFG.cooldownMs,
    damage: strong ? STRONG.damage : GAMEPLAY.damage.enemyContact,
    payeScale: scale,
    hitRadius: CFG.paye.hitRadius * scale,
    cutRadius: CFG.paye.cutRadius,
    speed: CFG.paye.speed,
    payeTint: strong ? STRONG.paye.tint : null,
    fallbackRadius: CFG.paye.fallbackRadius * scale,
    fallbackColor: strong ? STRONG.paye.fallbackColor : CFG.paye.fallbackColor,
    aura: strong ? STRONG.aura : { ...CFG.aura, idlePulseHz: 0, idlePulse: 0 },
    mbarakaGlow: strong,
  };
}

/**
 * Dónde está el mbaraka en el cuadro `frame` de la hoja, desde los pies del sprite (unidades), con el payesero mirando
 * hacia `facing` (la hoja mira a la izquierda). null en los cuadros en que no se ve (el lanzamiento).
 */
export function mbarakaOffset(frame: number, facing: 1 | -1, detail: number): { x: number; y: number } | null {
  const at = MBARAKA.frames[frame];
  if (!at) return null;
  const [fw, fh] = MBARAKA.frame;
  return { x: (facing * (fw / 2 - at[0])) / detail, y: -(fh - at[1]) / detail };
}

/**
 * El brillo del mbaraka: `charge` es cuánto va de la carga (0 en reposo, 1 al final) y `phase` el latido (radianes,
 * lo acumula el payesero con `mbarakaPulseHz`). Devuelve el lado (px) y la opacidad.
 */
export function mbarakaGlow(charge: number, phase: number): { size: number; alpha: number } {
  const t = Math.max(0, Math.min(1, charge));
  const k = 1 + MBARAKA.pulse * Math.sin(phase);
  const size = MBARAKA.size[0] + (MBARAKA.size[1] - MBARAKA.size[0]) * t;
  const alpha = MBARAKA.alpha[0] + (MBARAKA.alpha[1] - MBARAKA.alpha[0]) * t;
  return { size: size * k, alpha: Math.min(1, alpha * k) };
}

/** Cuántas veces por segundo late el mbaraka: despacio en reposo, rápido al final de la carga. */
export function mbarakaPulseHz(charge: number): number {
  const t = Math.max(0, Math.min(1, charge));
  return MBARAKA.pulseHz[0] + (MBARAKA.pulseHz[1] - MBARAKA.pulseHz[0]) * t;
}

/** El latido del aura en reposo (fracción que multiplica la fuerza); 1 en el común. */
export function idleAuraPulse(aura: CasterAura, timeMs: number): number {
  return 1 + aura.idlePulse * Math.sin((timeMs / 1000) * aura.idlePulseHz * Math.PI * 2);
}
