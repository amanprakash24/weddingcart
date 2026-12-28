/// <reference types="bun-types" />
import { describe, test, expect } from 'bun:test';
import { isProposalPath } from './proposalPath';

describe('isProposalPath', () => {
  test('matches the proposal pages only', () => {
    expect(isProposalPath('/proposal')).toBe(true);
    expect(isProposalPath(`/proposal/${'x'.repeat(43)}`)).toBe(true);
    expect(isProposalPath(`/quotation/${'x'.repeat(43)}`)).toBe(true); // same secret page, CRM address (20 Nov 2026)
    expect(isProposalPath('/quotations-guide')).toBe(false);
    for (const p of ['/', '/proposals', '/proposal-ideas', '/venues/patna', '/admin', null, undefined]) expect(isProposalPath(p)).toBe(false);
  });
});

describe('isCouplePromptPath', () => {
  test('the consultation popup opens on the homepage only', async () => {
    const { isCouplePromptPath } = await import('./proposalPath');
    expect(isCouplePromptPath('/')).toBe(true);
    for (const p of ['/review', '/vendor-onboarding', '/venues/patna', '/vendors', '/vendors/swayamvar-hall-patna', '/plan', '/cities/patna/venue', '/blog']) expect(isCouplePromptPath(p)).toBe(false);
    for (const p of ['/admin', '/admin/crm', '/vendor', '/vendor/enquiries', '/vendor/login', '/workspace', `/proposal/${'x'.repeat(43)}`, '/growth-partner', '/vendor-onboarding', null, undefined]) expect(isCouplePromptPath(p)).toBe(false);
  });
});

describe('isVendorOsPath', () => {
  test('Vendor OS only — never the public vendor pages or onboarding', async () => {
    const { isVendorOsPath } = await import('./proposalPath');
    for (const p of ['/vendor', '/vendor/enquiries', '/vendor/proposals/q1', '/vendor/login', '/my-wedding', '/customer/login', '/enquire/touch-of-cozy']) expect(isVendorOsPath(p)).toBe(true);
    for (const p of ['/vendors', '/vendors/swayamvar-hall-patna', '/vendor-onboarding', '/', null, undefined]) expect(isVendorOsPath(p)).toBe(false);
  });
});

describe('isPrivateLinkPath (Google Analytics never sees these, 28 Dec 2026)', () => {
  const token = 'x'.repeat(43);
  test('guest RSVP invitations: every variant', async () => {
    const { isPrivateLinkPath } = await import('./proposalPath');
    for (const p of ['/rsvp', '/rsvp/', `/rsvp/${token}`, `/rsvp/${token}/`, `/RSVP/${token}`, `/Rsvp/${token}`, `/rsvp/${token}/anything`]) expect(isPrivateLinkPath(p)).toBe(true);
  });
  test('the private links already excluded before stay excluded', async () => {
    const { isPrivateLinkPath, isProposalPath } = await import('./proposalPath');
    for (const p of ['/proposal', `/proposal/${token}`, '/quotation', `/quotation/${token}`, `/vendor-quote/${token}`]) {
      expect(isProposalPath(p)).toBe(true);
      expect(isPrivateLinkPath(p)).toBe(true);
    }
  });
  test("a venue or vendor's resume link is private; the public registration form is not", async () => {
    const { isPrivateLinkPath } = await import('./proposalPath');
    for (const p of [`/vendor-registration/resume/${token}`, `/vendor-registration/resume/${token}/`, `/Vendor-Registration/Resume/${token}`, '/vendor-registration/resume', '/vendor-registration/resume/']) expect(isPrivateLinkPath(p)).toBe(true);
    for (const p of ['/vendor-registration', '/vendor-registration/', '/vendor-registration/resumes', '/vendor-onboarding']) expect(isPrivateLinkPath(p)).toBe(false);
  });

  test('ordinary public pages are not private', async () => {
    const { isPrivateLinkPath } = await import('./proposalPath');
    for (const p of ['/', '/rsvps', '/rsvp-ideas', '/blog/rsvp-etiquette', '/venues/patna', '/plan', '/privacy', '/proposals', '/quotations-guide', '/vendor-quote', '/my-wedding', '/growth-partner', null, undefined, '']) expect(isPrivateLinkPath(p)).toBe(false);
  });
  test('isProposalPath itself is unchanged (it also hides the navbar, footer and cart, which RSVP pages keep)', async () => {
    const { isProposalPath } = await import('./proposalPath');
    expect(isProposalPath(`/rsvp/${token}`)).toBe(false);
  });
});
