// S130: la banda al pie de los rompibles (pendiente 81). El autotile trata la casilla que se rompe (22) como aire, así que
// la vecina sólida lleva su borde hacia el bloque (las puntas del pasto, la sombra y las muescas del techo) y entre los dos
// se veía el fondo. El arreglo: detrás de la vecina, en la franja que da al bloque, va el material del bloque; tapa solo
// los píxeles transparentes del borde (la vecina se dibuja encima) y se borra al romperse, así que entonces el borde de
// la vecina queda contra el aire, como se diseñó. Lógica pura: qué franjas van y dónde.

/** De qué lado del rompible queda la vecina. */
export type BackingSide = 'above' | 'below' | 'left' | 'right';

/** Una franja de respaldo (px del mundo), dentro de la casilla vecina, pegada al borde que comparte con el rompible. */
export interface BackingStrip {
  /** La casilla del rompible (px de su esquina) y el lado donde está la vecina. */
  cellX: number;
  cellY: number;
  side: BackingSide;
  x: number;
  y: number;
  width: number;
  height: number;
}

const SIDES: readonly [BackingSide, number, number][] = [
  ['above', 0, -1],
  ['below', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0],
];

/**
 * Las franjas de un bloque: por cada casilla `cells` (px de la esquina) y cada lado, si la vecina es sólida (`solidAt`,
 * en px de la esquina de la casilla vecina; los otros rompibles no cuentan), una franja de `depth` px dentro de ella.
 */
export function breakableBacking(
  cells: readonly (readonly [number, number])[],
  solidAt: (x: number, y: number) => boolean,
  tile: number,
  depth: number,
): BackingStrip[] {
  const d = Math.max(0, Math.min(tile, depth));
  if (d === 0) return [];
  const out: BackingStrip[] = [];
  for (const [cx, cy] of cells) {
    for (const [side, sx, sy] of SIDES) {
      const nx = cx + sx * tile;
      const ny = cy + sy * tile;
      if (!solidAt(nx, ny)) continue;
      const x = side === 'left' ? cx - d : side === 'right' ? cx + tile : cx;
      const y = side === 'above' ? cy - d : side === 'below' ? cy + tile : cy;
      const vertical = side === 'above' || side === 'below';
      out.push({ cellX: cx, cellY: cy, side, x, y, width: vertical ? tile : d, height: vertical ? d : tile });
    }
  }
  return out;
}

/**
 * Las filas (o columnas) del rompible de las que sale el color de la franja: las `depth` que dan a la vecina (abajo, las últimas;
 * arriba, las primeras), como recorte de su casilla (px relativos a la esquina de la casilla).
 */
export function backingSource(side: BackingSide, tile: number, depth: number): { x: number; y: number; width: number; height: number } {
  const d = Math.max(0, Math.min(tile, depth));
  switch (side) {
    case 'above':
      return { x: 0, y: 0, width: tile, height: d };
    case 'below':
      return { x: 0, y: tile - d, width: tile, height: d };
    case 'left':
      return { x: 0, y: 0, width: d, height: tile };
    case 'right':
      return { x: tile - d, y: 0, width: d, height: tile };
  }
}

/** El color que más se repite (el primero que llega a ese número, si empatan); null sin colores. */
export function mostFrequentColor(colors: readonly number[]): number | null {
  const count = new Map<number, number>();
  let best: number | null = null;
  let bestN = 0;
  for (const c of colors) {
    const n = (count.get(c) ?? 0) + 1;
    count.set(c, n);
    if (n > bestN) {
      best = c;
      bestN = n;
    }
  }
  return best;
}
