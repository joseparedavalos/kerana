import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteRealTouch, resetTouchModeForTests, wantsTouch } from '../src/systems/touchMode';

type Media = { coarse?: boolean; fine?: boolean };

function stubBrowser(opts: { search?: string; media?: Media; maxTouchPoints?: number; desktop?: boolean }): void {
  const media = opts.media ?? {};
  vi.stubGlobal('window', {
    location: { search: opts.search ?? '' },
    matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' ? media.coarse === true : q === '(any-pointer: fine)' ? media.fine !== false : false }),
    ...(opts.desktop ? { keranaDesktop: { platform: 'linux', quit: vi.fn(), toggleFullscreen: vi.fn() } } : {}),
  });
  vi.stubGlobal('navigator', { maxTouchPoints: opts.maxTouchPoints ?? 0 });
}

// los botones en pantalla aparecen en el celular, con ?touch=1 o desde el primer toque; no en una PC táctil.
describe('touchMode', () => {
  afterEach(() => {
    resetTouchModeForTests();
    vi.unstubAllGlobals();
  });

  it('en el celular (el dedo es el puntero principal) los muestra', () => {
    stubBrowser({ media: { coarse: true, fine: false }, maxTouchPoints: 5 });
    expect(wantsTouch()).toBe(true);
  });

  it('en una notebook con pantalla táctil y ratón no los muestra hasta el primer toque', () => {
    stubBrowser({ media: { coarse: false, fine: true }, maxTouchPoints: 10 });
    expect(wantsTouch()).toBe(false);
    noteRealTouch();
    expect(wantsTouch()).toBe(true);
  });

  it('en la app de escritorio arrancan escondidos aunque la pantalla sea táctil (Steam Deck)', () => {
    stubBrowser({ media: { coarse: true, fine: false }, maxTouchPoints: 10, desktop: true });
    expect(wantsTouch()).toBe(false);
    noteRealTouch();
    expect(wantsTouch()).toBe(true);
  });

  it('?touch=1 los fuerza en la PC', () => {
    stubBrowser({ search: '?touch=1', desktop: true });
    expect(wantsTouch()).toBe(true);
  });
});
