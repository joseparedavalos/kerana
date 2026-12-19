# Créditos

Idea y dirección: Jose.

## Assets de terceros

Cada asset de terceros se anota aquí con su autor, URL y licencia.

| Asset | Autor | URL | Licencia | Dónde se usa |
|---|---|---|---|---|
| Tipografía Noto Sans Mono | Google Fonts | https://fonts.google.com/noto/specimen/Noto+Sans+Mono | OFL 1.1 (texto completo en `public/assets/fonts/OFL.txt`, que viaja con el juego) | Todos los textos (ASSETS §8); cubre ñ y las vocales nasales del guaraní |
| Impact Sounds, RPG Audio e Interface Sounds | Kenney (Kenney Vleugels) | https://kenney.nl/assets | CC0 1.0 | Los efectos físicos, los pasos de Kerana y el menú (ASSETS §9.1). UI Audio y Music Jingles, del mismo autor y licencia, se subieron pero no se usan (el jingle de Music Jingles sonó en la liberación hasta S106; desde S107 es propio) |
| Música de los niveles y de los jefes (16 MP3 en `public/assets/audio/music/`) | Jose, generada con Gemini (Lyria), de Google | https://gemini.google.com | Contenido generado por Jose: según los términos de Google, Google no reclama su propiedad | Los niveles 1 a 7, sus jefes, Yvága y Tau. Steam pide declararla en el cuestionario de IA |
| (el arte de Kerana, los jefes, los enemigos, la chipa y el tereré lo hizo Jose; no es de un pack de terceros) | | | | |

## Software

- [Phaser 4](https://phaser.io): licencia MIT.
- [Electron](https://www.electronjs.org) y [electron-builder](https://www.electron.build), solo en la versión de escritorio (`desktop/`): licencia MIT. Electron incluye Chromium, con sus propias licencias (el archivo `LICENSES.chromium.html` que acompaña al ejecutable).
- [Vite](https://vite.dev), [Vitest](https://vitest.dev) y [TypeScript](https://www.typescriptlang.org): licencias MIT y Apache 2.0.
- [ZzFX](https://github.com/KilledByAPixel/ZzFX) de Frank Force: licencia MIT. Genera la música (desde S37), el jingle de la liberación (desde S107) y los efectos de criaturas y de magia (GDD §10.2, §10.3); desde S106 los efectos físicos son grabaciones de Kenney (arriba). Las piezas y el jingle (`src/data/music.ts`) son del proyecto.
