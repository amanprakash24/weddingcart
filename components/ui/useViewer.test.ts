/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { VIEWER_Z_INDEX } from './useViewer';

// Regression (mobile audit, 5 Dec 2026): the venue photo viewer sat under the site's fixed header and announcement bar, so on a
// phone its Close button could not be tapped. Every layer the site chrome uses must stay below the viewers.
const layersIn = (file: string) => {
  const src = readFileSync(join(import.meta.dir, '..', file), 'utf8');
  return [...src.matchAll(/z-\[(\d+)\]|zIndex:\s*(\d+)/g)].map((m) => Number(m[1] ?? m[2]));
};

describe('photo and video viewers', () => {
  test('sit above the header, the announcement bar, the cart button and the cart drawer', () => {
    const chrome = [...layersIn('Navbar.tsx'), ...layersIn('CartDrawer.tsx'), ...layersIn('CartFAB.tsx')];
    expect(chrome.length).toBeGreaterThan(3);
    expect(VIEWER_Z_INDEX).toBeGreaterThan(Math.max(...chrome));
  });
});
