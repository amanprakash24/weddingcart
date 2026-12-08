import { prisma } from '@/lib/prisma';
import { PUBLIC_SPACE_SELECT, publicVenueProperty } from '@/lib/venue/property';

// The public venue page's halls, lawns and rooms (vendor registration plan, PR 5). Public, unowned data: hall public fields only
// (never a hall's Venue OS name) and the business's room types. null = nothing structured yet.
type ListingFacts = Parameters<typeof publicVenueProperty>[0] & { id: string };

export const venuePublicPropertyService = {
  async forListing(listing: ListingFacts) {
    const business = await prisma.business.findUnique({
      where: { vendorId: listing.id },
      select: {
        spaces: { select: PUBLIC_SPACE_SELECT },
        roomTypes: { select: { name: true, count: true, guestsPerRoom: true, airConditioned: true, pricePerNight: true, audience: true, complimentary: true, complimentaryCount: true, complimentaryCondition: true, active: true, sortOrder: true } },
      },
    });
    return publicVenueProperty(listing, business?.spaces ?? [], business?.roomTypes ?? []);
  },
};
