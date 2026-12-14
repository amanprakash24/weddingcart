import { leadRepository } from '@/repositories/lead.repository';
import type { Prisma } from '@/generated/prisma/client';

export const leadService = {
  async list() {
    return leadRepository.findMany({ where: { archivedAt: null }, orderBy: { createdAt: 'desc' } }); // archived leads are out of the lists
  },

  create: (data: Prisma.LeadCreateInput) => leadRepository.create(data),

  // No delete (6 Dec 2026): a lead is archived, never deleted — services/leadDeletion.service.ts. Its quotations, history and shared
  // links must stay; the database also refuses to delete a lead that has a quotation.
};
