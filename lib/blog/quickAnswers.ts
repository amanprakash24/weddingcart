// Answer-first boxes for the blog posts that Google and AI answers already show most (23 Dec 2026, from Search Console). Each
// answer restates what the post itself says — nothing new, no venue names, no figures the post does not give — so the box,
// the FAQ section and the FAQ structured data all match the visible article. Posts not listed here simply have none.
export interface BlogQuickAnswers {
  summary: string[]; // the "Quick answers" box at the top: the post's key facts, in one line each
  faqs: { q: string; a: string }[]; // shown under the article and as FAQPage data
}

const QUICK_ANSWERS: Record<string, BlogQuickAnswers> = {
  'wedding-cost-patna-bihar-budget-guide': {
    summary: [
      'Budget wedding (150–250 guests): about ₹5–8 lakh.',
      'Mid-range wedding (300–500 guests): about ₹8–20 lakh all-inclusive.',
      'Grand wedding (600+ guests): ₹25–50 lakh.',
      'Catering: ₹400–₹600 per plate veg, ₹700–₹900 for premium spreads.',
      'Venue: about ₹1–4 lakh; decor ₹80,000–₹4 lakh; photography ₹50,000–₹2 lakh.',
    ],
    faqs: [
      { q: 'How much does a wedding cost in Patna?', a: 'A mid-range wedding in Patna for 300–500 guests costs about ₹8–20 lakh all-inclusive. A budget wedding for 150–250 guests can be done for about ₹5–8 lakh, and a grand wedding for 600+ guests can reach ₹25–50 lakh.' },
      { q: 'What is the per-plate catering cost in Patna?', a: 'Standard vegetarian banquet catering in Patna runs about ₹400–₹600 per plate; premium multi-cuisine spreads cost about ₹700–₹900 per plate. For 400 guests with a vegetarian menu, budget about ₹1.6–2.4 lakh for catering.' },
      { q: 'How much does a wedding venue cost in Patna?', a: 'The venue is usually the largest single cost, typically ₹1–4 lakh. Smaller halls start around ₹80,000, while large premium venues go above ₹3 lakh.' },
      { q: 'How can we save money on a wedding in Patna?', a: 'Book a venue in Danapur or Phulwari Sharif instead of central Patna, avoid the mid-November to mid-December peak window, bundle decor and catering with the venue, choose local photographers, and send digital invitations to the extended family.' },
    ],
  },
  'best-banquet-halls-patna-wedding-marriage-hall': {
    summary: [
      '250–500 guests: budget banquet halls, about ₹80,000–₹1.5 lakh rental.',
      '500–800 guests: mid-range halls, about ₹1.5–3 lakh.',
      '800–1,200 guests: large halls, about ₹2.5–4.5 lakh.',
      'Peak dates (Nov–Feb) book 5–9 months ahead; March–October is 20–30% cheaper.',
      'Ask for seated dinner capacity, backup power for the whole hall, and the catering and DJ rules.',
    ],
    faqs: [
      { q: 'How much does a banquet hall cost in Patna?', a: 'Rental depends on size: about ₹40,000–₹80,000 for 100–250 guests, ₹80,000–₹1.5 lakh for 250–500, ₹1.5–3 lakh for 500–800, ₹2.5–4.5 lakh for 800–1,200, and ₹3.5–6 lakh for a convention centre for 1,200+ guests.' },
      { q: 'When should we book a banquet hall in Patna?', a: 'The most auspicious dates fall between November and February, and the best halls on those dates are booked 5–9 months ahead. Off-season dates (March–October) have better availability and 20–30% lower rental at most halls.' },
      { q: 'Which areas of Patna have the most banquet halls?', a: 'Bailey Road is central; Danapur suits families in west Patna; Kankarbagh serves south Patna. Boring Road and Rajendra Nagar also have many halls.' },
      { q: 'What should we check before booking a marriage hall?', a: 'Ask for seated dinner capacity (not standing), check that backup power covers the kitchen, air conditioning and sound, confirm DJ permissions and whether outside caterers are allowed, visit in person, and ask for a package if you need the hall for several functions.' },
    ],
  },
  'bihari-wedding-traditions-rituals-guide': {
    summary: [
      'Before the wedding: rishta pakka / mangni, tilak, haldi, mehndi and sangeet.',
      'On the wedding day: baraat, jaimala, kanyadaan, saptapadi, sindoor daan and mangalsutra.',
      'After the wedding: vidai and grih pravesh.',
      'Tilak is usually held 1–7 days before the wedding.',
    ],
    faqs: [
      { q: 'What are the main rituals of a Bihari wedding?', a: 'Before the wedding: engagement (rishta pakka or mangni), tilak, haldi, mehndi and sangeet. On the day: baraat, jaimala, kanyadaan, saptapadi, sindoor daan and mangalsutra. After: vidai and grih pravesh.' },
      { q: 'What is the tilak ceremony in a Bihari wedding?', a: 'One of the most important pre-wedding rituals in Bihar: the bride’s family formally accepts the groom by applying a tilak on his forehead and offering gifts, and the groom’s family gives gifts for the bride. It is usually held 1–7 days before the wedding.' },
      { q: 'What is saptapadi?', a: 'The couple takes seven steps around the sacred fire, each step a vow — prosperity, strength, devotion, happiness, progeny, long life and lifelong friendship. It is the central ritual that makes a Hindu marriage binding.' },
    ],
  },
  'auspicious-wedding-dates-bihar-2026-2027': {
    summary: [
      'The main wedding seasons in Bihar are November–December and January–February.',
      'In 2027 the season resumes from Makar Sankranti, 14 January.',
      'Weddings usually pause during Kharmas (from mid-December) and Holashtak (8 days before Holi).',
      'Confirm the exact muhurat with your Pandit using both partners’ birth details.',
    ],
    faqs: [
      { q: 'Which months are best for a wedding in Bihar?', a: 'November–December and January–February, when the weather is pleasant and the most auspicious nakshatras align. Many families avoid June–August for outdoor weddings because of the monsoon.' },
      { q: 'When does the wedding season start again in 2027?', a: 'From Makar Sankranti on 14 January 2027. Dates this guide lists for January 2027 include 14, 17, 22 and 27 January; for February 2027, 2, 8, 14, 21 and 27 February. Confirm with your Pandit.' },
      { q: 'When are weddings not held in Bihar?', a: 'Weddings usually pause during Kharmas, which begins in mid-December when the Sun enters Sagittarius, and during Holashtak, the eight days before Holi.' },
      { q: 'How do we confirm our wedding muhurat?', a: 'Consult a trusted Pandit with both partners’ birth date, time and place; avoid Bhadra Kaal, Rahu Kaal and Amavasya; and check venue availability, because popular November–January dates fill up months ahead.' },
    ],
  },
  // 24 Dec 2026: the Imperial Garden venue guide. Every answer is from the venue's own live listing (no plate price: the listing
  // gives three that disagree, so the post says per plate on the quotation until the venue confirms one).
  'imperial-garden-kurji-patna-lawn-banquet-hall': {
    summary: [
      'Where: Sadakat Ashram, near HP Petrol Pump, Kurji, Patna.',
      'Spaces: an indoor AC banquet hall and an open lawn.',
      'Guests: up to 500 (250 seated).',
      'Venue: ₹1,00,000 – ₹2,00,000 per event, as listed; food is per plate on the quotation.',
      '2 deluxe AC rooms free with the wedding · parking for 25 cars · no alcohol.',
    ],
    faqs: [
      { q: 'Where is Imperial Garden in Patna?', a: 'Sadakat Ashram, near the HP petrol pump, Kurji, Patna.' },
      { q: 'How many guests can Imperial Garden hold?', a: 'Up to 500 guests, with 250 seated, across an indoor AC banquet hall and an open lawn.' },
      { q: 'What is the price of Imperial Garden, Patna?', a: 'The venue is listed from ₹1,00,000 to ₹2,00,000 per event, including the spaces, basic lighting, power backup, seating, parking and decoration. Food is charged per plate by menu and guest count; a Wedding Expert gives the exact quotation for your date, free.' },
      { q: 'Can we bring our own caterer or decorator to Imperial Garden?', a: 'Yes. Outside caterers are allowed for a fee charged by the venue, and outside decorators are allowed. The venue also has its own kitchen and decoration team.' },
      { q: 'Are rooms and parking available at Imperial Garden?', a: 'Yes: 2 deluxe AC rooms are complimentary with the wedding, and there is parking for 25 cars. Alcohol is not permitted.' },
    ],
  },
  'pre-wedding-shoot-locations-patna-bihar': {
    summary: [
      'In Patna: Ganga ghats, Eco Park, Sanjay Gandhi Biological Park, Gandhi Maidan and Golghar.',
      'Day trips: Nalanda ruins (about 90 km) and Rajgir (about 100 km).',
      'Shoot at golden hour: 6–8 AM or 4:30–6:30 PM in winter.',
      'Allow at least 3–4 hours for travel, setup, shooting and outfit changes.',
    ],
    faqs: [
      { q: 'What are the best pre-wedding shoot locations in Patna?', a: 'Within Patna: the Ganga ghats (best at sunrise), Eco Park, Sanjay Gandhi Biological Park, and the heritage area around Gandhi Maidan, Patna Museum and Golghar. Gandhi Setu gives misty river views on winter mornings.' },
      { q: 'Which pre-wedding shoot locations are near Patna?', a: 'The Nalanda ruins, about 90 km (around 2 hours) away, for heritage architecture, and Rajgir, about 100 km away, for hills, the ropeway to the Vishwa Shanti Stupa and forest landscapes.' },
      { q: 'What is the best time for a pre-wedding shoot in Patna?', a: 'Golden hour — about 6–8 AM and 4:30–6:30 PM in winter. Harsh midday sun creates unflattering shadows. Allow at least 3–4 hours in total.' },
    ],
  },
};

export function blogQuickAnswers(slug: string): BlogQuickAnswers | null {
  return QUICK_ANSWERS[slug] ?? null;
}
