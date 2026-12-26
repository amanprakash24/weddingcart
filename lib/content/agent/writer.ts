import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { LAYOUTS } from './design';
import type { Theme } from './topics';

// The drafting agent's writer (27 Dec 2026): one Claude call returns one post plan as structured JSON — slide text,
// an Instagram and a Facebook caption, hashtags, CTA, audience, objective, best time, a Reel script and a photo idea.
// The site draws the slides itself (render.tsx); this only writes. Server only; needs ANTHROPIC_API_KEY.

export const PlanSchema = z.object({
  objective: z.string().describe('What this post is for, in one line (e.g. "saves and shares from families booking a venue")'),
  audience: z.string(),
  hook: z.string().describe('The opening line people see first'),
  layout: z.enum(LAYOUTS).describe('checklist / myth_fact / tips = carousel; poster = one image with up to 5 short points; quote = one image, one strong line'),
  kicker: z.string().describe('2-4 words above the title, e.g. "Save this", "For venue owners"'),
  title: z.string().describe('The cover headline, at most 12 words'),
  highlight: z.string().describe('A word or short phrase copied exactly from the title to colour, or ""'),
  sub: z.string().describe('One plain sentence under the title'),
  points: z.array(z.object({ title: z.string().describe('At most 10 words'), body: z.string().describe('1-2 short sentences, at most 30 words') })).describe('3 to 7 points; for myth_fact, title = the myth and body = the fact'),
  closingTitle: z.string().describe('The last slide headline, at most 10 words'),
  closingBody: z.string().describe('One or two sentences inviting them to message us'),
  instagramCaption: z.string().describe('Instagram caption without hashtags, 60-150 words, line breaks allowed'),
  facebookCaption: z.string().describe('Facebook caption, written for Facebook (a little longer and more conversational than Instagram), no hashtag block'),
  hashtags: z.array(z.string()).describe('8 to 12 hashtags without the # sign, mixing local (Patna, Bihar) and topic tags'),
  bestTimeIndia: z.string().describe('HH:MM in India time, 24-hour, when this audience is most likely online'),
  photoIdea: z.string().describe('If a real or AI photo would make this post stronger: a short description of the photo to add (AI people allowed, never shown as real customers); otherwise ""'),
  reelScript: z.string().describe('A 20-30 second Reel script with shots and on-screen text the founder can film; "" if this idea does not suit a Reel'),
});
export type Plan = z.infer<typeof PlanSchema>;

const SYSTEM = `You write social media posts for one shared Instagram + Facebook presence of two related brands in Patna, Bihar.

Shaadi Shopping (shaadishopping.com): plans weddings and events around the family's guests, budget and preferences. It is emotion-first and personal. Never call it a "marketplace", a "platform for vendors" or "one-stop shop". Audience: couples and families in Patna and Bihar.
Vivah OS (shaadishopping.com/vivah-os): the operating system for celebrations, used by wedding venues and vendors to run enquiries, quotations, bookings, calendars, payments and their team (Venue OS, Vendor OS), and by families through Client OS. Audience: venue owners, managers, photographers, decorators, caterers and other wedding businesses.

The call to action is always WhatsApp +91 76460 28228 or the website. Never name any venue or vendor. Never give prices, rates or amounts. Never invent testimonials, customer quotes, numbers of weddings or clients, statistics, awards, partnerships or product features. If you are unsure a Vivah OS feature exists, describe the problem it solves in general words instead.

Write like a planner from Patna talking to a family, or like a venue owner talking to another owner: short plain sentences, specific local details (tilak, haldi, matkor, baraat timing, winter dates, power cuts, parking on a busy road), warm but practical. Roman-script Hinglish is welcome for a phrase or two; no Devanagari. Avoid words that sound machine-written: elevate, unlock, seamless, curated, journey, embark, game-changer, next level, look no further, dream wedding awaits, tapestry, delve. At most one long dash in the whole post and at most three emojis. Give genuinely useful, specific advice someone would save or send to their family.`;

export type WriteInput = {
  theme: Theme;
  recentTitles: string[];
  /** the founder's reason when this is a revision of a rejected draft */
  feedback?: { reason: string; previous: Plan | null };
  /** problems our own check found in the last attempt */
  problems?: string[];
};

function userPrompt(i: WriteInput): string {
  const lines = [
    `Brand: ${i.theme.brand === 'VIVAH_OS' ? 'Vivah OS' : 'Shaadi Shopping'}`,
    `Audience: ${i.theme.audience}`,
    `Content pillar: ${i.theme.pillar}`,
    `Idea: ${i.theme.idea}`,
    i.recentTitles.length ? `Recent post titles (do not repeat them or their angle):\n- ${i.recentTitles.slice(0, 15).join('\n- ')}` : '',
  ];
  if (i.feedback) {
    lines.push(`The founder rejected the previous draft. Their reason: "${i.feedback.reason}". Write a new version that fixes this.`);
    if (i.feedback.previous) lines.push(`The rejected draft was:\n${JSON.stringify(i.feedback.previous)}`);
  }
  if (i.problems?.length) lines.push(`Your last attempt broke these rules; fix every one: ${i.problems.join('; ')}.`);
  lines.push('Write one post plan.');
  return lines.filter(Boolean).join('\n\n');
}

export class WriterError extends Error {}

/** One post plan from Claude. Throws WriterError when no usable plan came back. */
export async function writePlan(input: WriteInput, client = new Anthropic()): Promise<Plan> {
  const res = await client.beta.messages.parse({
    model: 'claude-opus-5-6',
    max_tokens: 16000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: betaZodOutputFormat(PlanSchema) },
    // if Claude declines, the API tries a fallback model inside the same call
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: userPrompt(input) }],
  });
  if (res.stop_reason !== 'end_turn' || !res.parsed_output) throw new WriterError(`No usable draft from the writer (${res.stop_reason ?? 'no reply'}).`);
  return res.parsed_output;
}
