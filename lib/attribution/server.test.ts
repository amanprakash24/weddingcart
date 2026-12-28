/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { touchRowsFromCookie, touchesCreate } from './server';
import { encodeCookie, nextCookie, touchFromVisit, RULE_VERSION } from './touch';

const NOW = Date.UTC(2026, 11, 28, 6, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const site = (path: string, ref = '', now = NOW) => touchFromVisit(`https://www.shaadishopping.com${path}`, ref, now, 'www.shaadishopping.com');
const approved = async (code: string) => (code === 'GP-1001' ? { id: 'partner-1' } : null);

describe('cookie → touch rows for a new enquiry', () => {
  test('no cookie or a broken one: no rows, and the enquiry is saved as before', async () => {
    expect(await touchRowsFromCookie(undefined, NOW, approved)).toEqual([]);
    expect(await touchRowsFromCookie('garbage', NOW, approved)).toEqual([]);
    expect(touchesCreate([])).toEqual({});
  });

  test('first touch and last non-direct touch, each with its own channel', async () => {
    let c = nextCookie(null, site('/', 'https://www.google.co.in/', NOW - 3 * DAY), NOW - 3 * DAY);
    c = nextCookie(c, site('/plan?utm_source=instagram&utm_medium=social&utm_campaign=venue_week', '', NOW - DAY), NOW - DAY);
    const rows = await touchRowsFromCookie(encodeCookie(c), NOW, approved);
    expect(rows.map((r) => [r.kind, r.channel])).toEqual([
      ['FIRST', 'ORGANIC_SEARCH'],
      ['LAST_NON_DIRECT', 'CAMPAIGN'],
    ]);
    expect(rows[1]).toMatchObject({ utmSource: 'instagram', utmCampaign: 'venue_week', landingPath: '/plan', ruleVersion: RULE_VERSION, partnerCode: null, growthPartnerId: null });
    expect(rows[0].touchedAt).toEqual(new Date(NOW - 3 * DAY));
  });

  test('only Direct visits: one FIRST row, Direct', async () => {
    const rows = await touchRowsFromCookie(encodeCookie(nextCookie(null, site('/'), NOW)), NOW, approved);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'FIRST', channel: 'DIRECT' });
  });

  test('an approved partner code links the partner and gives Partner; an unknown one is not kept at all', async () => {
    const ok = await touchRowsFromCookie(encodeCookie(nextCookie(null, site('/?gp=GP-1001'), NOW)), NOW, approved);
    expect(ok[0]).toMatchObject({ channel: 'PARTNER', partnerCode: 'GP-1001', growthPartnerId: 'partner-1' });
    const unknown = await touchRowsFromCookie(encodeCookie(nextCookie(null, site('/?gp=GP-9999'), NOW)), NOW, approved);
    expect(unknown[0]).toMatchObject({ channel: 'DIRECT', partnerCode: null, growthPartnerId: null });
    // Its only mark was that code, so it is no "last non-direct" touch (found on the staging walk, 28 Dec 2026).
    expect(unknown.map((r) => r.kind)).toEqual(['FIRST']);
  });

  test('a failed partner lookup costs only the partner link, not the touches', async () => {
    const failing = async () => {
      throw new Error('db down');
    };
    const rows = await touchRowsFromCookie(encodeCookie(nextCookie(null, site('/?gp=GP-1001&utm_campaign=x'), NOW)), NOW, failing);
    expect(rows[0]).toMatchObject({ channel: 'CAMPAIGN', partnerCode: null, growthPartnerId: null });
  });

  test('the rows hold nothing that could make a referral or a payout: only marketing fields', async () => {
    const rows = await touchRowsFromCookie(encodeCookie(nextCookie(null, site('/?gp=GP-1001'), NOW)), NOW, approved);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ['channel', 'growthPartnerId', 'hasGclid', 'kind', 'landingPath', 'partnerCode', 'referrerHost', 'ruleVersion', 'touchedAt', 'utmCampaign', 'utmContent', 'utmMedium', 'utmSource'].sort()
    );
  });
});
