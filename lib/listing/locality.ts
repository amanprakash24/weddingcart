// The area a listing is in, for its search title ("Decorator in Science City, Kolkata"). The area the team or vendor chose comes first.
// Without one it is read from the address: the part just before the city, going back past landmarks ("Near X", a school, a hospital),
// which are where to turn, not where it is. A part with a house or road number is not an area name. Pure.
const LANDMARK = /^(near|opp|opposite|behind|beside|besides|next to|above|in front of)\b|\b(school|college|academy|university|institute|hospital|clinic|temple|mandir|masjid|mosque|church|gurudwara|bank|atm|petrol pump|police station|post office|railway station|metro station|bus stand|mall|cinema)\b/i;

export function listingLocality(area: string | null | undefined, address: string | null | undefined, city: string): string | null {
  if (area?.trim()) return area.trim();
  const parts = (address ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let i = parts.findIndex((p) => p.toLowerCase().includes(city.trim().toLowerCase())) - 1;
  while (i >= 0 && LANDMARK.test(parts[i])) i--;
  return i >= 0 && !/\d/.test(parts[i]) ? parts[i] : null;
}
