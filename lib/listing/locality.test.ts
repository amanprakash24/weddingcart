import { describe, expect, test } from 'bun:test';
import { listingLocality } from './locality';

describe('the area in a listing’s title', () => {
  test('the chosen area wins over the address', () => expect(listingLocality('Science City', 'Main Road, Kolkata', 'Kolkata')).toBe('Science City'));
  test('a landmark is never the area: the part before it is', () => {
    expect(listingLocality(null, 'Green Park, Basanti Road, Some FP School, Kolkata 700105', 'Kolkata')).toBe('Basanti Road');
    expect(listingLocality('', 'Digha Rd, near Don Bosco, Rukanpura, Patna, Bihar', 'Patna')).toBe('Rukanpura');
    expect(listingLocality(null, 'Opposite City Hospital, Patna', 'Patna')).toBeNull();
  });
  test('no address, no city in it, or only a numbered part: nothing is guessed', () => {
    for (const a of [null, '', 'Jaipur', 'Gola Road', 'Road No 23, Near Atal Path, Patna']) expect(listingLocality(null, a, a === 'Jaipur' ? 'Jaipur' : 'Patna')).toBeNull();
  });
});
