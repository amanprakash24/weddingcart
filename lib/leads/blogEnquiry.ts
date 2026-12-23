// What the enquiry form on a blog post asks (23 Dec 2026): a reader of a venue guide is looking for a venue, a reader of the budget
// guide wants a price, and so on — the heading and the service written into the CRM follow the post, so the team knows why they asked.
export interface BlogEnquiry {
  heading: string;
  cta: string; // the short button near the top of the post
  service: string; // written into the consultation with the page it came from
  eventType: 'wedding' | 'engagement' | 'birthday' | 'anniversary' | 'corporate' | 'other';
}

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

export function blogEnquiry(slug: string, category: string | null | undefined): BlogEnquiry {
  const t = `${slug} ${category ?? ''}`.toLowerCase();
  if (has(t, 'engagement', 'ring-ceremony')) return { heading: 'Planning an engagement? Get venue options free', cta: 'Get engagement venue options', service: 'Engagement venue / planning (blog)', eventType: 'engagement' };
  if (has(t, 'birthday', 'party')) return { heading: 'Planning a party? Get hall options free', cta: 'Get party hall options', service: 'Party / event venue (blog)', eventType: 'birthday' };
  if (has(t, 'banquet', 'venue', 'hall', 'lawn', 'resort', 'marriage-hall')) return { heading: 'Find a hall that fits your date and budget — free', cta: 'Check venue prices & dates', service: 'Wedding venue (blog)', eventType: 'wedding' };
  if (has(t, 'cost', 'budget', 'price', 'package')) return { heading: 'Get a price for your wedding — free call', cta: 'Get your wedding price', service: 'Wedding package / budget (blog)', eventType: 'wedding' };
  if (has(t, 'photo', 'shoot')) return { heading: 'Book a photographer for your date — free options', cta: 'Get photographer options', service: 'Photography (blog)', eventType: 'wedding' };
  if (has(t, 'band', 'dj', 'baraat')) return { heading: 'Book a band or DJ for your date — free options', cta: 'Get band & DJ options', service: 'Band / DJ (blog)', eventType: 'wedding' };
  if (has(t, 'decor', 'mandap')) return { heading: 'Get decor ideas and a price for your date — free', cta: 'Get decor options', service: 'Decor (blog)', eventType: 'wedding' };
  if (has(t, 'court-marriage', 'registration')) return { heading: 'Planning a small wedding or reception? Ask us free', cta: 'Ask a Wedding Expert', service: 'Small wedding / reception (blog)', eventType: 'wedding' };
  return { heading: 'Planning a wedding or event? Talk to a Wedding Expert free', cta: 'Get free planning help', service: 'Wedding / event planning (blog)', eventType: 'wedding' };
}
