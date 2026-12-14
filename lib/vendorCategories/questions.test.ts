/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { checkAnswers, completeness, publicDetails, questionsFor, QUESTIONS } from './questions';
import { checkCategoryBlocks } from './blocks';
import { toPublicVendor } from '@/lib/vendor/publicVendor';

describe('category question sections (PR 6)', () => {
  test('every question set is well formed; venues have none (their section is the property)', () => {
    expect(questionsFor('venue')).toEqual([]);
    for (const [slug, qs] of Object.entries(QUESTIONS)) {
      expect(new Set(qs.map((q) => q.key)).size).toBe(qs.length);
      for (const q of qs) if (q.kind === 'multi' || q.kind === 'single') expect(q.options?.length, `${slug}.${q.key}`).toBeGreaterThan(1);
    }
  });

  test('keeps only known questions in their own shape; empty answers left out, never filled in', () => {
    const r = checkAnswers('catering', 'Catering', { cuisines: ['Bihari', 'North Indian'], diet: [], minGuests: '1,00', maxGuests: 800, staffCrockery: true, stray: 'x', serviceStyle: [] });
    expect(r).toEqual({ ok: true, value: { cuisines: ['North Indian', 'Bihari'], minGuests: 100, maxGuests: 800, staffCrockery: true } });
    expect(checkAnswers('catering', 'Catering', {})).toEqual({ ok: true, value: null });
    expect(checkAnswers('catering', 'Catering', null)).toEqual({ ok: true, value: null });
  });

  test('refuses wrong shapes, unknown options, negative or huge numbers, min above max, long text', () => {
    expect(checkAnswers('catering', 'Catering', { cuisines: ['Martian'] }).ok).toBe(false);
    expect(checkAnswers('catering', 'Catering', { minGuests: -1 }).ok).toBe(false);
    expect(checkAnswers('catering', 'Catering', { minGuests: 1.5 }).ok).toBe(false);
    expect(checkAnswers('catering', 'Catering', { minGuests: 900, maxGuests: 100 }).ok).toBe(false);
    expect(checkAnswers('dj', 'DJ', { lights: 'yes' }).ok).toBe(false);
    expect(checkAnswers('decorator', 'Decorators', { themes: 'x'.repeat(161) }).ok).toBe(false);
    expect(checkAnswers('catering', 'Catering', ['a']).ok).toBe(false);
  });

  test('completeness marks list what is missing', () => {
    const c = completeness('dj', { soundWatts: 5000, lights: true });
    expect([c.answered, c.total]).toEqual([2, 5]);
    expect(c.missing).toContain('Hours included');
  });

  test('public lines leave out team-only answers (licence numbers), and a bad stored value hides only itself', () => {
    const d = publicDetails('security', { staff: ['Guards'], uniform: false, licence: 'PSARA-123', hours: 'oops' });
    expect(d).toEqual([{ label: 'Staff', value: 'Guards' }, { label: 'Uniformed', value: 'No' }]);
    expect(JSON.stringify(d)).not.toContain('PSARA');
  });

  test('the public allow-list never lets raw answers out, from a database row or a page shape', () => {
    const fromRow = toPublicVendor({ name: 'x', categories: [{ isPrimary: true, answers: { licence: 'PSARA-9', uniform: true }, category: { slug: 'security', name: 'Security' } }] } as never) as { categories: unknown[] };
    expect(JSON.stringify(fromRow)).not.toContain('PSARA');
    expect(JSON.stringify(fromRow)).toContain('Uniformed');
    const fromPage = toPublicVendor({ name: 'x', categories: [{ slug: 'dj', name: 'DJ', isPrimary: true, answers: { licence: 'L' }, details: [{ label: 'Lights included', value: 'Yes' }] }] } as never);
    expect(JSON.stringify(fromPage)).not.toContain('"answers"');
  });

  test('registration blocks carry checked answers; a bad answer refuses the block', () => {
    const chosen = [{ id: 'c1', slug: 'catering', name: 'Catering' }];
    const pricing = { priceType: 'FIXED', priceUnit: 'PER_PLATE', priceFrom: 800 };
    const ok = checkCategoryBlocks({ c1: { pricing, answers: { cuisines: ['Bihari'] } } }, chosen, () => false);
    expect(ok.ok && ok.value?.c1.answers).toEqual({ cuisines: ['Bihari'] });
    const none = checkCategoryBlocks({ c1: { pricing } }, chosen, () => false);
    expect(none.ok && 'answers' in (none.value?.c1 ?? {})).toBe(false);
    expect(checkCategoryBlocks({ c1: { pricing, answers: { cuisines: ['Martian'] } } }, chosen, () => false).ok).toBe(false);
  });
});
