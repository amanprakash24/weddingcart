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
  title: 'Wedding Planning in Patna — Planner & Free First Call',
  description:
    'Wedding planning in Patna: venue, catering, decor, photos, DJ and every function on one quotation, planned around your budget. Talk to a Wedding Expert free.',
  keywords: ['wedding planning in patna', 'wedding planner in patna', 'wedding planner patna', 'wedding planning services patna', 'wedding management patna', 'wedding organiser patna', 'shaadi planner patna', 'marriage planner patna'],
  breadcrumb: 'Wedding planner in Patna',
  badge: 'Planning & coordination',
  h1: 'Wedding Planning in Patna',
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
    { name: 'Wedding planning packages', href: '/wedding-planning-packages-patna', desc: 'Venue only, venue with food and decor, or the full plan.' },
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
    { name: 'Event planning in Patna', href: '/event-planner-patna', desc: 'Engagements, birthdays, receptions and office events.' },
    { name: 'Destination weddings', href: '/destination-wedding-bihar', desc: 'Bodh Gaya, Rajgir and other places within reach of Patna.' },
  ],
  whatsappMessage: 'Hi, I would like help planning a wedding in Patna.',
};

const DESTINATION: LandingPage = {
  path: '/destination-wedding-bihar',
  title: 'Destination Wedding in Bihar — Bodh Gaya, Rajgir & More',
  description:
    'Destination weddings in Bihar and nearby — Bodh Gaya, Rajgir, Vaishali. Venue, rooms, travel, food and decor planned by one team. Free first call.',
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
    'Lawns and open grounds for weddings in Patna, with tent, lighting, catering and decor planned around your guests and budget. Free call back.',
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
    'Party halls in Patna for birthdays, engagements, anniversaries, griha pravesh and office events, with food and decor arranged. Free call back.',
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
    { name: 'Event planning in Patna', href: '/event-planner-patna', desc: 'The whole event planned, not only the hall.' },
    { name: 'Lawn venues in Patna', href: '/venues/patna/lawn-wedding-venues', desc: 'Open-air venues for large gatherings.' },
  ],
  whatsappMessage: 'Hi, I am looking for a venue in Patna for an event.',
};

// 23 Dec 2026: families search "wedding planning package" and "event planner" — every one of those searches should reach us.
// No prices are given here: a package is priced on the date, guest count and choices, on a written quotation.
const PACKAGES: LandingPage = {
  path: '/wedding-planning-packages-patna',
  title: 'Wedding Planning Packages in Patna — Venue, Food & Decor',
  description:
    'Wedding packages in Patna: venue only, venue with catering and decor, or the full plan. Priced on your date and guest count, line by line. Free call.',
  keywords: ['wedding planning package patna', 'wedding package in patna', 'marriage package patna', 'wedding packages patna price', 'all inclusive wedding package patna', 'banquet hall package patna', 'wedding catering and decoration package patna', 'shaadi package patna'],
  breadcrumb: 'Wedding planning packages',
  badge: 'Packages',
  h1: 'Wedding Planning Packages in Patna',
  tagline: 'Take only the venue, the venue with food and decor, or let one team plan every function — the package is built around your guests, your date and your budget.',
  service: 'Wedding planning package',
  eventType: 'wedding',
  city: 'Patna',
  placeLabel: 'Area or venue you have in mind (optional)',
  formHeading: 'Get your package price — free call back',
  whatWeDoTitle: 'Three ways to plan with us',
  whatWeDo: [
    { title: 'Venue', text: 'A hall, lawn or hotel that fits your date and guest count, with the hire, per-plate and timing terms written down before you pay.' },
    { title: 'Venue + catering + decor', text: 'The venue with the menu, stage, mandap and entry decor — the three things most families want settled together, on one quotation.' },
    { title: 'Full wedding plan', text: 'Every function from tilak to vidaai: venue, food, decor, photography, music, mehndi, makeup and transport, with a coordinator on the day.' },
    { title: 'Add only what you need', text: 'Photography, DJ or band, mehndi, makeup, cards, rooms for guests — add them to any package, or leave them out.' },
    { title: 'Priced line by line', text: 'Each service is its own line on the quotation, so you see what you are paying for and can change one part without starting again.' },
    { title: 'Your family’s own link', text: 'Payments, functions, guests and the to-do list on one private link, on your phone.' },
  ],
  body: [
    'A “wedding package” means different things to different families. Some only want the hall booked at the right price; some want the venue, food and decor settled in one go; others want one team to plan every function so the family can enjoy the wedding. We plan all three ways in Patna, and you can move from one to the other as the date comes closer.',
    'There is no fixed price list, because the cost of a wedding in Patna depends on the date, the number of guests, the venue, the menu and the decor you choose. Tell us those, and we share a written quotation with each service on its own line. Nothing is confirmed until you approve it.',
    'Packages are also available for engagements, receptions, tilak, haldi and other functions on their own.',
  ],
  faqs: [
    { q: 'What does a wedding package in Patna include?', a: 'It depends on what you choose: the venue only; the venue with catering and decor; or the full plan, which also covers photography, music, mehndi, makeup, transport and coordination on the day. Each service is a separate line on the quotation.' },
    { q: 'How much does a wedding package cost in Patna?', a: 'It depends mainly on the guest count, the date, the venue and the menu, so we give a written quotation for your wedding rather than a fixed price. Our wedding budget guide for Patna explains the usual costs of each part.' },
    { q: 'Can we change the package later?', a: 'Yes. Because every service is its own line, you can add or remove a service before it is confirmed without redoing the whole quotation.' },
    { q: 'Do you have packages for smaller functions?', a: 'Yes — engagements, receptions, tilak, haldi, mehndi and sangeet can each be planned on their own, or together with the wedding.' },
    { q: 'Is the first call free?', a: 'Yes. Tell us the date, guest count and budget, and a Wedding Expert suggests what fits before you commit to anything.' },
  ],
  related: [
    { name: 'Wedding planning in Patna', href: '/wedding-planner-patna', desc: 'Full planning and coordination.' },
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
    { name: 'Wedding budget guide', href: '/blog/wedding-cost-patna-bihar-budget-guide', desc: 'What each part of a wedding in Patna usually costs.' },
    { name: 'Event planning in Patna', href: '/event-planner-patna', desc: 'Engagements, birthdays and office events.' },
  ],
  whatsappMessage: 'Hi, I would like a wedding package price for Patna.',
};

