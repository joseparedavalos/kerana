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
