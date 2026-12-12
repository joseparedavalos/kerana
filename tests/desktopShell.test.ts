import { afterEach, describe, expect, it, vi } from 'vitest';
import { canQuitGame, canToggleFullscreen, desktopBridge, isFullscreen, quitGame, toggleFullscreen } from '../src/systems/desktopShell';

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

  it('pantalla completa: en escritorio la cambia Electron', () => {
    const toggle = vi.fn();
    vi.stubGlobal('window', { keranaDesktop: { platform: 'win32', quit: vi.fn(), toggleFullscreen: toggle }, innerWidth: 1920, innerHeight: 1080, screen: { width: 1920, height: 1080 } });
    vi.stubGlobal('document', { fullscreenElement: null, fullscreenEnabled: false });
    expect(canToggleFullscreen()).toBe(true);
    expect(isFullscreen()).toBe(true);
    toggleFullscreen();
    expect(toggle).toHaveBeenCalledOnce();
  });

  it('pantalla completa: en el navegador usa la API de la página, y sin ella no se ofrece', () => {
    const request = vi.fn(() => Promise.resolve());
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, screen: { width: 1920, height: 1080 } });
    vi.stubGlobal('document', { fullscreenElement: null, fullscreenEnabled: true, documentElement: { requestFullscreen: request } });
    expect(canToggleFullscreen()).toBe(true);
    expect(isFullscreen()).toBe(false);
    toggleFullscreen();
    expect(request).toHaveBeenCalledOnce();
    vi.stubGlobal('document', { fullscreenElement: null, fullscreenEnabled: false });
    expect(canToggleFullscreen()).toBe(false);
  });
});
