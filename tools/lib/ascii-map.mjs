// Parser de mapas ASCII → Tiled JSON (GDD §11.7). Lógica pura, sin E/S.
//
// Objetos de motor (S18), además de la tabla de GDD §11.7.1:
//   -  plataforma móvil de un solo sentido (Mover)   +  plataforma móvil sólida (Mover solid=true)
//      Los - (o +) seguidos de una fila son una plataforma; su recorrido se dibuja con ":" pegados a ella,
//      a la derecha o a la izquierda (horizontal) o arriba o abajo de su primer tile (vertical):
//      "---:::::" va 5 tiles a la derecha y vuelve. Va y viene sola salvo que diga mode=run|toggle.
//   |  reja (Gate): los | seguidos de una columna son una reja; la abre un Switch.
//   *  disparador (Switch): piedra de 1 tile que se enciende con el sable o con la onda de luz.
//   %  bloque frágil (S22): suelo que se rompe con el tajo normal (Breakable kind=brittle). La roca agrietada
//      "B" pide el tajo cargado. En el juego, los rompibles que se tocan forman un bloque y caen juntos.
//   Plataformas y recorridos sobre agua (S22): si debajo hay "~", el tile lleva la superficie del agua.
//   Propiedades por objeto con la línea de cabecera "at X,Y clave=valor…" (X, Y: cualquier tile del objeto):
//     Mover:   id=… speed=px/s waitMs=… mode=loop|run|toggle solid=true|false
//     Gate:    id=…
//     Switch:  target=<id de una reja o un Mover> (obligatorio) ms=<0 permanente | ms encendido>
//              S125: target2=<id> ms2=<…>: un segundo objetivo, con su propio tiempo (la piedra de adentro de l1)
//     Bouncer: kind=once (un solo uso) | kind=sleep (dormido hasta un tajo cargado)
//     Checkpoint (S92): id=N. Sin esto los fuegos se numeran en el orden de la grilla (por filas, de arriba abajo);
//       `?boss=1` empieza en el de número más alto, que tiene que ser el de la antesala (Yvága sube: va primero).
//   Props por bioma (S46) con la línea "prop X,Y carpeta/nombre [scale=N] [flip] [front]": objeto Prop con
//   art=carpeta/nombre en el pie del tile (X, Y). Los que cuelgan (sheets.<nombre>.hang) van del techo del tile.
//   S54: X e Y aceptan decimales, y "prop X1-X2,Y …" (entre dos puntos: tendedero, toldo con poste) escala el dibujo
//   para que vaya del borde izquierdo del tile X1 al derecho del X2 (span=X2-X1+1 tiles, centrado entre los dos).
import { TILE, TILESET_COLUMNS, TILESET_ROWS, TILES } from './tileset-layout.mjs';

const TILED_VERSION = '1.10.2';
const MAP_VERSION = '1.10';

/** Valores de propiedades: número, booleano o texto. */
export function parseValue(raw) {
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw === 'true' || raw === 'false') return raw === 'true';
  return raw;
}

function parsePairs(tokens) {
  const out = {};
  for (const tok of tokens) {
    const eq = tok.indexOf('=');
    if (eq <= 0) throw new Error(`Par clave=valor inválido: "${tok}"`);
    out[tok.slice(0, eq)] = tok.slice(eq + 1);
  }
  return out;
}

/** Banderas sin valor de la línea "prop". */
const PROP_FLAGS = new Set(['flip', 'front']);

/**
 * "prop X,Y carpeta/nombre [scale=N] [flip] [front]" → { x, y, art, scale?, flip?, front? } (S46). S54: X e Y con
 * decimales, y "prop X1-X2,Y …" → { x: centro, y, art, span: tiles } (el ancho lo da el tramo: no lleva scale).
 */
