import { expect, test } from 'bun:test';
import { invitationFolder } from './pages';

test('every address of an invitation leads to one folder', () => {
  expect(invitationFolder('kb-engagement')).toBe('braj-aakriti');
  expect(invitationFolder('braj-aakriti')).toBe('braj-aakriti');
  expect(invitationFolder('sudhanshu-shreya')).toBe('sudhanshu-shreya');
});

test('nothing outside the invitations folder, and not the holding page', () => {
  for (const s of ['paused', '..', '../admin', 'a/b', 'A-B', '', 'constructor.x', 'x'.repeat(81)]) expect(invitationFolder(s)).toBeNull();
  expect(invitationFolder('constructor')).toBe('constructor'); // a plain name with no page: a 404, never an object's own property
});
