import { z } from 'zod';
import { GuestSide } from '@/generated/prisma/enums';
import { BULK_MAX } from '@/lib/guest/bulk';

// The shapes for adding many guests and for changing many at once (7 Dec 2026), used by the couple's and the staff routes.
const shared = {
  side: z.nativeEnum(GuestSide).nullish(),
  familyGroup: z.string().trim().max(120).nullish(),
  // The functions they are invited to. Left out = do not change (bulk edit) / every function (adding).
  functionIds: z.array(z.string().min(1)).min(1).max(50).optional(),
};

export const bulkAddSchema = z.object({
  guests: z.array(z.object({ name: z.string().trim().min(1).max(200), phone: z.string().trim().max(30).nullish() })).min(1).max(BULK_MAX),
  ...shared,
});

export const bulkEditSchema = z.object({ guestIds: z.array(z.string().min(1)).min(1).max(1000), ...shared });

export type BulkAddInput = z.infer<typeof bulkAddSchema>;
export type BulkEditInput = z.infer<typeof bulkEditSchema>;
