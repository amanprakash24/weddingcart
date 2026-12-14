// The service pages that bring in families searching for a service rather than a venue name (14 Dec 2026):
// wedding planning, destination weddings, lawn (open-ground) weddings, and venues for birthdays and other events.
// Text is general guidance only: no invented prices, counts, reviews or venue names. Real listings are shown
// by the page itself, from the database. Brand voice: Shaadi Shopping plans the event around the family's
// guests, budget and wishes; it is never called a "marketplace".

export type LandingFaq = { q: string; a: string };
export type LandingLink = { name: string; href: string; desc: string };

export type LandingPage = {
  path: string;
  title: string; // <title>, kept under ~60 characters
  description: string;
  keywords: string[];
  breadcrumb: string;
  badge: string;
  h1: string;
  tagline: string;
  service: string; // what the family is asking for, written into the consultation
  eventType: string; // the form's first choice
  city: string;
  placeLabel: string;
  formHeading: string;
  whatWeDoTitle: string;
  whatWeDo: { title: string; text: string }[];
  body: string[];
  faqs: LandingFaq[];
  related: LandingLink[];
  whatsappMessage: string;
};

const PLANNER: LandingPage = {
  path: '/wedding-planner-patna',
  title: 'Wedding Planner in Patna — Full Planning & Coordination',
  description:
    'Wedding and event planning in Patna by the Shaadi Shopping team: venue, catering, decor, photography, DJ and the day itself, planned around your guests and budget. Free first call.',
  keywords: ['wedding planner in patna', 'wedding planner patna', 'event planner patna', 'wedding management patna', 'wedding organiser patna', 'shaadi planner patna'],
  breadcrumb: 'Wedding planner in Patna',
  badge: 'Planning & coordination',
  h1: 'Wedding Planner in Patna',
  tagline: 'One team for the venue, the food, the decor and the day itself — planned around your guests, your budget and your family’s way of doing things.',
  service: 'Wedding / event planning',
  eventType: 'wedding',
  city: 'Patna',
  placeLabel: 'Area or venue you have in mind (optional)',
  formHeading: 'Tell us about the wedding — free planning call',
  whatWeDoTitle: 'What we take off your hands',
  whatWeDo: [
    { title: 'Venue shortlist and visits', text: 'Halls, lawns and hotels that fit your date, guest count and budget, with the real per-plate and rental terms in writing.' },
    { title: 'One quotation, every service', text: 'Venue, catering, decor, photography, DJ or band, mehndi and more — on one quotation you can read line by line.' },
    { title: 'Every function, one timeline', text: 'Tilak, haldi, mehndi, sangeet, baraat, wedding and reception: who does what, when, and where.' },
    { title: 'Your family’s own link', text: 'Track payments, functions, guests and the to-do list from one private link, on your phone.' },
    { title: 'Vendors briefed and confirmed', text: 'Each vendor gets a written work order with the date, place and what was agreed, so nothing depends on memory.' },
    { title: 'On the day', text: 'Our coordinator keeps the timeline moving so the family can be with the guests.' },
  ],
  body: [
    'A wedding in Patna usually means several functions across two or three days, a large guest list and many people to coordinate. Most families end up making dozens of calls — to the hall, the caterer, the decorator, the photographer — and keeping the details in their head. Planning with Shaadi Shopping puts all of it in one place, with one team answerable for it.',
    'We start with a free call: your date, roughly how many guests, which functions, and the budget you are comfortable with. From that we suggest venues and services that actually fit, share a clear quotation, and only confirm what you approve. You can take the whole plan, or only the parts you need — just the venue and catering, for example.',
    'We also plan engagements, birthdays, anniversaries, griha pravesh, janeu and corporate events in the same way.',
  ],
  faqs: [
    { q: 'Do I have to take every service through you?', a: 'No. You can ask us only for the venue, only for catering and decor, or for the full plan. The quotation lists each service separately, so you see exactly what you are choosing.' },
    { q: 'Is the first call free?', a: 'Yes. Tell us the date, guest count and budget; we suggest options and a plan. You decide afterwards whether to go ahead.' },
    { q: 'Can you plan a wedding outside Patna?', a: 'Yes — we plan weddings in other parts of Bihar and nearby destinations too. See our destination wedding page, or tell us the place in the form.' },
    { q: 'How do we pay?', a: 'You pay against a written quotation and invoice. Your family’s private link shows what has been paid and what is due, so there is no confusion later.' },
    { q: 'Do you handle events other than weddings?', a: 'Yes: engagements, birthdays, anniversaries, griha pravesh, janeu and corporate events are planned the same way.' },
  ],
  related: [
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
    { name: 'Destination weddings', href: '/destination-wedding-bihar', desc: 'Bodh Gaya, Rajgir and other places within reach of Patna.' },
    { name: 'Lawn weddings in Patna', href: '/venues/patna/lawn-wedding-venues', desc: 'Open-air weddings on a lawn or ground.' },
  ],
  whatsappMessage: 'Hi, I would like help planning a wedding in Patna.',
};

