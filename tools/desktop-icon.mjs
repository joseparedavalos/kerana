// Arma desktop/build/icon.png (512 × 512) para la versión de escritorio: Kerana quieta sobre la noche
// y las siete estrellas, en pixel art sin suavizar. electron-builder lo toma solo (directorio build/).
// Uso: npm run desktop-icon
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHEET = join(ROOT, 'public/assets/sprites/kerana.png');
const META = join(ROOT, 'public/assets/sprites/kerana.json');
const OUT = join(ROOT, 'desktop/build/icon.png');
const SIZE = 512;
const MARGIN = 8;
const RADIUS = 96;
const NIGHT = [0x1b, 0x1a, 0x2e]; // el fondo de la ventana
const GOLD = [0xf2, 0xc1, 0x4e]; // el color de selección del menú
/** Las siete estrellas: centro y radio, en píxeles del ícono. */
const STARS = [[330, 70, 16], [380, 96, 12], [420, 66, 14], [440, 120, 11], [360, 140, 13], [410, 170, 10], [460, 175, 12]];

const meta = JSON.parse(readFileSync(META, 'utf8'));
const sheet = PNG.sync.read(readFileSync(SHEET));
const { frameWidth: fw, frameHeight: fh } = meta;
const frameIndex = meta.anims.kerana_idle.frames[0];
const cols = Math.floor(sheet.width / fw);
const fx = (frameIndex % cols) * fw;
const fy = Math.floor(frameIndex / cols) * fh;
const alphaAt = (x, y) => sheet.data[((fy + y) * sheet.width + fx + x) * 4 + 3];

// Recorte al contenido del cuadro.
let [minX, minY, maxX, maxY] = [fw, fh, -1, -1];
for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) if (alphaAt(x, y) > 0) {
  minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
}
const w = maxX - minX + 1;
const h = maxY - minY + 1;

const icon = new PNG({ width: SIZE, height: SIZE });
const put = (x, y, [r, g, b], a = 255) => {
  const i = (y * SIZE + x) * 4;
  const src = a / 255;
  const dst = icon.data[i + 3] / 255;
  const out = src + dst * (1 - src);
  if (out === 0) return;
  icon.data[i] = Math.round((r * src + icon.data[i] * dst * (1 - src)) / out);
  icon.data[i + 1] = Math.round((g * src + icon.data[i + 1] * dst * (1 - src)) / out);
  icon.data[i + 2] = Math.round((b * src + icon.data[i + 2] * dst * (1 - src)) / out);
  icon.data[i + 3] = Math.round(out * 255);
};

// Fondo: cuadrado redondeado.
const lo = MARGIN, hi = SIZE - MARGIN - 1;
for (let y = lo; y <= hi; y++) for (let x = lo; x <= hi; x++) {
  const cx = Math.min(Math.max(x, lo + RADIUS), hi - RADIUS);
  const cy = Math.min(Math.max(y, lo + RADIUS), hi - RADIUS);
  if ((x - cx) ** 2 + (y - cy) ** 2 <= RADIUS ** 2) put(x, y, NIGHT);
}

// Estrellas de cuatro puntas (polígono de 8 vértices).
const inside = (px, py, pts) => {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]; const [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
for (const [sx, sy, r] of STARS) {
  const pts = Array.from({ length: 8 }, (_, i) => {
    const a = (Math.PI / 4) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.28;
    return [sx + rr * Math.cos(a), sy + rr * Math.sin(a)];
  });
  for (let y = sy - r; y <= sy + r; y++) for (let x = sx - r; x <= sx + r; x++) if (inside(x + 0.5, y + 0.5, pts)) put(x, y, GOLD);
}

// Kerana a escala entera, apoyada abajo y un poco a la izquierda para dejar lugar a las estrellas.
const scale = Math.max(1, Math.min(Math.floor((SIZE - 120) / h), Math.floor((SIZE - 120) / w)));
const ox = Math.floor((SIZE - w * scale) / 2) - 40;
const oy = SIZE - 40 - h * scale;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = ((fy + minY + y) * sheet.width + fx + minX + x) * 4;
  const a = sheet.data[i + 3];
  if (!a) continue;
  const rgb = [sheet.data[i], sheet.data[i + 1], sheet.data[i + 2]];
  for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(ox + x * scale + dx, oy + y * scale + dy, rgb, a);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, PNG.sync.write(icon));
console.log(`desktop-icon: ${OUT.slice(ROOT.length + 1)} (cuadro ${frameIndex}, escala ${scale})`);
