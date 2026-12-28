import { prisma } from '@/lib/prisma';
import type { Prisma, EnquiryTouch } from '@/generated/prisma/client';

type Tx = Prisma.TransactionClient;

// Where the website visit behind a Lead / Consultation / Enquiry came from (Phase 1a, lib/attribution). Rows are written only as a
// nested create with their record (lib/attribution/server.ts) and never changed afterwards; reads go through the ownership guard
// like any child record (lib/ownership/owned.ts), so they are seen only through a record of the caller's business.
export const enquiryTouchRepository = {
  async forSubject(where: Prisma.EnquiryTouchWhereInput, tx: Tx | typeof prisma = prisma): Promise<EnquiryTouch[]> {
    return tx.enquiryTouch.findMany({ where, orderBy: { kind: 'asc' } });
  },
};