const DESTINATION: LandingPage = {
  path: '/destination-wedding-bihar',
  title: 'Destination Wedding in Bihar — Bodh Gaya, Rajgir & More',
  description:
    'Plan a destination wedding in Bihar or nearby — Bodh Gaya, Rajgir, Vaishali and beyond. Venue, stay, travel, catering and decor planned by the Shaadi Shopping team. Free first call.',
  keywords: ['destination wedding bihar', 'destination wedding bodh gaya', 'destination wedding rajgir', 'destination wedding near patna', 'wedding resort bihar', 'destination wedding planner bihar'],
  breadcrumb: 'Destination weddings',
  badge: 'Destination weddings',
  h1: 'Destination Weddings in Bihar & Nearby',
  tagline: 'A wedding away from home, without the stress of arranging it from far away: venue, rooms, travel and every function planned by one team.',
  service: 'Destination wedding',
  eventType: 'wedding',
  city: 'Patna',
  placeLabel: 'Where would you like it? (e.g. Bodh Gaya, Rajgir)',
  formHeading: 'Tell us your dream place — free planning call',
  whatWeDoTitle: 'What a destination wedding needs, handled',
  whatWeDo: [
    { title: 'The place and the venue', text: 'Resorts, hotels and lawns that can host your functions and your guest count on your dates.' },
    { title: 'Rooms for the guests', text: 'Room blocks close to the venue, and who stays where.' },
    { title: 'Travel and arrivals', text: 'Pick-ups from the station or airport, and transport between the stay and the venue.' },
    { title: 'Local vendors, briefed', text: 'Catering, decor, photography and music arranged and confirmed in writing before you travel.' },
    { title: 'Every function, one plan', text: 'A timeline for each day, shared with the family on one private link.' },
    { title: 'A coordinator there', text: 'Someone from our team on the ground, so the family is not managing it from the mandap.' },
  ],
  body: [
    'More families from Bihar now want a wedding that feels like an occasion for the guests too — a couple of days somewhere special, rather than one evening in the city. Places within reach of Patna, such as Bodh Gaya, Rajgir and Vaishali, have hotels and resorts that host weddings, and many families also look at destinations a short flight or train journey away.',
    'The hard part of a destination wedding is arranging it from far away: checking the venue, holding enough rooms, getting everyone there, and trusting vendors you have never met. We plan it as one project — the venue, rooms, travel, catering, decor and the functions — and give the family one written plan and one point of contact.',
    'Tell us the place you have in mind (or ask us to suggest one), your dates, the guest count and your budget. We come back with options that fit, before you commit to anything.',
  ],
  faqs: [
    { q: 'Which places can you plan a destination wedding in?', a: 'Places within reach of Patna such as Bodh Gaya, Rajgir and Vaishali, and other destinations on request. Tell us where you would like it and we check what is possible for your dates and guest count.' },
    { q: 'Is a destination wedding much more expensive?', a: 'Not always. A smaller guest list over two days can cost about the same as a large single-evening wedding in the city. We share a full quotation so you can compare before deciding.' },
    { q: 'Do you arrange rooms and travel for guests?', a: 'Yes. We can hold rooms near the venue and arrange pick-ups and local transport, and keep the list of who stays where.' },
    { q: 'How early should we start?', a: 'As early as you can — popular wedding dates fill up first, and rooms are the hardest part. Even if the date is not fixed, a first call helps you see what is possible.' },
  ],
  related: [
    { name: 'Wedding planner in Patna', href: '/wedding-planner-patna', desc: 'Full planning and coordination for weddings in the city.' },
    { name: 'Lawn weddings in Patna', href: '/venues/patna/lawn-wedding-venues', desc: 'Open-air weddings closer to home.' },
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
  ],
  whatsappMessage: 'Hi, we are planning a destination wedding. Please help.',
};