function parsePropLine(rest, line) {
  const m = /^(\d+(?:\.\d+)?)(?:-(\d+))?,(\d+(?:\.\d+)?)$/.exec(rest[0] ?? '');
  const art = rest[1] ?? '';
  if (!m || !/^[a-z0-9_]+\/[a-z0-9_]+$/.test(art))
    throw new Error(`"prop" inválido (se espera "prop X,Y carpeta/nombre [scale=N] [flip] [front]" o "prop X1-X2,Y …"): ${line}`);
  const out = { x: Number(m[1]), y: Number(m[3]), art };
  if (m[2] !== undefined) {
    const x2 = Number(m[2]);
    if (!Number.isInteger(out.x) || x2 <= out.x) throw new Error(`"prop": el tramo X1-X2 va de un tile entero a otro más a la derecha: ${line}`);
    out.span = x2 - out.x + 1;
    out.x = (out.x + x2) / 2;
  }
  for (const tok of rest.slice(2)) {
    if (PROP_FLAGS.has(tok)) {
      out[tok] = true;
      continue;
    }
    const pairs = tok.includes('=') ? parsePairs([tok]) : {};
    if (pairs.scale === undefined) throw new Error(`"prop": opción desconocida "${tok}" (scale=N, flip, front)`);
    const scale = Number(pairs.scale);
    if (!(scale > 0)) throw new Error(`"prop": scale tiene que ser un número mayor que 0: ${line}`);
    if (out.span !== undefined) throw new Error(`"prop": con X1-X2 el tamaño lo da el tramo, sin scale: ${line}`);
    out.scale = scale;
  }
  return out;
}

/**
 * Lee el texto ASCII. Devuelve { name, width, height, biome, enemies, signs, rects, points, grid, warnings }.
 */
export function parseAscii(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sep = lines.findIndex((l) => l.trim() === '---');
  if (sep < 0) throw new Error('Falta la línea "---" que separa la cabecera de la grilla.');

  const result = { name: '', width: 0, height: 0, biome: 'cerro', moss: false, reeds: false, town: false, enemies: {}, enemyFacing: {}, signs: {}, rects: [], points: [], ats: [], props: [], grid: [], warnings: [] };

  for (const rawLine of lines.slice(0, sep)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (!result.name) result.name = line.replace(/^#\s*/, '');
      continue;
    }
    const [cmd, ...rest] = line.split(/\s+/);
    switch (cmd) {
      case 'size': {
        const m = /^(\d+)x(\d+)$/.exec(rest[0] ?? '');
        if (!m) throw new Error(`"size" inválido: ${line}`);
        result.width = Number(m[1]);
        result.height = Number(m[2]);
        break;
      }
      case 'biome':
        result.biome = rest[0];
        break;
      case 'moss':
        result.moss = true;
        break;
      case 'reeds':
      case 'edge':
        result.reeds = true;
        break;
      case 'town':
        result.town = true;
        break;
      case 'enemy':
        for (const [ch, value] of Object.entries(parsePairs(rest))) {
          if (!/^[a-z]$/.test(ch)) throw new Error(`Enemigo con carácter inválido: "${ch}"`);
          // S78: "g=jaguaru:right" → el mismo enemigo mirando a la derecha (por defecto miran a la izquierda).
          const [kind, facing] = value.split(':');
          if (facing !== undefined && facing !== 'left' && facing !== 'right') {
            throw new Error(`Enemigo "${ch}": orientación desconocida "${facing}" (left o right)`);
          }
          result.enemies[ch] = kind;
          if (facing) result.enemyFacing[ch] = facing;
        }
        break;
      case 'sign':
        for (const [ch, key] of Object.entries(parsePairs(rest))) {
          if (!/^[1-9]$/.test(ch)) throw new Error(`Cartel con carácter inválido: "${ch}"`);
          result.signs[ch] = key;
        }
        break;
      case 'rect':
      case 'point': {
        const [cls, ...pairs] = rest;
        if (!cls) throw new Error(`"${cmd}" sin clase: ${line}`);
        const props = parsePairs(pairs);
        const need = cmd === 'rect' ? ['x', 'y', 'w', 'h'] : ['x', 'y'];
        for (const k of need) if (props[k] === undefined) throw new Error(`"${cmd} ${cls}" sin "${k}"`);
        const geom = {};
        for (const k of need) {
          geom[k] = Number(props[k]);
          delete props[k];
        }
        const extra = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, parseValue(v)]));
        (cmd === 'rect' ? result.rects : result.points).push({ cls, ...geom, props: extra });
        break;
      }
      case 'at': {
        // Propiedades para el objeto de la grilla que ocupa el tile (x, y).
        const m = /^(\d+),(\d+)$/.exec(rest[0] ?? '');
        if (!m) throw new Error(`"at" inválido (se espera "at X,Y clave=valor"): ${line}`);
        const props = Object.fromEntries(Object.entries(parsePairs(rest.slice(1))).map(([k, v]) => [k, parseValue(v)]));
        result.ats.push({ x: Number(m[1]), y: Number(m[2]), props });
        break;
      }
      case 'prop':
        result.props.push(parsePropLine(rest, line));
        break;
      default:
        throw new Error(`Cabecera desconocida: "${cmd}"`);
    }
  }

  let rows = lines.slice(sep + 1);
  while (rows.length && rows[rows.length - 1].trim() === '') rows.pop();
  if (!result.width || !result.height) {
    result.height = rows.length;
    result.width = Math.max(0, ...rows.map((r) => r.length));
  }
  if (rows.length !== result.height)
    result.warnings.push(`La grilla tiene ${rows.length} filas y "size" dice ${result.height}; se ajusta.`);
  rows.forEach((r, i) => {
    if (r.length !== result.width) result.warnings.push(`Fila ${i}: ${r.length} columnas en vez de ${result.width}; se ajusta.`);
  });
  result.grid = Array.from({ length: result.height }, (_, y) => (rows[y] ?? '').padEnd(result.width, '.').slice(0, result.width));
  return result;
}

