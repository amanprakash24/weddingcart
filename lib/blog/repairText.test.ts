import { expect, test } from 'bun:test';
import { repairBlog, repairText } from './repairText';

test('lost rupee signs, dashes and é come back', () => {
  expect(repairText('Both hands: ?2,500 \uFFFD ?8,000')).toBe('Both hands: ₹2,500 – ₹8,000');
  expect(repairText('save ?30,000\uFFFD?70,000 on')).toBe('save ₹30,000–₹70,000 on');
  expect(repairText('Patna 2025 \uFFFD Bridal Mehndi')).toBe('Patna 2025 — Bridal Mehndi');
  expect(repairText('2\uFFFD3 days, November\uFFFDFebruary')).toBe('2–3 days, November–February');
  expect(repairText('Your d\uFFFDcor fades')).toBe('Your décor fades');
  expect(repairText('Do you travel? Ask.')).toBe('Do you travel? Ask.');
});

test('a post that lost nothing is returned as it is', () => {
  const ok = { title: 'How many guests?', excerpt: '', content: '<p>Why ?2 here</p>', seoTitle: '', seoDescription: '' };
  expect(repairBlog(ok)).toBe(ok);
  expect(repairBlog({ ...ok, title: 'A \uFFFD B', content: 'from ?500' })).toMatchObject({ title: 'A — B', content: 'from ₹500' });
});