const LAWNS: LandingPage = {
  path: '/venues/patna/lawn-wedding-venues',
  title: 'Lawn & Open-Air Wedding Venues in Patna',
  description:
    'Looking for a lawn, garden or open ground for a wedding in Patna? Shaadi Shopping helps you find one that fits your guests and budget, with tent, lighting, catering and decor planned. Free call back.',
  keywords: ['lawn for wedding in patna', 'marriage lawn patna', 'wedding lawn patna', 'open ground wedding patna', 'garden wedding venue patna', 'outdoor wedding venue patna', 'field wedding patna'],
  breadcrumb: 'Lawn wedding venues',
  badge: 'Lawns & open grounds',
  h1: 'Lawn & Open-Air Wedding Venues in Patna',
  tagline: 'Big baraats, open skies and room for everyone — a lawn or open ground, with the tent, lighting, food and decor planned around it.',
  service: 'Lawn / open-ground wedding venue',
  eventType: 'wedding',
  city: 'Patna',
  placeLabel: 'Area you like (optional)',
  formHeading: 'Looking for a lawn? Free call back',
  whatWeDoTitle: 'What an open-air wedding needs',
  whatWeDo: [
    { title: 'The right ground', text: 'A lawn or ground that fits your guest count, with parking and easy access for the baraat.' },
    { title: 'Tent, shamiana and lighting', text: 'Cover for the weather, enough light, and power backup that will not fail at the pheras.' },
    { title: 'Catering on site', text: 'Live counters and a kitchen setup suited to an open venue.' },
    { title: 'Decor and stage', text: 'Entry, stage, mandap and seating designed for the space.' },
    { title: 'Sound within the rules', text: 'DJ or band arranged with the timing and permissions the area needs.' },
    { title: 'A plan B', text: 'What happens if it rains — decided before the day, not on it.' },
  ],
  body: [
    'Open-air weddings on a lawn or ground remain one of the most popular choices in Patna, especially for large guest lists. They give space for a grand baraat, separate areas for food and the stage, and parking — things that can be hard to find in a hall in a crowded part of the city.',
    'A lawn also needs more planning than a hall: tent or shamiana, lighting and power backup, toilets for guests, catering arranged for an open venue, sound timings, and a plan if the weather turns. We plan all of it together, so you get one clear quotation instead of separate arrangements with several people.',
    'Tell us the date, the guest count and the area you prefer. We suggest lawns and grounds that fit, and the services you need with them.',
  ],
  faqs: [
    { q: 'Lawn or banquet hall — which is better?', a: 'A lawn gives more space and suits large guest lists and big baraats; a hall is simpler in bad weather and needs less setup. Many families use a lawn for the wedding and a hall for smaller functions. We help you weigh it for your date and guests.' },
    { q: 'What if it rains?', a: 'We plan a covered area or a backup space with the venue before the day, so the wedding does not depend on the weather.' },
    { q: 'Do lawns include catering and decor?', a: 'Some do, many do not. We tell you exactly what each lawn includes and arrange the rest — catering, tent, lighting, decor — on one quotation.' },
    { q: 'Can we play music late?', a: 'Rules on sound and timing depend on the area. We plan the DJ or band around what is allowed, so the celebration is not stopped halfway.' },
  ],
  related: [
    { name: 'All Patna venues', href: '/cities/patna/venue', desc: 'Compare the halls and venues we list across Patna.' },
    { name: 'Wedding planner in Patna', href: '/wedding-planner-patna', desc: 'Full planning and coordination.' },
    { name: 'Destination weddings', href: '/destination-wedding-bihar', desc: 'Bodh Gaya, Rajgir and beyond.' },
  ],
  whatsappMessage: 'Hi, I am looking for a lawn / open ground for a wedding in Patna.',
};

