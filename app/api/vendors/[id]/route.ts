import { checkMapLink } from '@/lib/location/mapLink';
import { checkAreaChoice } from '@/lib/areas/areas';
import { areaService } from '@/services/area.service';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { vendorService } from '@/services/vendor.service';
import { requireAdmin } from '@/lib/adminAuth';
import { toPublicVendor } from '@/lib/vendor/publicVendor';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { refreshListingPages } from '@/lib/listing/refreshPages';
import { readJsonBody } from '@/lib/readJsonBody';

// /vendors/[id] is ISR (revalidate = 3600) and prerendered at build. When a vendor is unpublished, the
// hourly refresh ends in notFound() and the old page kept being served until the next deploy
// (seen 2026-09-28). Marking the page stale on every admin write makes the next visit re-render it —
// PUBLISHED → normal page, anything else → 404 + noindex — without a deploy. The public URL is the slug,
// not this route's UUID. Best-effort: a cache failure must never turn a saved change into an error.
function revalidateVendorPage(slug: string | null | undefined) {
  if (!slug) return;
  try {
    revalidatePath(`/vendors/${slug}`);
  } catch (err) {
    console.error(`revalidatePath(/vendors/${slug}) failed:`, err);
  }
}

// vendorService.getById returns the real Category relation (truthful
// repository/service data) — the admin frontend contract expects a flat
// `category` slug string (the old Mongoose shape), so that shaping happens
// here at the route boundary, not in the repository or service.
function toResponseShape(vendor: NonNullable<Awaited<ReturnType<typeof vendorService.getById>>>) {
  const { category, ...rest } = vendor;
  return { ...rest, category: category?.slug ?? null };
}

async function handleGET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const vendor = await vendorService.getById(id);
    if (!vendor) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    // Draft/pending-verification vendors are admin-only — this is the one
    // gate that protects them everywhere this route is read from: the admin
    // edit form (which needs it), and the public VendorDetailClient/
    // VendorPortfolioClient (which fetch this same route client-side, after
    // the page itself has already rendered, so a page-level check alone
    // isn't enough).
    const isAdmin = await requireAdmin();
    if (vendor.status !== 'PUBLISHED' && !isAdmin) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    // The full row only for an admin (the admin edit form); everyone else gets the allow-listed public fields.
    const shaped = toResponseShape(vendor);
    return NextResponse.json({ success: true, data: isAdmin ? shaped : toPublicVendor(shaped) });
  } catch (err) {
    console.error('GET /api/vendors/[id] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch vendor' },
      { status: 500 }
    );
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await readJsonBody(req);

    const {
      name,
      ownerName,
      ownerPhone,
      ownerEmail,
      category: categorySlug,
      city,
      address,
      mapEmbedUrl,
      priceMin,
      priceMax,
      priceUnit,
      guestCapacity,
      venueType,
      defaultTerms,
      description,
      features,
      isFeatured,
      status,
      virtualTourVideo,
      image,
      images,
      packages,
      faqs,
    } = body;
    // The listing's own Google Maps link (9 Dec 2026): only a Google Maps address, or "" to clear it; left out = unchanged.
    const mapLinkCheck = body.mapLink === undefined ? null : checkMapLink(body.mapLink);
    if (mapLinkCheck && !mapLinkCheck.ok) return NextResponse.json({ success: false, error: mapLinkCheck.error, issues: [{ path: ['mapLink'], message: mapLinkCheck.error }] }, { status: 400 });
    // The area (10 Dec 2026): picked from the Areas list or a new name the team types; left out = unchanged. Checked against the
    // listing's city BEFORE anything is saved, so a wrong area never leaves the other changes half-saved.
    const areaGiven = body.areaId !== undefined || body.areaSuggestion !== undefined;
    const areaChoice = areaGiven ? checkAreaChoice({ areaId: body.areaId, areaSuggestion: body.areaSuggestion }) : null;
    if (areaChoice && !areaChoice.ok) return NextResponse.json({ success: false, error: areaChoice.error, issues: [{ path: ['area'], message: areaChoice.error }] }, { status: 400 });
    if (areaChoice?.ok) await areaService.checkForCity(areaChoice.value, city ?? (await vendorService.getById(id))?.city ?? '');

    await vendorService.update(
      id,
      {
        name,
        ownerName,
        ownerPhone,
        ownerEmail,
        ...(categorySlug !== undefined ? { category: { connect: { slug: categorySlug } } } : {}),
        city,
        address,
        mapEmbedUrl,
        ...(mapLinkCheck?.ok ? { mapLink: mapLinkCheck.value } : {}),
        priceMin,
        priceMax,
        priceUnit,
        guestCapacity,
        venueType,
        ...(typeof defaultTerms === 'string' ? { defaultTerms: defaultTerms.trim() || null } : {}),
        description,
        features,
        isFeatured,
        status,
        virtualTourVideo,
        image,
        images,
      },
      { packages, faqs }
    );
    if (areaChoice?.ok) await areaService.setForListing(id, areaChoice.value);
    else if (city !== undefined) await areaService.dropIfOtherCity(id);

    // Re-fetch the fully composed record (packages + flattened category) so
    // the admin form's post-save state matches what GET returns — the
    // transaction's own return value is a plain scalar Vendor row.
    const vendor = await vendorService.getById(id);
    revalidateVendorPage(vendor?.slug);
    refreshListingPages();
    return NextResponse.json({ success: true, data: vendor ? toResponseShape(vendor) : null });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleDELETE(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    // Read the slug first — after the delete there is nothing left to look it up from.
    const existing = await vendorService.getById(id);
    await vendorService.delete(id);
    revalidateVendorPage(existing?.slug);
    refreshListingPages();
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
export const DELETE = platformScoped(handleDELETE);
