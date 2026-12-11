import { afterEach, describe, expect, it, vi } from 'vitest';
import { canQuitGame, desktopBridge, quitGame } from '../src/systems/desktopShell';

// «Salir» existe solo en la versión de escritorio (Steam), nunca en la web ni en el celular.
describe('desktopShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sin el puente de Electron no ofrece salir y quitGame no hace nada', () => {
    vi.stubGlobal('window', {});
    expect(desktopBridge()).toBeNull();
    expect(canQuitGame()).toBe(false);
    expect(() => quitGame()).not.toThrow();
  });

  it('con el puente de Electron ofrece salir y quitGame lo llama', () => {
    const quit = vi.fn();
    vi.stubGlobal('window', { keranaDesktop: { platform: 'win32', quit, toggleFullscreen: vi.fn() } });
    expect(canQuitGame()).toBe(true);
    quitGame();
    expect(quit).toHaveBeenCalledOnce();
  });

  it('un puente incompleto no cuenta', () => {
    vi.stubGlobal('window', { keranaDesktop: { platform: 'linux' } });
    expect(canQuitGame()).toBe(false);
  });
});
