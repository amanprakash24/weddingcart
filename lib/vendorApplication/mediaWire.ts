import type { VendorApplicationMedia } from '@/generated/prisma/client';

// One media row as the admin screen receives it (statuses and kinds lower-case, like the application's own status).
export function toMediaWire(m: VendorApplicationMedia) {
  return {
    id: m.id,
    kind: m.kind.toLowerCase(),
    url: m.url,
    position: m.position,
    status: m.status.toLowerCase(),
    reason: m.reason,
    isCover: m.isCover,
    reviewedByName: m.reviewedByName,
    reviewedAt: m.reviewedAt,
  };
}
export type MediaWire = ReturnType<typeof toMediaWire>;
