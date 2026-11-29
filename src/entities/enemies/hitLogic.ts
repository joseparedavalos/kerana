// Daño de un tajo a un enemigo común (S123): lógica pura, sin Phaser, con tests.

/**
 * Lo que le quita un golpe de `damage` a un enemigo con tope `maxHitDamage` por golpe (los fuertes: payesero, Jaguarú,
 * Yaguareté avá y Karaí Vosá). Sin tope, el daño entero (el tajo cargado vence de un golpe a uno de 3).
 */
export function hitDamage(damage: number, maxHitDamage?: number): number {
  return maxHitDamage === undefined ? damage : Math.min(damage, maxHitDamage);
}
