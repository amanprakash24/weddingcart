import { consultationRepository } from '@/repositories/consultation.repository';
import type { Prisma, ConsultationStatus } from '@/generated/prisma/client';

export const consultationService = {
  async list(params: { status?: ConsultationStatus }) {
    return consultationRepository.findMany({
      where: { archivedAt: null, ...(params.status ? { status: params.status } : {}) }, // archived leads are out of the lists
      orderBy: { createdAt: 'desc' },
    });
  },

  create: consultationRepository.create,

  // Hard boundary: only `status` (the legacy tri-state field) is ever passed
  // in by the route. pipelineStage/assignedTo/tasks/activities/wedding are
  // the CRM's own fields, owned exclusively by leadWorkspaceService's
  // controlled state machine — never touched here.
  update: (id: string, data: Prisma.ConsultationUpdateInput) => consultationRepository.update(id, data),

  // No delete (6 Dec 2026): a lead is archived, never deleted — services/leadDeletion.service.ts. Its quotations, history and shared
  // links must stay; the database also refuses to delete a lead that has a quotation.
};