const EVENTS: LandingPage = {
  path: '/event-venues-patna',
  title: 'Party Halls in Patna — Birthday, Engagement & Events',
  description:
    'Find a hall or venue in Patna for a birthday, engagement, anniversary, griha pravesh or corporate event, with catering and decor arranged by Shaadi Shopping. Free call back.',
  keywords: ['party hall in patna', 'birthday party hall patna', 'engagement venue patna', 'banquet hall for birthday patna', 'anniversary party venue patna', 'corporate event venue patna', 'event planner patna'],
  breadcrumb: 'Event & party venues',
  badge: 'Birthdays, engagements & more',
  h1: 'Party & Event Venues in Patna',
  tagline: 'Birthdays, engagements, anniversaries, griha pravesh, janeu and office events — the right hall, the food and the decor, arranged for you.',
  service: 'Party / event venue',
  eventType: 'birthday',
  city: 'Patna',
  placeLabel: 'Area you like (optional)',
  formHeading: 'Planning an event? Free call back',
  whatWeDoTitle: 'What we arrange',
  whatWeDo: [
    { title: 'A hall that fits', text: 'The right size for your guest list, in an area convenient for your guests.' },
    { title: 'Food your guests enjoy', text: 'Menus for the occasion, veg or non-veg, with live counters if you want them.' },
    { title: 'Decor and theme', text: 'Birthday themes, engagement stages, anniversary setups and simple, elegant decor.' },
    { title: 'Photos and music', text: 'Photographer, DJ or anchor for the evening.' },
    { title: 'Cake, return gifts and extras', text: 'The small things that make the day, arranged in one go.' },
    { title: 'One quotation', text: 'Everything on one clear quotation, so you know the total before you confirm.' },
  ],
  body: [
    'Not every celebration needs a wedding-size venue. For a birthday, an engagement, an anniversary dinner, a griha pravesh or an office event, the right hall is one that fits the guest list, is easy for guests to reach, and can serve good food without fuss.',
    'Tell us the occasion, the date, roughly how many guests and the area you prefer. We suggest halls that fit and arrange the food, decor, photos and music with them — on one quotation, with one person to call.',
  ],
  faqs: [
    { q: 'What events do you arrange venues for?', a: 'Birthdays, engagements, anniversaries, griha pravesh, janeu, baby showers and corporate events, as well as weddings.' },
    { q: 'Can we book only the hall?', a: 'Yes. You can take only the hall, or the hall with catering and decor. The quotation shows each part separately.' },
    { q: 'How many guests can a party hall take?', a: 'It varies a lot — from small rooms for a family dinner to large halls. Tell us your guest count and we only suggest halls that fit it comfortably.' },
    { q: 'How soon can you arrange it?', a: 'Often within days for smaller events, depending on the date. Weekend evenings in the wedding season fill fastest, so ask early if your date is then.' },
  ],
  related: [
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
    { name: 'Wedding planner in Patna', href: '/wedding-planner-patna', desc: 'Full planning for weddings and big events.' },
    { name: 'Lawn venues in Patna', href: '/venues/patna/lawn-wedding-venues', desc: 'Open-air venues for large gatherings.' },
  ],
  whatsappMessage: 'Hi, I am looking for a venue in Patna for an event.',
};

export const LANDING_PAGES = { PLANNER, DESTINATION, LAWNS, EVENTS } as const;
export const LANDING_PATHS = Object.values(LANDING_PAGES).map((p) => p.path);
