// Cuándo se muestran los botones en pantalla. Antes bastaba con que la pantalla aceptara toques: una notebook
// o una Steam Deck con pantalla táctil arrancaban con botones encima del juego aunque se jugara con teclado o mando.
import { desktopBridge } from './desktopShell';
import { isTouchScreen } from './mobileShell';

let touched = false;

/**
 * Botones en pantalla: con `?touch=1`, en un celular o tablet (el dedo es el puntero principal), o desde el primer
 * toque de verdad. En la app de escritorio arrancan escondidos aunque la pantalla sea táctil.
 */
export function wantsTouch(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).get('touch') === '1') return true;
  if (touched) return true;
  if (desktopBridge()) return false;
  return isTouchScreen();
}

/** Anota que alguien tocó la pantalla: desde ahora los botones se muestran. */
export function noteRealTouch(): void {
  touched = true;
}

/** Solo para las pruebas. */
export function resetTouchModeForTests(): void {
  touched = false;
}
