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

// Where a reader of the post goes next (23 Dec 2026): links into the pages that turn a reader into an enquiry, by what the post
// is about. Also tells Google these are the pages that matter for the topic (the banquet halls page ranked far below the blog).
export interface BlogNextLink {
  name: string;
  href: string;
}

const VENUE_POSTS: { in: string; link: BlogNextLink }[] = [
  { in: 'imperial-garden', link: { name: 'Imperial Garden, Patna — price & photos', href: '/venues/venue-imperial-garden-1796790886820' } },
  { in: 'touch-of-cozy', link: { name: 'Touch of Cozy, Patna — price & photos', href: '/venues/touch-of-cozy-patna' } },
  { in: 'ashiyana-resort', link: { name: 'Ashiyana Resort, Patna — price & photos', href: '/venues/ashiyana-resort-rukanpura' } },
];

export function blogNextLinks(slug: string, category: string | null | undefined): BlogNextLink[] {
  const t = `${slug} ${category ?? ''}`.toLowerCase();
  const halls = { name: 'Banquet halls in Patna — prices & photos', href: '/cities/patna/venue' };
  const planning = { name: 'Wedding planning in Patna', href: '/wedding-planner-patna' };
  const packages = { name: 'Wedding planning packages in Patna', href: '/wedding-planning-packages-patna' };
  const events = { name: 'Event planning in Patna', href: '/event-planner-patna' };
  // A post about one venue links to that venue's own page first (an old address forwards to its current one).
  const own = VENUE_POSTS.find((v) => slug.includes(v.in));
  if (own) return [own.link, halls, packages];
  if (has(t, 'engagement', 'ring-ceremony', 'birthday', 'party')) return [events, { name: 'Party & event halls in Patna', href: '/event-venues-patna' }, halls];
  if (has(t, 'banquet', 'venue', 'hall', 'resort', 'marriage-hall')) return [halls, { name: 'Lawn wedding venues in Patna', href: '/venues/patna/lawn-wedding-venues' }, packages];
  if (has(t, 'lawn', 'garden', 'outdoor')) return [{ name: 'Lawn wedding venues in Patna', href: '/venues/patna/lawn-wedding-venues' }, halls, packages];
  if (has(t, 'cost', 'budget', 'price', 'package')) return [packages, halls, planning];
  if (has(t, 'photo', 'shoot')) return [{ name: 'Wedding photographers in Patna', href: '/cities/patna/photo-video' }, packages, planning];
  if (has(t, 'band', 'dj', 'baraat')) return [{ name: 'Bands in Patna', href: '/cities/patna/band' }, { name: 'DJs in Patna', href: '/cities/patna/dj' }, packages];
  if (has(t, 'decor', 'mandap')) return [{ name: 'Wedding decorators in Patna', href: '/cities/patna/decorator' }, packages, halls];
  if (has(t, 'destination', 'bodh-gaya', 'rajgir')) return [{ name: 'Destination weddings in Bihar', href: '/destination-wedding-bihar' }, planning, halls];
  return [planning, halls, packages];
}