/** Máscara de vecinos del suelo: arriba 1, derecha 2, abajo 4, izquierda 8. Fuera del mapa cuenta como suelo. */
export function groundMask(grid, x, y, isGround = (c) => c === '#') {
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  const at = (cx, cy) => (cx < 0 || cy < 0 || cx >= w || cy >= h ? true : isGround(grid[cy][cx]));
  return (at(x, y - 1) ? 1 : 0) | (at(x + 1, y) ? 2 : 0) | (at(x, y + 1) ? 4 : 0) | (at(x - 1, y) ? 8 : 0);
}

/**
 * Recorrido de una plataforma móvil de `len` tiles que empieza en (x, y): los ":" pegados a la derecha,
 * a la izquierda, abajo o arriba de su primer tile. Devuelve el desplazamiento en tiles (uno de los dos es 0).
 */
export function moverTrack(grid, x, y, len) {
  const at = (cx, cy) => grid[cy]?.[cx];
  const run = (cx, cy, sx, sy) => {
    let n = 0;
    while (at(cx + sx * (n + 1), cy + sy * (n + 1)) === ':') n++;
    return n;
  };
  const tracks = [
    { dx: run(x + len - 1, y, 1, 0), dy: 0 },
    { dx: -run(x, y, -1, 0), dy: 0 },
    { dx: 0, dy: run(x, y, 0, 1) },
    { dx: 0, dy: -run(x, y, 0, -1) },
  ].filter((t) => t.dx !== 0 || t.dy !== 0);
  if (tracks.length === 0) throw new Error(`Plataforma móvil en (${x}, ${y}) sin recorrido: dibujalo con ":" pegados a ella.`);
  if (tracks.length > 1) throw new Error(`Plataforma móvil en (${x}, ${y}) con ":" en más de un lado.`);
  // -0 → 0 (para que el JSON y los tests no vean "-0").
  return { dx: tracks[0].dx || 0, dy: tracks[0].dy || 0 };
}

/** Líneas "at X,Y …": suman (o pisan) propiedades del objeto de la grilla que ocupa ese tile. */
function applyAts(objects, ats, prop) {
  for (const a of ats) {
    const cx = a.x * TILE + TILE / 2;
    const cy = a.y * TILE + TILE / 2;
    // S92: si en el tile no hay un objeto con área, vale el punto de la grilla dibujado ahí (un fuego: `at X,Y id=N`).
    const obj =
      objects.find((o) => !o.point && cx >= o.x && cx < o.x + o.width && cy >= o.y && cy < o.y + o.height) ??
      objects.find((o) => o.point && Math.floor(o.x / TILE) === a.x && o.y / TILE - 1 === a.y);
    if (!obj) throw new Error(`"at ${a.x},${a.y}": no hay ningún objeto de la grilla en ese tile.`);
    const list = obj.properties ?? [];
    for (const [k, v] of Object.entries(a.props)) {
      const i = list.findIndex((p) => p.name === k);
      if (i >= 0) list[i] = prop(k, v);
      else list.push(prop(k, v));
    }
    obj.properties = list;
  }
}

