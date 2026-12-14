import { expect, test } from 'bun:test';
import { venueMapSchema } from './mapSchema';

test('a Google Maps share link becomes hasMap', () => {
  expect(venueMapSchema('https://maps.app.goo.gl/Abc123')).toEqual({ hasMap: 'https://maps.app.goo.gl/Abc123' });
});
test('a full link with the pin also gives geo', () => {
  const s = venueMapSchema('https://www.google.com/maps/place/X/@25.6,85.1,17z/data=!3d25.61!4d85.12');
  expect(s.geo).toEqual({ '@type': 'GeoCoordinates', latitude: 25.61, longitude: 85.12 });
});
test('no link, or a link that is not Google Maps, gives nothing', () => {
  expect(venueMapSchema(null)).toEqual({});
  expect(venueMapSchema('')).toEqual({});
  expect(venueMapSchema('https://example.com/maps')).toEqual({});
});
