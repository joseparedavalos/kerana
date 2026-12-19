// Puente con la versión de escritorio (Electron, desktop/preload.cjs). En la web y en el celular no existe.

/** Lo que expone desktop/preload.cjs en `window.keranaDesktop`. */
export interface DesktopBridge {
  platform: string;
  quit: () => void;
  toggleFullscreen: () => void;
}

/** El puente si el juego corre como app de escritorio; si no, null. */
export function desktopBridge(): DesktopBridge | null {
  const bridge = typeof window === 'undefined' ? undefined : window.keranaDesktop;
  return bridge && typeof bridge.quit === 'function' ? bridge : null;
}

/** «Salir» solo tiene sentido en la app de escritorio: en el navegador no se puede cerrar la pestaña. */
export function canQuitGame(): boolean {
  return desktopBridge() !== null;
}

/** Cierra la app de escritorio. En la web no hace nada. */
export function quitGame(): void {
  desktopBridge()?.quit();
}

/**
 * pantalla completa desde Opciones. En la app de escritorio la cambia Electron (y la recuerda); en el navegador,
 * la API de pantalla completa de la página. Devuelve false si no hay cómo (Safari del iPhone, por ejemplo).
 */
export function canToggleFullscreen(): boolean {
  if (desktopBridge()) return true;
  return typeof document !== 'undefined' && document.fullscreenEnabled === true;
}

/** Si el juego ocupa la pantalla entera. En escritorio, la ventana del tamaño de la pantalla. */
export function isFullscreen(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.fullscreenElement) return true;
  if (!desktopBridge()) return false;
  return window.innerWidth >= window.screen.width && window.innerHeight >= window.screen.height;
}

export function toggleFullscreen(): void {
  const bridge = desktopBridge();
  if (bridge) {
    bridge.toggleFullscreen();
    return;
  }
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}