/** Cada Switch nombra un objetivo (`target`, y S125 `target2`) que tiene que existir como `id` de una reja o un Mover. */
function checkSwitchLinks(objects, warnings) {
  const val = (o, k) => o.properties?.find((p) => p.name === k)?.value;
  const ids = new Set(objects.filter((o) => o.type === 'Gate' || o.type === 'Mover').map((o) => val(o, 'id')).filter((v) => v !== undefined).map(String));
  const used = new Set();
  for (const o of objects.filter((o) => o.type === 'Switch')) {
    const target = val(o, 'target');
    const where = `(${o.x / TILE}, ${o.y / TILE})`;
    if (target === undefined) throw new Error(`Switch en ${where} sin "target": agregá "at ${o.x / TILE},${o.y / TILE} target=<id>".`);
    if (!ids.has(String(target))) throw new Error(`Switch en ${where}: no hay reja ni Mover con id "${target}".`);
    used.add(String(target));
    const second = val(o, 'target2');
    if (second === undefined) {
      if (val(o, 'ms2') !== undefined) throw new Error(`Switch en ${where}: "ms2" sin "target2".`);
      continue;
    }
    if (!ids.has(String(second))) throw new Error(`Switch en ${where}: no hay reja ni Mover con id "${second}" (target2).`);
    if (String(second) === String(target)) throw new Error(`Switch en ${where}: "target2" repite "target" (${target}).`);
    used.add(String(second));
  }
  // S32: un farol con `target` también es un disparador (l7).
  for (const o of objects.filter((o) => o.type === 'Lantern' && val(o, 'target') !== undefined)) {
    const target = String(val(o, 'target'));
    if (!ids.has(target)) throw new Error(`Farol en (${(o.x - TILE / 2) / TILE}, ${o.y / TILE - 1}): no hay reja ni Mover con id "${target}".`);
    used.add(target);
  }
  for (const o of objects.filter((o) => o.type === 'Gate' && !used.has(String(val(o, 'id'))))) {
    warnings.push(`Reja en (${o.x / TILE}, ${o.y / TILE}) sin ningún Switch: queda cerrada.`);
  }
}

/**
 * Convierte el resultado de parseAscii en un mapa de Tiled (objeto JSON).
 * Opciones: autotile (true), tilesetImage ('../tiles/<bioma>.png'), enemyDefaults,
 * propCatalog (Set de "carpeta/nombre" de los atlas de props: si está, un prop que no existe da error).
 */
