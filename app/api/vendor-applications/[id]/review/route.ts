import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { toMediaWire } from '@/lib/vendorApplication/mediaWire';
import { statusToWire } from '@/lib/vendorApplication/status';
import { vendorApplicationService } from '@/services/vendorApplication.service';

// GET /api/vendor-applications/[id]/review — the team's review page (vendor registration plan, PR 7): the registration, its
// sections marked Complete / Missing / Check, a suggested message, the history and, while info is requested, the vendor's link.
const noStore = { 'Cache-Control': 'no-store' };

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user || !hasAdminRole(session.user.roles)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const r = await vendorApplicationService.review(id);
    if (!r) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404, headers: noStore });
    const { app } = r;
    return NextResponse.json({
      success: true,
      data: {
        application: {
          id: app.id, status: statusToWire(app.status), businessName: app.businessName, ownerName: app.ownerName, ownerPhone: app.ownerPhone, ownerEmail: app.ownerEmail,
          city: app.city, experience: app.experience, description: app.description, instagram: app.instagram, website: app.website,
          capabilities: app.capabilities, categoryId: app.categoryId, additionalCategoryIds: app.additionalCategoryIds, categoryBlocks: app.categoryBlocks,
          media: app.media.map(toMediaWire), vendorId: app.vendorId, listingPath: app.vendor ? `/${app.vendor.category.slug === 'venue' ? 'venues' : 'vendors'}/${app.vendor.slug}` : null,
          createdAt: app.createdAt,
        },
        categories: r.categories,
        sections: r.sections,
        ready: r.ready,
        suggestedMessage: r.suggestedMessage,
        resume: r.resume,
        history: r.history.map((e) => ({ ...e, fromStatus: e.fromStatus?.toLowerCase() ?? null, toStatus: e.toStatus.toLowerCase() })),
      },
    }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
