import { prisma } from '@/lib/prisma';
import { Prisma, type ContentChannel, type ContentItem, type ContentItemStatus, type SocialAccount } from '@/generated/prisma/client';

// Content desk (26 Dec 2026): connected social accounts + one queue. Rules live in services/contentDesk.service.ts.
export type ContentItemWithBlog = ContentItem & { blog: { id: string; slug: string; title: string; status: 'DRAFT' | 'PUBLISHED' } | null };
const withBlog = { blog: { select: { id: true, slug: true, title: true, status: true } } } as const;

export const contentDeskRepository = {
  async connectedAccount(platform: ContentChannel): Promise<SocialAccount | null> {
    return prisma.socialAccount.findFirst({ where: { platform, disconnectedAt: null, accessTokenEnc: { not: null } }, orderBy: { connectedAt: 'desc' } });
  },

  async connectedAccounts(): Promise<SocialAccount[]> {
    return prisma.socialAccount.findMany({ where: { disconnectedAt: null, accessTokenEnc: { not: null } } });
  },

  /** Saves the account as the platform's connected one; any other connected account of that platform is disconnected. */
  async saveConnection(data: { platform: ContentChannel; externalId: string; name: string; accessTokenEnc: string; tokenExpiresAt: Date | null; connectedById: string | null }): Promise<SocialAccount> {
    return prisma.$transaction(async (tx) => {
      await tx.socialAccount.updateMany({ where: { platform: data.platform, externalId: { not: data.externalId }, disconnectedAt: null }, data: { disconnectedAt: new Date(), accessTokenEnc: null } });
      const now = new Date();
      return tx.socialAccount.upsert({
        where: { platform_externalId: { platform: data.platform, externalId: data.externalId } },
        create: { ...data, tokenSavedAt: now },
        update: { ...data, tokenSavedAt: now, connectedAt: now, disconnectedAt: null },
      });
    });
  },

  async saveToken(id: string, accessTokenEnc: string, tokenExpiresAt: Date): Promise<void> {
    await prisma.socialAccount.update({ where: { id }, data: { accessTokenEnc, tokenExpiresAt, tokenSavedAt: new Date() } });
  },

  async disconnect(platform: ContentChannel): Promise<number> {
    const r = await prisma.socialAccount.updateMany({ where: { platform, disconnectedAt: null }, data: { disconnectedAt: new Date(), accessTokenEnc: null } });
    return r.count;
  },

  async createItems(rows: Prisma.ContentItemCreateManyInput[]): Promise<number> {
    const r = await prisma.contentItem.createMany({ data: rows });
    return r.count;
  },

  async findItem(id: string): Promise<ContentItemWithBlog | null> {
    return prisma.contentItem.findUnique({ where: { id }, include: withBlog }) as Promise<ContentItemWithBlog | null>;
  },

  async listItems(): Promise<ContentItemWithBlog[]> {
    const open = await prisma.contentItem.findMany({ where: { status: { in: ['DRAFT', 'APPROVED', 'PUBLISHING', 'FAILED'] } }, include: withBlog, orderBy: [{ scheduledFor: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: 300 });
    const done = await prisma.contentItem.findMany({ where: { status: { in: ['PUBLISHED', 'CANCELLED', 'REJECTED'] } }, include: withBlog, orderBy: { updatedAt: 'desc' }, take: 40 });
    return [...open, ...done] as ContentItemWithBlog[];
  },

  /** Draft articles not yet on the desk (to schedule one). */
  async unscheduledBlogDrafts(): Promise<{ id: string; title: string; slug: string; coverImage: string }[]> {
    return prisma.blog.findMany({ where: { status: 'DRAFT', contentItem: null }, select: { id: true, title: true, slug: true, coverImage: true }, orderBy: { updatedAt: 'desc' }, take: 50 });
  },

  async findBlog(id: string): Promise<{ id: string; title: string; slug: string; coverImage: string; status: 'DRAFT' | 'PUBLISHED'; queued: boolean } | null> {
    const b = await prisma.blog.findUnique({ where: { id }, select: { id: true, title: true, slug: true, coverImage: true, status: true, contentItem: { select: { id: true } } } });
    return b ? { id: b.id, title: b.title, slug: b.slug, coverImage: b.coverImage, status: b.status, queued: !!b.contentItem } : null;
  },

  /** Changes an item only while it is in one of `from`; returns whether it changed (so two clicks never both win). */
  async updateIf(id: string, from: ContentItemStatus[], data: Prisma.ContentItemUpdateManyMutationInput): Promise<boolean> {
    const r = await prisma.contentItem.updateMany({ where: { id, status: { in: from } }, data });
    return r.count === 1;
  },

  /** Approves every draft scheduled in [from, to). */
  async approveBetween(from: Date, to: Date, approvedById: string | null, approvedAt: Date): Promise<number> {
    const r = await prisma.contentItem.updateMany({ where: { status: 'DRAFT', scheduledFor: { gte: from, lt: to } }, data: { status: 'APPROVED', approvedAt, approvedById, error: null } });
    return r.count;
  },

  async dueItems(now: Date, channels: ContentChannel[], take: number): Promise<ContentItemWithBlog[]> {
    return prisma.contentItem.findMany({
      where: { status: 'APPROVED', channel: { in: channels }, OR: [{ scheduledFor: null }, { scheduledFor: { lte: now } }] },
      include: withBlog,
      orderBy: [{ scheduledFor: { sort: 'asc', nulls: 'first' } }, { approvedAt: 'asc' }],
      take,
    }) as Promise<ContentItemWithBlog[]>;
  },

  async publishedSince(channel: ContentChannel, since: Date): Promise<number> {
    return prisma.contentItem.count({ where: { channel, status: 'PUBLISHED', publishedAt: { gte: since } } });
  },

  // ---- the daily drafting agent (27 Dec 2026, services/contentAgent.service.ts) ----

  /** The agent's most recent drafts (to vary the topic, palette and layout, and not repeat a title). */
  async recentAgentItems(createdBy: string, take: number): Promise<{ brief: Prisma.JsonValue; createdAt: Date; batchId: string | null }[]> {
    return prisma.contentItem.findMany({ where: { createdBy, channel: 'INSTAGRAM' }, select: { brief: true, createdAt: true, batchId: true }, orderBy: { createdAt: 'desc' }, take });
  },

  async createdSince(createdBy: string, since: Date): Promise<number> {
    return prisma.contentItem.count({ where: { createdBy, createdAt: { gte: since }, revisionOfId: null } });
  },

  async batchItems(batchId: string): Promise<ContentItemWithBlog[]> {
    return prisma.contentItem.findMany({ where: { batchId }, include: withBlog }) as Promise<ContentItemWithBlog[]>;
  },

  /** Every venue and vendor name we list, so a draft never names one. */
  async listedNames(): Promise<string[]> {
    const rows = await prisma.vendor.findMany({ select: { name: true }, take: 5000 });
    return [...new Set(rows.map((r) => r.name).filter(Boolean))];
  },

  async founderIds(): Promise<string[]> {
    const rows = await prisma.userRole.findMany({ where: { role: 'SUPER_ADMIN' }, select: { userId: true } });
    return [...new Set(rows.map((r) => r.userId))];
  },

  /** An in-app notification (the admin bell) for each founder. Titles start with "Content:" so the bell can find them. */
  async notify(userIds: string[], title: string, body: string): Promise<void> {
    if (userIds.length === 0) return;
    await prisma.notification.createMany({ data: userIds.map((userId) => ({ userId, channel: 'IN_APP' as const, title: `Content: ${title}`, body, status: 'SENT' as const, sentAt: new Date() })) });
  },

  async unreadContentNotifications(userId: string): Promise<{ id: string; title: string; body: string; createdAt: Date }[]> {
    return prisma.notification.findMany({ where: { userId, channel: 'IN_APP', readAt: null, title: { startsWith: 'Content:' } }, select: { id: true, title: true, body: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 20 });
  },

  async markContentNotificationsRead(userId: string): Promise<void> {
    await prisma.notification.updateMany({ where: { userId, channel: 'IN_APP', readAt: null, title: { startsWith: 'Content:' } }, data: { readAt: new Date(), status: 'READ' } });
  },

  /** An item stuck in PUBLISHING (the run stopped half way) for 30 minutes or more is marked FAILED to be looked at. */
  async releaseStuck(before: Date): Promise<number> {
    const r = await prisma.contentItem.updateMany({ where: { status: 'PUBLISHING', updatedAt: { lt: before } }, data: { status: 'FAILED', error: 'Publishing stopped part way. Check the account before trying again, so it is not posted twice.' } });
    return r.count;
  },
};