const EVENT_PLANNER: LandingPage = {
  path: '/event-planner-patna',
  title: 'Event Planner in Patna — Engagement, Birthday & More',
  description:
    'Event planning in Patna for engagements, receptions, birthdays, griha pravesh and office events — venue, food, decor and music on one quotation. Free call.',
  keywords: ['event planner in patna', 'event planning patna', 'event management patna', 'event organiser patna', 'engagement planner patna', 'birthday party planner patna', 'reception planner patna', 'corporate event planner patna'],
  breadcrumb: 'Event planning',
  badge: 'Event planning',
  h1: 'Event Planning in Patna',
  tagline: 'Engagements, receptions, birthdays, anniversaries, griha pravesh, janeu and office events — planned by one team, from the venue to the last guest leaving.',
  service: 'Event planning',
  eventType: 'engagement',
  city: 'Patna',
  placeLabel: 'Area or venue you have in mind (optional)',
  formHeading: 'Planning an event? Free call back',
  whatWeDoTitle: 'What we plan',
  whatWeDo: [
    { title: 'Engagement and ring ceremony', text: 'Venue, stage, ring-ceremony decor, menu and photography for the families.' },
    { title: 'Reception', text: 'A hall or lawn for the reception evening, with food, stage, lighting and music.' },
    { title: 'Birthdays and anniversaries', text: 'Theme decor, cake, food, an anchor or DJ, and return gifts.' },
    { title: 'Griha pravesh, janeu and pujas', text: 'Pandit, puja arrangements, tent and catering for the guests at home or at a hall.' },
    { title: 'Office events', text: 'Annual days, conferences and team dinners, with seating, sound and food planned around the agenda.' },
    { title: 'One quotation, one person to call', text: 'Every service on one written quotation, and one coordinator for the day.' },
  ],
  body: [
    'Planning an event in Patna usually means calling a hall, a caterer, a decorator and a photographer separately, and hoping they all turn up on time. With Shaadi Shopping, one team plans it with you: the venue, the food, the decor, the photos and the music, on one quotation.',
    'Tell us the occasion, the date, roughly how many guests and the area you prefer. We suggest what fits your budget and only confirm what you approve. For a small family function we can arrange just the hall and food; for a large reception, everything.',
  ],
  faqs: [
    { q: 'Which events do you plan in Patna?', a: 'Engagements and ring ceremonies, receptions, birthdays, anniversaries, griha pravesh, janeu, baby showers, pujas and office events, as well as weddings.' },
    { q: 'Can you plan an event at home?', a: 'Yes. For a griha pravesh, janeu or puja at home we arrange the tent, seating, catering, decor and pandit as needed.' },
    { q: 'How early should we contact you?', a: 'For weekend evenings in the wedding season, as early as possible. For smaller events, a week or two is often enough, depending on the date.' },
    { q: 'Can we take only some services?', a: 'Yes — only the venue, only catering and decor, or the full plan. Each service is a separate line on the quotation.' },
  ],
  related: [
    { name: 'Party and event venues', href: '/event-venues-patna', desc: 'Halls for birthdays, engagements and more.' },
    { name: 'Wedding planning in Patna', href: '/wedding-planner-patna', desc: 'Full planning for weddings.' },
    { name: 'Wedding planning packages', href: '/wedding-planning-packages-patna', desc: 'Venue, food and decor together.' },
    { name: 'Banquet halls in Patna', href: '/cities/patna/venue', desc: 'Compare the venues we list across Patna.' },
  ],
  whatsappMessage: 'Hi, I would like help planning an event in Patna.',
};

export const LANDING_PAGES = { PLANNER, DESTINATION, LAWNS, EVENTS, PACKAGES, EVENT_PLANNER } as const;
export const LANDING_PATHS = Object.values(LANDING_PAGES).map((p) => p.path);
