/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Every fixed "/api/…" address the site's own screens call must have a route file behind it (9 Dec 2026): the vendor's
// Listing screen called /api/vendor-os/listing/now for months while the route was never committed, so its buttons got a 404
// on live and no test noticed. Addresses built with a template (`/api/weddings/${id}`) are checked up to their fixed part.

const ROOT = process.cwd();
const SOURCES = ['app', 'components', 'lib', 'hooks'];

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : files(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

// A route exists for these segments: a folder matching each one (or a [dynamic] folder), with route.ts at the end.
// A trailing "" segment (address ends in "/", the rest comes from a template) matches any one further folder.
function hasRoute(dir: string, parts: string[]): boolean {
  if (parts.length === 0) return existsSync(join(dir, 'route.ts'));
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  const [head, ...rest] = parts;
  return entries.some((e) => {
    if (!e.isDirectory()) return false;
    const sub = join(dir, e.name);
    // Route groups "(name)" add no segment.
    if (/^\(.*\)$/.test(e.name)) return hasRoute(sub, parts);
    if (head === '') return true; // any folder: the rest of the address is built at run time
    return (e.name === head || /^\[.*\]$/.test(e.name)) && hasRoute(sub, rest);
  });
}

describe('API addresses used by the site', () => {
  const used = new Map<string, string>();
  for (const f of SOURCES.flatMap((d) => files(join(ROOT, d)))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/['"`](\/api\/[A-Za-z0-9_\-/]+)/g)) used.set(m[1], f.slice(ROOT.length + 1));
  }

  test('there are addresses to check', () => {
    expect(used.size).toBeGreaterThan(50);
  });

  test('each one has a route file', () => {
    const missing = [...used].filter(([p]) => !hasRouteFrom(p)).map(([p, f]) => `${p}  (in ${f})`);
    expect(missing).toEqual([]);
  });
});

function hasRouteFrom(p: string): boolean {
  const parts = p.split('/').filter(Boolean);
  return hasRoute(join(ROOT, 'app'), p.endsWith('/') ? [...parts, ''] : parts);
}
