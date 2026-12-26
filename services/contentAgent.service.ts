import { randomUUID } from 'crypto';
import { contentDeskRepository } from '@/repositories/contentDesk.repository';
import { ValidationError } from '@/lib/errors';
import { pickLayout, pickPalette, type Layout } from '@/lib/content/agent/design';
import { checkPlan } from '@/lib/content/agent/rules';
import { brandFor, pickTheme, THEMES, type Theme } from '@/lib/content/agent/topics';
import type { Plan, WriteInput } from '@/lib/content/agent/writer';
import type { SlideContent } from '@/lib/content/agent/render';
import { SHAADI_PHONE, SHAADI_PHONE_DISPLAY } from '@/lib/shaadiContact';

// The daily drafting agent (27 Dec 2026). Once a day (GET /api/cron/content-agent, Vercel Cron) it:
//   1. picks the day's brand (Shaadi Shopping, or Vivah OS on Wednesdays and Saturdays) and a topic it has not used lately;
//   2. asks Claude for one post plan (lib/content/agent/writer.ts) and checks it against the founder's rules
//      (lib/content/agent/rules.ts) — one more try with the problems listed, otherwise it stops and says why;
//   3. draws the slides in a palette and layout different from the last posts and uploads them;
//   4. saves an Instagram and a Facebook DRAFT (one batch) for tomorrow at the suggested time, and notifies the founder.
// It never approves or publishes anything: only the founder does, on /admin/content. When the founder rejects a draft
// with a reason, "Revise" runs steps 2–4 again with that reason and links the new drafts to the rejected one.

export const AGENT_NAME = 'Content agent';
export type AgentBrief = Plan & { themeId: string; pillar: string; palette: string; layoutUsed: Layout; brand: Theme['brand'] };

export type ContentAgentDeps = {
  now: () => Date;
  write: (input: WriteInput) => Promise<Plan>;
  render: (s: SlideContent) => Promise<Buffer[]>;
  upload: (png: Buffer, batchId: string, n: number) => Promise<string>;
  repo: typeof contentDeskRepository;
};

const IST = 5.5 * 3600_000;
const SITE = 'shaadishopping.com';

/** Tomorrow at HH:MM India time (or 19:00 when the plan's time is not usable). */
export function tomorrowAt(now: Date, hhmm: string): Date {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  const h = m ? Math.min(23, Number(m[1])) : 19;
  const min = m ? Math.min(59, Number(m[2])) : 0;
  const india = new Date(now.getTime() + IST);
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + 1, h, min) - IST);
}

function startOfIndiaDay(now: Date): Date {
  const india = new Date(now.getTime() + IST);
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate()) - IST);
}

function textsOf(p: Plan): string[] {
  return [p.hook, p.title, p.sub, p.closingTitle, p.closingBody, p.instagramCaption, p.facebookCaption, ...p.points.flatMap((x) => [x.title, x.body])];
}

