# Kerana para escritorio (Steam)

El mismo build web de `dist/`, dentro de una ventana de [Electron](https://www.electronjs.org). El juego no cambia: se sirve desde `app://kerana/` y guarda la partida en `localStorage`, como en el navegador.

Por qué Electron y no Tauri o NW.js: trae su propio Chromium, el mismo motor con el que se prueba el juego (`npm run smoke`), así que el WebGL, el audio en streaming y el mando funcionan igual en Windows, Linux y el Steam Deck. Tauri usa el navegador del sistema (WebKitGTK en Linux), con otro rendimiento y otros errores. Para logros y la nube de Steam más adelante, Electron tiene `steamworks.js`.

## Probar en tu PC

Requiere Node.js LTS. Desde la raíz del repo:

```
npm install
npm run desktop
```

`npm run desktop` hace el build web, instala Electron la primera vez (unos 100 MB) y abre el juego. En desarrollo, F12 abre las herramientas del navegador y los parámetros de depuración entran así:

```
npm --prefix desktop start -- --query="debug=1&level=1"
```

## Armar la versión para Steam

```
npm run desktop:win
```

Deja la carpeta `desktop/release/win-unpacked/` con `Kerana.exe`. Esa carpeta entera es lo que se sube a Steam con SteamPipe, y `Kerana.exe` es la opción de lanzamiento. Para Linux, `npm --prefix desktop run dist:linux` (`release/linux-unpacked/`). El Steam Deck puede correr la de Windows con Proton: conviene empezar solo con Windows.

## Ventana

- Arranca en pantalla completa. F11 o Alt+Enter la cambian, y se recuerda.
- `--windowed` (en las opciones de lanzamiento de Steam) arranca en ventana; `--fullscreen`, en pantalla completa.
- Nada abre otras ventanas ni sale del juego.
- El juego ve `window.keranaDesktop` con `quit()` y `toggleFullscreen()`. En la web no existe.

## Salir y el ícono

- **«Salir»** aparece en el título (Opciones · Créditos · Salir) y en la pausa («Salir del juego») solo cuando existe `window.keranaDesktop`: en la web y en el celular no se ve (`src/systems/desktopShell.ts`).
- **El ícono** es `desktop/build/icon.png` (512 × 512, Kerana quieta y las siete estrellas). Se rehace con `npm run desktop-icon` si cambia el sprite; electron-builder lo mete en `Kerana.exe`.
- **WebGL:** la app pide la GPU aunque Chromium tenga el driver en su lista negra, y si no hay GPU usa WebGL por software. El juego no anda en Canvas.

## Falta

- Probarla en una PC con Windows (en la nube se probó en Linux, sin GPU).
- Steamworks (logros, la nube de Steam, el overlay), con `steamworks.js`, cuando haya App ID.
