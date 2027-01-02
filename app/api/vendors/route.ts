import { checkMapLink } from '@/lib/location/mapLink';
import { checkAreaChoice } from '@/lib/areas/areas';
import { areaService } from '@/services/area.service';
import { NextRequest, NextResponse } from 'next/server';
import { vendorService } from '@/services/vendor.service';
import { requireAdmin } from '@/lib/adminAuth';
import { handleApiError } from '@/lib/errors';
import type { VendorStatus } from '@/generated/prisma/client';
import { platformScoped } from '@/lib/ownership/entry';
import { toPublicVendor } from '@/lib/vendor/publicVendor';
import { pageNumber, pageSize } from '@/lib/http/pageSize';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { readJsonBody } from '@/lib/readJsonBody';

const VALID_STATUSES: VendorStatus[] = ['DRAFT', 'PENDING_VERIFICATION', 'PUBLISHED', 'ARCHIVED'];

async function handleGET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const category = searchParams.get('category') || undefined;
    const city = searchParams.get('city') || undefined;
    const search = searchParams.get('search') || undefined;
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const minRating = searchParams.get('minRating');
    const sort = (searchParams.get('sort') || 'rating') as
      | 'rating'
      | 'price-asc'
      | 'price-desc'
      | 'reviews';
    const featured = searchParams.get('featured');

    // Anonymous callers are always forced to PUBLISHED regardless of what
    // they pass — this is the one gate that makes every public consumer of
    // this endpoint (category/city pages, live plan preview, dashboard,
    // vendor search) show only published vendors, without each of them
    // remembering to filter status themselves. Only an authenticated admin
    // may request a specific status or 'all' (the admin vendor list).
    const isAdmin = await requireAdmin();
    const limit = pageSize(searchParams.get('limit'), { usual: 50, most: isAdmin ? 1000 : 50 }); // the team's own list loads them all
    const page = pageNumber(searchParams.get('page'));
    const skip = (page - 1) * limit;
    const requestedStatus = searchParams.get('status');
    const status = !isAdmin
      ? 'PUBLISHED'
      : requestedStatus && requestedStatus !== 'all' && VALID_STATUSES.includes(requestedStatus as VendorStatus)
        ? (requestedStatus as VendorStatus)
        : undefined;

    const result = await vendorService.search({
      category,
      city,
      search,
      minPrice: minPrice ? parseInt(minPrice) : undefined,
      maxPrice: maxPrice ? parseInt(maxPrice) : undefined,
      minRating: minRating ? parseFloat(minRating) : undefined,
      featured: featured === 'true',
      status,
      sort,
      skip,
      take: limit,
    });

    return NextResponse.json({
      success: true,
      // The full row only for an admin; everyone else gets the allow-listed public fields (lib/vendor/publicVendor.ts).
      data: isAdmin ? result.data : result.data.map(toPublicVendor),
      total: result.total,
      page,
      limit,
    });
  } catch (err) {
    console.error('GET /api/vendors failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch vendors' },
      { status: 500 }
    );
  }
}

async function handlePOST(req: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await readJsonBody(req);

    // No `slug` here, deliberately — it's always derived server-side from
    // name+city (vendorService.create), never accepted from the client.
    const {
      name,
      ownerName,
      ownerPhone,
      ownerEmail,
      categoryId,
      city,
      address,
      mapEmbedUrl,
      priceMin,
      priceMax,
      priceUnit,
      guestCapacity,
      venueType,
      defaultTerms,
      image,
      images,
      virtualTourVideo,
      description,
      features,
      isFeatured,
      status,
      faqs,
    } = body;
    // The listing's own Google Maps link (9 Dec 2026): only a Google Maps address, or "" to clear it; left out = unchanged.
    const mapLinkCheck = body.mapLink === undefined ? null : checkMapLink(body.mapLink);
    if (mapLinkCheck && !mapLinkCheck.ok) return NextResponse.json({ success: false, error: mapLinkCheck.error, issues: [{ path: ['mapLink'], message: mapLinkCheck.error }] }, { status: 400 });
    // The area (10 Dec 2026): picked from the Areas list, or a new name the team types (added to the list). Never free text on the
    // listing itself: `area` is always the chosen area's name (services/area.service.ts).
    const areaChoice = checkAreaChoice({ areaId: body.areaId, areaSuggestion: body.areaSuggestion });
    if (!areaChoice.ok) return NextResponse.json({ success: false, error: areaChoice.error, issues: [{ path: ['area'], message: areaChoice.error }] }, { status: 400 });
    await areaService.checkForCity(areaChoice.value, city);

    const vendor = await vendorService.create({
      name,
      ownerName,
      ownerPhone,
      ownerEmail,
      categoryId,
      city,
      address,
      mapEmbedUrl,
      ...(mapLinkCheck?.ok ? { mapLink: mapLinkCheck.value } : {}),
      priceMin,
      priceMax,
      priceUnit,
      guestCapacity,
      venueType,
      defaultTerms: typeof defaultTerms === 'string' ? defaultTerms.trim() || undefined : undefined,
      image,
      images,
      virtualTourVideo,
      description,
      features,
      isFeatured,
      status,
    });

    if (Array.isArray(faqs) && faqs.length) {
      await vendorService.update(vendor.id, {}, { faqs });
    }
    if (areaChoice.value.areaId || areaChoice.value.suggestion) await areaService.setForListing(vendor.id, areaChoice.value);
    refreshListingPages();

    return NextResponse.json(
      { success: true, data: vendor },
      { status: 201 }
    );
  } catch (err) {
    console.error('POST /api/vendors failed:', err);
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
