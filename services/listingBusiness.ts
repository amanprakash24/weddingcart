import type { prisma } from '@/lib/prisma';
import { photosFromRegistration } from '@/lib/venue/profile';
import { ONBOARDING_UPLOAD_FOLDER, isOnboardingVideo } from '@/lib/onboardingUpload';

// The ONE place a listing's Vivah OS business is made (vendor registration plan, PR 5, decision 3). Called only from approval, the
// tool for existing venues, and first sign-in. A listing has at most one business (Business.vendorId is unique): an existing one is
// returned untouched — its name, members, roles, permissions and halls are never changed here. A new one starts with the
// registration's approved photos (our own uploads only) and its approved video, exactly as first sign-in always did.
//
// Two callers at once: the second hits the unique rule, reads the business the first one made, and carries on. (Inside approval's
// transaction this cannot happen: the listing was created in that same transaction, so nothing else can see it yet.)

type Db = { business: Pick<typeof prisma.business, 'findUnique' | 'create'> };

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === 'P2002';

export async function findOrCreateListingBusiness(
  db: Db,
  input: { vendorId: string; name: string; images?: readonly string[]; video?: string | null; cloudName: string },
): Promise<{ id: string; kind: 'PLATFORM' | 'VENDOR'; created: boolean }> {
  const found = await db.business.findUnique({ where: { vendorId: input.vendorId }, select: { id: true, kind: true } });
  if (found) return { ...found, created: false };
  const photos = photosFromRegistration(input.images ?? [], input.cloudName, ONBOARDING_UPLOAD_FOLDER);
  const video = input.video && isOnboardingVideo(input.video, input.cloudName) ? { videoUrl: input.video, videoStatus: 'APPROVED' as const } : {};
  try {
    const made = await db.business.create({
      data: { name: input.name, kind: 'VENDOR', vendorId: input.vendorId, ...video, ...(photos.length ? { photos: { create: photos.map((url) => ({ url })) } } : {}) },
      select: { id: true, kind: true },
    });
    return { ...made, created: true };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const other = await db.business.findUnique({ where: { vendorId: input.vendorId }, select: { id: true, kind: true } });
    if (!other) throw err;
    return { ...other, created: false };
  }
}
