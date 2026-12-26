import { describe, expect, test } from 'bun:test';
import { AGENT_NAME, createContentAgentService, tomorrowAt, type ContentAgentDeps } from './contentAgent.service';
import type { Plan } from '@/lib/content/agent/writer';
import type { SlideContent } from '@/lib/content/agent/render';
import type { ContentItemWithBlog } from '@/repositories/contentDesk.repository';

const NOW = new Date('2026-12-27T01:00:00Z'); // Sunday 06:30 India time; tomorrow = Monday (a Shaadi Shopping day)

function plan(over: Partial<Plan> = {}): Plan {
  return {
    objective: 'Saves from families booking a venue', audience: 'Families booking a venue', hook: 'Before you pay the advance, ask these.',
    layout: 'checklist', kicker: 'Save this', title: 'Seven questions before you book a lawn', highlight: 'questions', sub: 'Ask them on the visit, not after.',
    points: [{ title: 'Dining space', body: 'Ask how many sit at one time.' }, { title: 'Power backup', body: 'Ask how long the generator runs.' }, { title: 'Parking', body: 'Ask where the baraat cars wait.' }],
    closingTitle: 'Want a shortlist?', closingBody: 'Send your date and guest count.', instagramCaption: 'Save this before your venue visit.', facebookCaption: 'Planning a venue visit this week? Here is what to ask.',
    hashtags: ['PatnaWedding', '#BiharShaadi'], bestTimeIndia: '19:30', photoIdea: '', reelScript: '', ...over,
  };
}

function setup(write: ContentAgentDeps['write']) {
  const items = new Map<string, ContentItemWithBlog>();
  const notes: { ids: string[]; title: string; body: string }[] = [];
  const rendered: SlideContent[] = [];
  let n = 0;
  const repo = {
    async recentAgentItems() { return [...items.values()].filter((i) => i.channel === 'INSTAGRAM').map((i) => ({ brief: i.brief, createdAt: i.createdAt, batchId: i.batchId })).reverse(); },
    async createdSince(_by: string, since: Date) { return [...items.values()].filter((i) => i.createdAt >= since && !i.revisionOfId).length; },
    async batchItems(batchId: string) { return [...items.values()].filter((i) => i.batchId === batchId); },
    async listedNames() { return ['Royal Orchid Banquet', 'Studio Click Patna']; },
    async founderIds() { return ['founder-1']; },
    async notify(ids: string[], title: string, body: string) { notes.push({ ids, title, body }); },
    async findItem(id: string) { return items.get(id) ?? null; },
    async createItems(rows: Record<string, unknown>[]) {
      for (const r of rows) { const id = `i${++n}`; items.set(id, { id, status: 'DRAFT', createdAt: NOW, blog: null, rejectReason: null, ...r } as unknown as ContentItemWithBlog); }
      return rows.length;
    },
    async updateIf(id: string, from: string[], data: Record<string, unknown>) {
      const i = items.get(id); if (!i || !from.includes(i.status)) return false; items.set(id, { ...i, ...data } as ContentItemWithBlog); return true;
    },
  };
  const svc = createContentAgentService({
    now: () => NOW, write,
    render: async (s) => { rendered.push(s); return s.layout === 'poster' || s.layout === 'quote' ? [Buffer.from('a')] : [Buffer.from('c'), ...s.points.map(() => Buffer.from('p')), Buffer.from('e')]; },
    upload: async (_b, batch, k) => `https://res.cloudinary.com/x/image/upload/agent/${batch}-${k}.png`,
    repo: repo as unknown as ContentAgentDeps['repo'],
  });
  return { svc, items, notes, rendered };
}

describe('tomorrowAt', () => {
  test('the next India day at the given time', () => {
    expect(tomorrowAt(NOW, '19:30').toISOString()).toBe('2026-12-28T14:00:00.000Z');
    expect(tomorrowAt(NOW, 'evening').toISOString()).toBe('2026-12-28T13:30:00.000Z'); // 19:00 when unusable
  });
});

