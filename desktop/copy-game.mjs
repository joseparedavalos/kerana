// Copia el build web (../dist) a game/, que es lo que empaqueta Electron. Antes hay que correr `npm run build` en la raíz.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const game = join(here, 'game');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('No encuentro ../dist/index.html. Corré primero `npm run build` en la raíz del repo.');
  process.exit(1);
}
rmSync(game, { recursive: true, force: true });
cpSync(dist, game, { recursive: true });
console.log('Build web copiado a desktop/game/.');
