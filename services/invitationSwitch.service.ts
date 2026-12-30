// Turning a digital invitation off and on from the dashboard (30 Dec 2026). Off = every address of it shows the "Under Construction" page at
// once; nothing is deleted. Kept apart from the lead and the event, so it works before and after the event is created.
import { prisma } from '@/lib/prisma';
import { NotFoundError } from '@/lib/errors';
import { invitationFolder } from '@/lib/invitations/pages';

export const invitationSwitchService = {
  async isOff(slug: string): Promise<boolean> {
    const folder = invitationFolder(slug);
    return folder !== null && (await prisma.invitationPause.findUnique({ where: { slug: folder }, select: { slug: true } })) !== null;
  },

  async set(slug: string, on: boolean, actorId: string | null): Promise<void> {
    const folder = invitationFolder(slug);
    if (!folder) throw new NotFoundError('Invitation', slug);
    if (on) await prisma.invitationPause.deleteMany({ where: { slug: folder } });
    else await prisma.invitationPause.upsert({ where: { slug: folder }, create: { slug: folder, pausedById: actorId }, update: {} });
  },
};
