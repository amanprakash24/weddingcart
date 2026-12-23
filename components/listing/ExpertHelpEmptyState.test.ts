/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { expertWhatsAppHref } from './ExpertHelpEmptyState';

const read = (...p: string[]) => readFileSync(join(import.meta.dir, '..', '..', ...p), 'utf8');

describe('empty service pages', () => {
  test('the WhatsApp link goes to the Shaadi Shopping number and names the service and city', () => {
    const href = expertWhatsAppHref('Wedding Caterers', 'Patna');
    expect(href.startsWith('https://wa.me/917646028228?text=')).toBe(true);
    expect(decodeURIComponent(href.split('text=')[1])).toBe("Hi! I'm looking for Wedding Caterers for my wedding in Patna. Can Shaadi Shopping help?");
    expect(decodeURIComponent(expertWhatsAppHref('Bridal Lehenga').split('text=')[1])).not.toContain(' in ');
  });

  test('"Try adjusting your filters" is only shown when the visitor has filtered something', () => {
    const src = read('components', 'CategoryPageClient.tsx');
    const expert = src.indexOf('vendors.length === 0 && !hasFilters');
    const filtered = src.indexOf('Try adjusting your filters');
    expect(expert).toBeGreaterThan(0);
    expect(filtered).toBeGreaterThan(expert);
  });
});

// Regression (mobile audit, 5 Dec 2026): several menu items opened an unrelated category.
describe('service menu links', () => {
  const nav = read('components', 'Navbar.tsx');
  const items = [...nav.matchAll(/\{ label: '((?:[^'\\]|\\.)+)', href: '([^']+)'/g)].map((m) => ({ label: m[1].replace(/\\'/g, "'"), href: m[2] }));
  const hrefOf = (label: string) => items.find((i) => i.label === label)?.href;

  test('the known wrong mappings now point at the right page', () => {
    expect(hrefOf('Pandits & Astrologers')).toBe('/categories/astro');
    expect(hrefOf('Accommodation')).toBe('/categories/accommodation');
    expect(hrefOf('Venues in Patna')).toBe('/cities/patna/venue');
    expect(hrefOf('Wedding Planning in Patna')).toBe('/wedding-planner-patna'); // the planning category forwards there (24 Dec 2026)
    // no choreographer or cake category exists: choreography is arranged through our planning team, cakes through caterers
    expect(hrefOf('Choreographers')).toBe('/categories/planning');
    expect(hrefOf('Wedding Cakes')).toBe('/categories/catering');
  });

  test('every /categories link is a category the site builds a page for', () => {
    const page = read('app', 'categories', '[slug]', 'page.tsx');
    const block = page.slice(page.indexOf('generateStaticParams'), page.indexOf('.map((slug)'));
    const known = new Set([...block.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]));
    const used = items.filter((i) => i.href.startsWith('/categories/')).map((i) => i.href.slice('/categories/'.length));
    expect(used.length).toBeGreaterThan(20);
    expect(used.filter((s) => !known.has(s))).toEqual([]);
  });
});
