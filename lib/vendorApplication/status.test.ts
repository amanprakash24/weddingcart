/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { allowedNext, checkStatusChange, restoreTarget, statusFromWire, statusToWire } from './status';

describe('statusFromWire / statusToWire', () => {
  test('reads the lower-case names the admin screen sends, and nothing else', () => {
    expect(statusFromWire('on_hold')).toBe('ON_HOLD');
    expect(statusFromWire(' info_needed ')).toBe('INFO_NEEDED');
    expect(statusFromWire('approved')).toBe('APPROVED');
    expect(statusFromWire('deleted')).toBeNull();
    expect(statusFromWire(3)).toBeNull();
    expect(statusToWire('INFO_NEEDED')).toBe('info_needed');
  });
});

describe('checkStatusChange', () => {
  test('reject and archive need a reason; the reason is tidied', () => {
    expect(checkStatusChange('NEW', { to: 'REJECTED' })).toEqual({ ok: false, error: 'Please give a reason for rejecting.' });
    expect(checkStatusChange('NEW', { to: 'ARCHIVED', reason: '  ' })).toEqual({ ok: false, error: 'Please give a reason for archiving.' });
    expect(checkStatusChange('NEW', { to: 'REJECTED', reason: '  Photos   are not   theirs ' })).toEqual({ ok: true, to: 'REJECTED', reason: 'Photos are not theirs', message: null });
  });

  test('request info needs the message for the vendor, kept as typed (line breaks too)', () => {
    expect(checkStatusChange('NEW', { to: 'INFO_NEEDED' }).ok).toBe(false);
    const message = 'Please add:\n- hall capacity\n- two more photos';
    expect(checkStatusChange('NEW', { to: 'INFO_NEEDED', message })).toEqual({ ok: true, to: 'INFO_NEEDED', reason: null, message });
  });

  test('hold, approve and move back to new need nothing more', () => {
    expect(checkStatusChange('NEW', { to: 'ON_HOLD' }).ok).toBe(true);
    expect(checkStatusChange('ON_HOLD', { to: 'APPROVED' }).ok).toBe(true);
    expect(checkStatusChange('REJECTED', { to: 'NEW' }).ok).toBe(true);
  });

  test('a message is only kept for request info', () => {
    const r = checkStatusChange('NEW', { to: 'ON_HOLD', message: 'anything at all here' });
    expect(r).toEqual({ ok: true, to: 'ON_HOLD', reason: null, message: null });
  });

  test('an approved application can only be archived', () => {
    expect(allowedNext('APPROVED')).toEqual(['ARCHIVED']);
    for (const to of ['NEW', 'ON_HOLD', 'INFO_NEEDED', 'REJECTED'] as const) {
      const r = checkStatusChange('APPROVED', { to, reason: 'some reason', message: 'some message here' });
      expect(r.ok).toBe(false);
    }
    expect(checkStatusChange('APPROVED', { to: 'ARCHIVED', reason: 'Duplicate registration' }).ok).toBe(true);
  });

  test('an archived application cannot be changed by an ordinary action, and no status is set twice', () => {
    expect(checkStatusChange('ARCHIVED', { to: 'NEW' })).toEqual({ ok: false, error: 'This application is archived. Only the founder can restore it.' });
    expect(checkStatusChange('NEW', { to: 'NEW' }).ok).toBe(false);
  });

  test('over-long reasons and messages are refused', () => {
    expect(checkStatusChange('NEW', { to: 'REJECTED', reason: 'x'.repeat(501) }).ok).toBe(false);
    expect(checkStatusChange('NEW', { to: 'INFO_NEEDED', message: 'x'.repeat(1001) }).ok).toBe(false);
  });
});

describe('restoreTarget', () => {
  test('goes back to where the application was archived from; New when that is unknown', () => {
    expect(restoreTarget('APPROVED')).toBe('APPROVED');
    expect(restoreTarget('ON_HOLD')).toBe('ON_HOLD');
    expect(restoreTarget(null)).toBe('NEW');
    expect(restoreTarget('ARCHIVED')).toBe('NEW');
  });
});
