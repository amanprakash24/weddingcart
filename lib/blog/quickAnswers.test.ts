import { expect, test } from 'bun:test';
import { blogQuickAnswers } from './quickAnswers';

test('quick answers exist for the top posts only, each complete', () => {
  expect(blogQuickAnswers('not-a-post')).toBeNull();
  const a = blogQuickAnswers('wedding-cost-patna-bihar-budget-guide')!;
  expect(a.summary.length).toBeGreaterThan(2);
  for (const f of a.faqs) {
    expect(f.q.endsWith('?')).toBe(true);
    expect(f.a.length).toBeGreaterThan(40);
  }
});

test('the Imperial Garden guide has quick answers with no plate price', () => {
  const a = blogQuickAnswers('imperial-garden-kurji-patna-lawn-banquet-hall')!;
  expect(a.faqs.length).toBeGreaterThan(3);
  expect(JSON.stringify(a)).not.toMatch(/₹\s?(850|950|999)/);
});