export function buildTiledMap(parsed, options = {}) {
  const { width, height, grid, biome } = parsed;
  const autotile = options.autotile ?? true;
  const enemyDefaults = options.enemyDefaults ?? { facing: 'left', patrol: 64 };
  const gid = (index) => index + 1; // firstgid = 1
  const blank = () => new Array(width * height).fill(0);
  const data = { Background: blank(), Ground: blank(), Platforms: blank(), Hazards: blank(), Water: blank(), Foreground: blank() };

  const objects = [];
  let nextId = 1;
  const caves = (parsed.rects ?? []).filter((r) => r.cls === 'Cave');
  const inCave = (x, y) => caves.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  const prop = (name, value) => ({ name, type: typeof value === 'number' ? (Number.isInteger(value) ? 'int' : 'float') : typeof value === 'boolean' ? 'bool' : 'string', value });
  const addObject = (cls, x, y, w, h, props = {}, isPoint = false) => {
    const obj = { id: nextId++, name: '', type: cls, x, y, width: w, height: h, rotation: 0, visible: true };
    if (isPoint) obj.point = true;
    const list = Object.entries(props).map(([k, v]) => prop(k, v));
    if (list.length) obj.properties = list;
    objects.push(obj);
  };
  // Puntos de la grilla: centro horizontal y borde inferior del tile (donde van los pies).
  const px = (cx) => cx * TILE + TILE / 2;
  const py = (cy) => (cy + 1) * TILE;

  // Plataforma o recorrido sobre el agua: la superficie sigue dibujada debajo de la balsa.
  const waterUnder = (x, y, i) => {
    const below = grid[y + 1]?.[x];
    if (below === '~' || below === 'S') data.Water[i] = gid(TILES.waterSurface);
  };

  let checkpoints = 0;
  let feathers = 0;
  let spawns = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = grid[y][x];
      const i = y * width + x;
      switch (c) {
        case '.':
        case ' ':
          break;
        case '#':
          data.Ground[i] = gid(autotile ? TILES.groundBase + groundMask(grid, x, y) : TILES.groundBase + 15);
          // Matas de musgo al aire libre. En una cueva no van: ahí no crece eso.
          if (parsed.moss && y > 0 && grid[y - 1][x] === '.' && !inCave(x, y)) {
            const n = (x * 5 + y * 3) % 11;
            const tuft = n === 0 ? TILES.grass : n === 4 ? TILES.flowers : n === 8 ? TILES.stones : 0;
            if (tuft) data.Background[(y - 1) * width + x] = gid(tuft);
          }
          // Pasto y juncos en la orilla. Junto al agua, siempre un junco. Nunca la piedra.
          if (parsed.reeds && y > 0 && grid[y - 1][x] === '.' && !inCave(x, y)) {
            const left = grid[y][x - 1] ?? '';
            const right = grid[y][x + 1] ?? '';
            const water = '~S'.includes(left) || '~S'.includes(right);
            const n = (x * 3 + y) % 6;
            const tuft = water ? TILES.flowers : n === 0 ? TILES.grass : n === 1 ? TILES.flowers : 0;
            if (tuft) data.Background[(y - 1) * width + x] = gid(tuft);
          }
          // Pueblo: baldosa en el tramo llano, alero donde el techo se corta.
          if (parsed.town && y > 0 && grid[y - 1][x] === '.') {
            const left = grid[y][x - 1] ?? '#';
            const right = grid[y][x + 1] ?? '#';
            const side = left !== '#' && left === '.' ? -1 : right !== '#' && right === '.' ? 1 : 0;
            if (side !== 0 && (x * 3 + y) % 2 === 0) {
              data.Background[y * width + x + side] = gid(TILES.flowers);
            } else if (side === 0 && (x * 3 + y) % 4 === 0) {
              data.Background[(y - 1) * width + x] = gid(TILES.grass);
            }
          }
          break;
        case '=': {
          const l = grid[y][x - 1] === '=';
          const r = grid[y][x + 1] === '=';
          data.Platforms[i] = gid(l && r ? TILES.platformCenter : !l && r ? TILES.platformLeft : l && !r ? TILES.platformRight : TILES.platformCenter);
          break;
        }
        case '^':
          data.Hazards[i] = gid(TILES.hazard);
          break;
        case '~':
          // Debajo de un camalote o de una balsa el agua ya es honda (la superficie está arriba).
          data.Water[i] = gid(y > 0 && '~S-+:'.includes(grid[y - 1][x]) ? TILES.waterDeep : TILES.waterSurface);
          break;
        case 'S': {
          // Camalote sobre el agua: los "S" seguidos de una fila forman un solo objeto.
          data.Water[i] = gid(TILES.waterSurface);
          if (grid[y][x - 1] === 'S') break;
          let len = 1;
          while (grid[y][x + len] === 'S') len++;
          addObject('Sinking', x * TILE, y * TILE, len * TILE, TILE);
          break;
        }
        case 'M':
        case 'R': {
          // Hongo que rebota (M) o rama que se quiebra (R): los seguidos de una fila forman un solo objeto.
          if (grid[y][x - 1] === c) break;
          let len = 1;
          while (grid[y][x + len] === c) len++;
          addObject(c === 'M' ? 'Bouncer' : 'Crumble', x * TILE, y * TILE, len * TILE, TILE);
          break;
        }
        case '-':
        case '+': {
          // Plataforma móvil: los seguidos de una fila forman una; el recorrido son los ":" pegados.
          waterUnder(x, y, i);
          if (grid[y][x - 1] === c) break;
          let len = 1;
          while (grid[y][x + len] === c) len++;
          const { dx, dy } = moverTrack(grid, x, y, len);
          addObject('Mover', x * TILE, y * TILE, len * TILE, TILE, c === '+' ? { dx, dy, solid: true } : { dx, dy });
          break;
        }
        case ':':
          // Recorrido de una plataforma móvil: vacío (con la superficie del agua si va sobre el agua).
          waterUnder(x, y, i);
          break;
        case '|': {
          // Reja: los | seguidos de una columna forman una.
          if (y > 0 && grid[y - 1][x] === '|') break;
          let len = 1;
          while (y + len < height && grid[y + len][x] === '|') len++;
          addObject('Gate', x * TILE, y * TILE, TILE, len * TILE);
          break;
        }
        case '*':
          addObject('Switch', x * TILE, y * TILE, TILE, TILE);
          break;
        case 'H':
          // Capa Foreground: se dibuja delante de Kerana y no choca (patios escondidos, GDD §6.4).
          data.Foreground[i] = gid(TILES.groundBase + 15);
          break;
        case 'B':
          data.Ground[i] = gid(TILES.cracked);
          addObject('Breakable', x * TILE, y * TILE, TILE, TILE);
          break;
        case '%':
          // Bloque frágil: suelo que cede al tajo normal.
          data.Ground[i] = gid(TILES.cracked);
          addObject('Breakable', x * TILE, y * TILE, TILE, TILE, { kind: 'brittle' });
          break;
        case 'P':
          spawns++;
          addObject('PlayerSpawn', px(x), py(y), 0, 0, {}, true);
          break;
        case 'C':
          addObject('Checkpoint', px(x), py(y), 0, 0, { id: checkpoints++ }, true);
          break;
        case 'G':
          addObject('Pickup', px(x), py(y), 0, 0, { kind: 'guavira' }, true);
          break;
        case 'L':
          addObject('Pickup', px(x), py(y), 0, 0, { kind: 'luz_arasy' }, true);
          break;
        case 'F':
          addObject('Pickup', px(x), py(y), 0, 0, { kind: 'pluma', index: feathers++ }, true);
          break;
        default:
          if (/[1-9]/.test(c)) {
            const key = parsed.signs[c];
            if (!key) throw new Error(`Cartel "${c}" en (${x}, ${y}) sin línea "sign".`);
            addObject('Sign', px(x), py(y), 0, 0, { textKey: key }, true);
          } else if (/[a-z]/.test(c)) {
            const kind = parsed.enemies[c];
            if (!kind) throw new Error(`Enemigo "${c}" en (${x}, ${y}) sin línea "enemy".`);
            const facing = parsed.enemyFacing?.[c];
            addObject('Enemy', px(x), py(y), 0, 0, { kind, ...enemyDefaults, ...(facing ? { facing } : {}) }, true);
          } else {
            throw new Error(`Carácter desconocido "${c}" en (${x}, ${y}).`);
          }
      }
    }
  }
  if (spawns !== 1) throw new Error(`El mapa debe tener exactamente un "P" (tiene ${spawns}).`);
  if (feathers > 3) throw new Error(`Hay ${feathers} plumas; el máximo es 3.`);

  applyAts(objects, parsed.ats ?? [], prop);
  for (const r of parsed.rects) addObject(r.cls, r.x * TILE, r.y * TILE, r.w * TILE, r.h * TILE, r.props);
  for (const p of parsed.points) addObject(p.cls, px(p.x), py(p.y), 0, 0, p.props, true);
  for (const { x, y, ...props } of parsed.props ?? []) {
    if (x >= width || y >= height || x + (props.span ?? 1) / 2 + 0.5 > width) throw new Error(`prop ${props.art} en (${x}, ${y}): fuera del mapa`);
    if (options.propCatalog && !options.propCatalog.has(props.art))
      throw new Error(`prop desconocido "${props.art}" en (${x}, ${y}): no está en public/assets/props/<carpeta>.json`);
    addObject('Prop', px(x), py(y), 0, 0, props, true);
  }
  checkSwitchLinks(objects, parsed.warnings);

  let layerId = 1;
  const tileLayer = (name) => ({ id: layerId++, name, type: 'tilelayer', x: 0, y: 0, width, height, opacity: 1, visible: true, data: data[name] });
  const layers = Object.keys(data).map(tileLayer);
  layers.push({ id: layerId++, name: 'Objects', type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, opacity: 1, visible: true, objects });

  return {
    type: 'map',
    version: MAP_VERSION,
    tiledversion: TILED_VERSION,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    infinite: false,
    compressionlevel: -1,
    width,
    height,
    tilewidth: TILE,
    tileheight: TILE,
    nextlayerid: layerId,
    nextobjectid: nextId,
    properties: [prop('biome', biome)],
    layers,
    tilesets: [
      {
        firstgid: 1,
        name: biome,
        image: options.tilesetImage ?? `../tiles/${biome}.png`,
        imagewidth: TILE * TILESET_COLUMNS,
        imageheight: TILE * TILESET_ROWS,
        columns: TILESET_COLUMNS,
        tilecount: TILESET_COLUMNS * TILESET_ROWS,
        tilewidth: TILE,
        tileheight: TILE,
        margin: 0,
        spacing: 0,
      },
    ],
  };
}