describe('daily run', () => {
  test('saves an Instagram + Facebook DRAFT pair, never approved, and tells the founder', async () => {
    const t = setup(async () => plan());
    const r = await t.svc.runDaily();
    expect(r.created).toBe(true);
    const rows = [...t.items.values()];
    expect(rows.map((i) => i.channel).sort()).toEqual(['FACEBOOK', 'INSTAGRAM']);
    expect(rows.every((i) => i.status === 'DRAFT' && i.createdBy === AGENT_NAME && i.brand === 'SHAADI_SHOPPING')).toBe(true);
    expect(rows[0].batchId).toBe(rows[1].batchId);
    expect(rows[0].imageUrls).toHaveLength(5); // cover + 3 points + closing
    expect(rows.find((i) => i.channel === 'INSTAGRAM')!.caption).toContain('#PatnaWedding #BiharShaadi');
    expect(rows.find((i) => i.channel === 'FACEBOOK')!.caption).toContain('wa.me/917646028228');
    expect(rows[0].scheduledFor!.toISOString()).toBe('2026-12-28T14:00:00.000Z');
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0].ids).toEqual(['founder-1']);
    expect(t.rendered[0].ctaLine).toBe('+91 76460 28228');
  });

  test('a second trigger the same day does not double up', async () => {
    const t = setup(async () => plan());
    await t.svc.runDaily();
    expect((await t.svc.runDaily()).created).toBe(false);
    expect(t.items.size).toBe(2);
  });

  test('a draft that breaks the rules is rewritten once with the problems listed', async () => {
    const calls: unknown[] = [];
    const t = setup(async (i) => { calls.push(i.problems); return calls.length === 1 ? plan({ instagramCaption: 'Book Royal Orchid Banquet at ₹800 per plate!' }) : plan(); });
    await t.svc.runDaily();
    expect(calls).toHaveLength(2);
    expect((calls[1] as string[]).join(' ')).toContain('Royal Orchid Banquet');
    expect((calls[1] as string[]).join(' ')).toContain('price');
    expect(t.items.size).toBe(2);
  });

  test('stops (saves nothing) when the second try still breaks the rules', async () => {
    const t = setup(async () => plan({ title: 'The best marketplace for weddings' }));
    await expect(t.svc.runDaily()).rejects.toThrow(/marketplace/);
    expect(t.items.size).toBe(0);
    expect(t.notes).toHaveLength(0);
  });

  test('colours change from one day to the next', async () => {
    const t = setup(async () => plan());
    await t.svc.runDaily();
    const first = t.rendered[0].palette.name;
    // pretend a day passed: drafts made "yesterday"
    for (const [id, i] of t.items) t.items.set(id, { ...i, createdAt: new Date(NOW.getTime() - 86_400_000) });
    await t.svc.runDaily();
    expect(t.rendered[1].palette.name).not.toBe(first);
  });
});

describe('revise', () => {
  test('only a rejected agent draft; writes a new version with the reason and retires its pair', async () => {
    const seen: (string | undefined)[] = [];
    const t = setup(async (i) => { seen.push(i.feedback?.reason); return plan({ title: seen.length > 1 ? 'Shorter: five venue questions' : 'Seven questions before you book a lawn' }); });
    await t.svc.runDaily();
    const ig = [...t.items.values()].find((i) => i.channel === 'INSTAGRAM')!;
    await expect(t.svc.revise(ig.id)).rejects.toThrow(/Reject/);
    t.items.set(ig.id, { ...ig, status: 'REJECTED', rejectReason: 'Too long, make it five points' });
    const r = await t.svc.revise(ig.id);
    expect(r.title).toBe('Shorter: five venue questions');
    expect(seen[1]).toBe('Too long, make it five points');
    const all = [...t.items.values()];
    expect(all.filter((i) => i.status === 'DRAFT')).toHaveLength(2);
    expect(all.filter((i) => i.status === 'REJECTED')).toHaveLength(2); // the Facebook half too
    expect(all.find((i) => i.status === 'DRAFT' && i.channel === 'INSTAGRAM')!.revisionOfId).toBe(ig.id);
  });

  test('a draft the founder wrote is not revised by the agent', async () => {
    const t = setup(async () => plan());
    t.items.set('mine', { id: 'mine', status: 'REJECTED', createdBy: 'Founder', brief: null, channel: 'INSTAGRAM' } as unknown as ContentItemWithBlog);
    await expect(t.svc.revise('mine')).rejects.toThrow(/Edit this one yourself/);
  });
});
