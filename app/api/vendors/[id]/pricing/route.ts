import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { hasAdminRole } from '@/lib/auth/permissions';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';
import { vendorCategoryService } from '@/services/vendorCategory.service';

// GET / PUT /api/vendors/[id]/pricing — the team reads every category's price and packages, and sets one category's
// (vendor registration plan, PR 4). The rules are in lib/vendorCategories/pricing.ts; this only shapes the request.
const noStore = { 'Cache-Control': 'no-store' };
const list = z.array(z.string().max(500)).max(50).optional();
const money = z.union([z.number(), z.string().max(20)]).nullable().optional();
const schema = z.object({
  vendorCategoryId: z.string().trim().min(1),
  pricing: z.object({
    priceType: z.string().max(30).nullable().optional(),
    priceUnit: z.string().max(30).nullable().optional(),
    priceFrom: money,
    priceTo: money,
    included: list,
    notIncluded: list,
    extraCharges: list,
    customQuotes: z.boolean().optional(),
  }),
  packages: z
    .array(
      z.object({
        id: z.string().max(64).nullable().optional(),
        name: z.string().max(200).optional(),
        description: z.string().max(2000).optional(),
        price: money,
        unit: z.string().max(30).nullable().optional(),
        included: list,
        notIncluded: list,
        extraCharges: list,
        conditions: z.string().max(1000).optional(),
        image: z.string().max(1000).optional(),
      }),
    )
    .max(20)
    .optional(),
  // The category's question section (PR 6), checked in lib/vendorCategories/questions.ts. Left out = unchanged.
  answers: z.record(z.string().max(40), z.unknown()).nullable().optional(),
});

async function team() {
  const session = await getSession();
  return session?.user && hasAdminRole(session.user.roles) ? session.user : null;
}

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await team())) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await vendorCategoryService.pricing(id) }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await team();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401, headers: noStore });
  try {
    const { id } = await params;
    const parsed = schema.safeParse(await readJsonBody(req));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Please check the prices and try again.' }, { status: 400, headers: noStore });
    const rows = await vendorCategoryService.savePricing(id, parsed.data.vendorCategoryId, parsed.data, user.id ?? null);
    try {
      revalidatePath('/cities/[city]/[category]', 'page');
      revalidatePath('/categories/[slug]', 'page');
      revalidatePath('/venues/[slug]', 'page');
      revalidatePath('/vendors/[id]', 'page');
    } catch (err) {
      console.error('revalidate after price change failed:', err);
    }
    return NextResponse.json({ success: true, data: rows }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const PUT = platformScoped(handlePUT);