export function createContentAgentService(deps: ContentAgentDeps) {
  async function writeChecked(input: WriteInput, names: string[]): Promise<Plan> {
    let plan = await deps.write(input);
    let problems = checkPlan(textsOf(plan), names);
    if (problems.length) {
      plan = await deps.write({ ...input, problems });
      problems = checkPlan(textsOf(plan), names);
    }
    if (problems.length) throw new ValidationError(`The draft still broke the rules after a second try: ${problems.join('; ')}.`);
    if (plan.points.length < 1) throw new ValidationError('The draft came back without any points.');
    return plan;
  }

  /** Draws, uploads and saves one idea as an Instagram + Facebook draft pair. */
  async function saveBatch(theme: Theme, plan: Plan, recent: AgentBrief[], revisionOf: { instagram: string | null; facebook: string | null } | null, scheduledFor: Date) {
    const batchId = randomUUID();
    const seed = Math.floor(deps.now().getTime() / 86_400_000);
    const palette = pickPalette(recent.map((r) => r.palette), seed);
    const layout = pickLayout(plan.layout, recent.map((r) => r.layoutUsed), seed);
    const isVos = theme.brand === 'VIVAH_OS';
    const pngs = await deps.render({
      brand: theme.brand,
      layout,
      palette,
      kicker: plan.kicker,
      title: plan.title,
      highlight: plan.highlight,
      sub: plan.sub,
      points: plan.points.slice(0, layout === 'poster' ? 5 : 7),
      closingTitle: plan.closingTitle,
      closingBody: plan.closingBody,
      ctaLabel: 'WhatsApp us',
      ctaLine: SHAADI_PHONE_DISPLAY,
      site: isVos ? `${SITE}/vivah-os` : SITE,
    });
    const imageUrls: string[] = [];
    for (let i = 0; i < pngs.length && i < 10; i++) imageUrls.push(await deps.upload(pngs[i], batchId, i + 1));
    const brief: AgentBrief = { ...plan, themeId: theme.id, pillar: theme.pillar, palette: palette.name, layoutUsed: layout, brand: theme.brand };
    const tags = plan.hashtags.map((h) => `#${h.replace(/^#/, '').replace(/\s+/g, '')}`).slice(0, 12).join(' ');
    const wa = `wa.me/${SHAADI_PHONE.replace(/\D/g, '')}`;
    // the brief (objective, audience, Reel idea…) shows on the card under "Why this post"; the note only says what could be added
    const note = plan.photoIdea ? `Optional photo to add: ${plan.photoIdea}`.slice(0, 500) : null;
    await deps.repo.createItems([
      { channel: 'INSTAGRAM', caption: `${plan.instagramCaption.trim()}\n\n${tags}`.slice(0, 2200), imageUrls, scheduledFor, note, createdBy: AGENT_NAME, brand: theme.brand, brief, batchId, revisionOfId: revisionOf?.instagram ?? null },
      { channel: 'FACEBOOK', caption: `${plan.facebookCaption.trim()}\n\nWhatsApp: ${wa}`.slice(0, 5000), imageUrls, scheduledFor, note, createdBy: AGENT_NAME, brand: theme.brand, brief, batchId, revisionOfId: revisionOf?.facebook ?? null },
    ]);
    return { batchId, title: plan.title, images: imageUrls.length };
  }

  async function recentBriefs(): Promise<AgentBrief[]> {
    return (await deps.repo.recentAgentItems(AGENT_NAME, 20)).map((r) => r.brief as AgentBrief).filter((b) => b && typeof b === 'object');
  }

  return {
    /** The daily run. Skips when today's drafts already exist (so a repeated trigger does not double up). */
    async runDaily(): Promise<{ created: boolean; reason?: string; title?: string; brand?: string }> {
      const now = deps.now();
      if ((await deps.repo.createdSince(AGENT_NAME, startOfIndiaDay(now))) > 0) return { created: false, reason: 'Today’s drafts are already on the desk.' };
      const recent = await recentBriefs();
      const theme = pickTheme(brandFor(new Date(now.getTime() + 86_400_000)), recent.map((r) => r.themeId), Math.floor(now.getTime() / 86_400_000));
      const names = await deps.repo.listedNames();
      const plan = await writeChecked({ theme, recentTitles: recent.map((r) => r.title) }, names);
      const r = await saveBatch(theme, plan, recent, null, tomorrowAt(now, plan.bestTimeIndia));
      await deps.repo.notify(await deps.repo.founderIds(), 'new drafts to review', `“${r.title}” for Instagram and Facebook (${theme.brand === 'VIVAH_OS' ? 'Vivah OS' : 'Shaadi Shopping'}). Open Content to check and approve.`);
      return { created: true, title: r.title, brand: theme.brand };
    },

    /** A new version of a rejected draft (and its pair), written with the founder's reason. */
    async revise(itemId: string): Promise<{ title: string }> {
      const item = await deps.repo.findItem(itemId);
      if (!item || item.status !== 'REJECTED') throw new ValidationError('Reject the draft with a reason first.');
      if (item.createdBy !== AGENT_NAME || !item.brief) throw new ValidationError('Only the agent’s own drafts can be revised by the agent. Edit this one yourself.');
      const brief = item.brief as AgentBrief;
      const theme = THEMES.find((t) => t.id === brief.themeId) ?? { id: brief.themeId, brand: brief.brand, audience: brief.audience, pillar: brief.pillar, idea: brief.title };
      const pair = item.batchId ? await deps.repo.batchItems(item.batchId) : [item];
      const names = await deps.repo.listedNames();
      const recent = await recentBriefs();
      const { themeId: _t, pillar: _p, palette: _c, layoutUsed: _l, brand: _b, ...previous } = brief;
      const plan = await writeChecked({ theme, recentTitles: recent.map((r) => r.title), feedback: { reason: item.rejectReason || 'Not good enough', previous } }, names);
      const when = item.scheduledFor && item.scheduledFor.getTime() > deps.now().getTime() + 3600_000 ? item.scheduledFor : tomorrowAt(deps.now(), plan.bestTimeIndia);
      const r = await saveBatch(theme, plan, recent, { instagram: pair.find((p) => p.channel === 'INSTAGRAM')?.id ?? null, facebook: pair.find((p) => p.channel === 'FACEBOOK')?.id ?? null }, when);
      // the other half of a rejected pair is replaced too, so it cannot be approved by mistake
      for (const p of pair) if (p.id !== item.id && (p.status === 'DRAFT' || p.status === 'FAILED')) await deps.repo.updateIf(p.id, ['DRAFT', 'FAILED'], { status: 'REJECTED', rejectReason: item.rejectReason, rejectedAt: deps.now() });
      return { title: r.title };
    },
  };
}

export async function contentAgentService() {
  // loaded on demand: the writer pulls in the Claude SDK and the renderer pulls in next/og
  const [{ writePlan }, { renderSlides }, { uploadSlide }] = await Promise.all([import('@/lib/content/agent/writer'), import('@/lib/content/agent/render'), import('@/lib/content/agent/upload')]);
  return createContentAgentService({ now: () => new Date(), write: (i) => writePlan(i), render: renderSlides, upload: uploadSlide, repo: contentDeskRepository });
}
