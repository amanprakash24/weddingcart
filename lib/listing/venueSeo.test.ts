import { expect, test } from 'bun:test';
import { venueSeoDescription, venueSeoTitle } from './venueSeo';

test('the title leads with what families search for and fits before the site name', () => {
  expect(venueSeoTitle({ name: '7 Vachan', place: 'Saguna Mor, Patna' })).toBe('7 Vachan Patna — Price, Photos & Reviews');
  const long = venueSeoTitle({ name: 'B N Club Banquet Hall', place: 'Rukanpura, Patna' });
  expect(long.length).toBeLessThanOrEqual(45);
  expect(long).toBe('B N Club Banquet Hall, Patna — Price & Photos');
  expect(venueSeoTitle({ name: 'Patna Heritage Banquet Hall', place: 'Boring Road, Patna' })).toBe('Patna Heritage Banquet Hall — Price & Photos');
  expect(venueSeoTitle({ name: 'A Very Long Venue Name That Goes On And On', place: 'Danapur, Patna' })).toBe('A Very Long Venue Name That Goes On And On');
});

test('the description gives only the facts the listing has', () => {
  const d = venueSeoDescription({ name: '7 Vachan', place: 'Saguna Mor, Patna', starting: '₹1,100 / plate', guests: 'Up to 500', rating: { value: '4.6', count: 55 } });
  expect(d).toStartWith('7 Vachan, Saguna Mor, Patna: from ₹1,100 / plate · up to 500 guests · rated 4.6★ (55 reviews).');
  expect(d.length).toBeLessThanOrEqual(160);
  const bare = venueSeoDescription({ name: 'New Hall', place: 'Danapur, Patna', starting: null, guests: null, rating: null });
  expect(bare).toBe('New Hall, Danapur, Patna. See photos, halls and menus, and check your date free with a Wedding Expert.');
});
