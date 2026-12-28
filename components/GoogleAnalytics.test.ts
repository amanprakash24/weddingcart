/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { gaBootScript } from './GoogleAnalytics';

// Runs the real start-up script against a stand-in for the browser's window / location / history, the way a page uses it: the
// script is loaded on a public page, then the address changes inside the tab (Next.js navigation, Back / Forward).
const ID = 'G-TEST123';
const OFF = `ga-disable-${ID}`;

function browserAt(path: string) {
  const listeners: Record<string, Array<() => void>> = {};
  const location = { pathname: path, reloads: 0, reload() { this.reloads++; } };
  const window: Record<string, unknown> & { addEventListener: (t: string, f: () => void) => void } = {
    addEventListener: (t, f) => void (listeners[t] ??= []).push(f),
  };
  const history = {
    pushState(_s: unknown, _t: string, url: string) { location.pathname = url; },
    replaceState(_s: unknown, _t: string, url: string) { location.pathname = url; },
  };
  const dataLayer: unknown[] = [];
  new Function('window', 'location', 'history', 'dataLayer', gaBootScript(ID))(window, location, history, dataLayer);
  const back = (to: string) => { location.pathname = to; listeners.popstate?.forEach((f) => f()); };
  return { window, history, back, dataLayer, location };
}

describe('Google Analytics start-up script', () => {
  test('on a public page: Google Analytics is on and configured as before', () => {
    const b = browserAt('/venues/patna');
    expect(b.window[OFF]).toBe(false);
    expect(b.dataLayer.map((a) => Array.from(a as ArrayLike<unknown>)[0])).toEqual(['js', 'config']);
    expect(Array.from(b.dataLayer[1] as ArrayLike<unknown>)).toEqual(['config', ID]);
  });

  test('Back (or Forward) to an RSVP invitation switches it off before anything is reported', () => {
    const b = browserAt('/');
    b.back('/rsvp/secret-token');
    expect(b.window[OFF]).toBe(true);
    expect(b.location.reloads).toBe(0);
  });

  test('leaving a private link for a public page keeps it off and reloads, so the private address is never the next referrer', () => {
    const b = browserAt('/');
    b.back('/rsvp/secret-token');
    b.back('/');
    expect(b.window[OFF]).toBe(true);
    expect(b.location.reloads).toBe(1);
    const c = browserAt('/');
    c.history.pushState(null, '', '/proposal/secret');
    c.history.pushState(null, '', '/venues/patna');
    expect(c.window[OFF]).toBe(true);
    expect(c.location.reloads).toBe(1);
  });

  test('in-app navigation to a private link switches it off, every variant', () => {
    for (const path of ['/rsvp/secret-token', '/rsvp/secret-token/', '/RSVP/secret-token', '/rsvp', '/proposal/secret', '/quotation/secret', '/vendor-quote/secret', '/vendor-registration/resume/secret']) {
      const b = browserAt('/');
      b.history.pushState(null, '', path);
      expect(b.window[OFF]).toBe(true);
    }
  });

  test('public-to-public navigation leaves it on', () => {
    const b = browserAt('/');
    for (const path of ['/venues/patna', '/blog/rsvp-etiquette', '/rsvps', '/plan', '/vendor-registration']) {
      b.history.pushState(null, '', path);
      expect(b.window[OFF]).toBe(false);
    }
    expect(b.location.reloads).toBe(0);
  });

  test('the measurement id is written as a string literal, never as code', () => {
    expect(gaBootScript("G-1'); alert(1); ('")).toContain(JSON.stringify("G-1'); alert(1); ('"));
  });
});
