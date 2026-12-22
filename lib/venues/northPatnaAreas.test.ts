import { describe, expect, test } from 'bun:test';
import { orderNearby } from './northPatnaAreas';

describe('north Patna area pages', () => {
  const rows = [{ area: 'Patliputra Colony', n: 1 }, { area: 'Boring Road', n: 2 }, { area: 'Rajeev Nagar', n: 3 }, { area: 'Boring Road', n: 4 }];
  test('the page’s own area comes first, then the others in a fixed order', () => {
    expect(orderNearby(rows, 'Rajeev Nagar').map((r) => r.n)).toEqual([3, 2, 4, 1]);
    expect(orderNearby(rows, 'Boring Road').map((r) => r.n)).toEqual([2, 4, 3, 1]);
    expect(orderNearby(rows, 'Patliputra Colony').map((r) => r.n)).toEqual([1, 2, 4, 3]);
  });
});
