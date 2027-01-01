// Cities outside Bihar a listing can be in (the admin and registration forms offer the same ones). Their pages open on their own
// once the city has a published listing and lead to Patna until then (1 Jan 2027); Google is offered a page only from
// MIN_LISTINGS_TO_INDEX listings (lib/seo/categoryIndexing.ts).
const HALL = 'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?w=1920&q=80';
const PALACE = 'https://images.unsplash.com/photo-1587826080692-f439cd0b70da?w=1920&q=80';
const GARDEN = 'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?w=1920&q=80';

export const OTHER_CITIES: Record<string, { name: string; state: string; heroImage: string }> = {
  delhi:     { name: 'Delhi',     state: 'Delhi',       heroImage: PALACE },
  mumbai:    { name: 'Mumbai',    state: 'Maharashtra', heroImage: 'https://images.unsplash.com/photo-1502635385003-ee1e6a1a742d?w=1920&q=80' },
  jaipur:    { name: 'Jaipur',    state: 'Rajasthan',   heroImage: PALACE },
  bangalore: { name: 'Bangalore', state: 'Karnataka',   heroImage: GARDEN },
  chennai:   { name: 'Chennai',   state: 'Tamil Nadu',  heroImage: HALL },
  hyderabad: { name: 'Hyderabad', state: 'Telangana',   heroImage: HALL },
  kolkata:   { name: 'Kolkata',   state: 'West Bengal', heroImage: HALL },
  udaipur:   { name: 'Udaipur',   state: 'Rajasthan',   heroImage: PALACE },
  goa:       { name: 'Goa',       state: 'Goa',         heroImage: GARDEN },
};
