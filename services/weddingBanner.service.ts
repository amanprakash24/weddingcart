import { prisma } from '@/lib/prisma';
import { ValidationError } from '@/lib/errors';
import { isBannerTheme } from '@/lib/customer/banner';

// My Wedding banner background (7 Dec 2026). Runs inside the couple's wedding scope (asCoupleWedding with 'banner' = couple only).
// The photo address is only ever one our own upload route just stored — never an address sent by the browser. Each change returns
// the new look and the photo it replaced, so the route can delete that file (one banner photo per wedding at most).
type Row = { bannerTheme: string | null; bannerImageUrl: string | null };
const view = (w: Row) => ({ theme: w.bannerTheme, imageUrl: w.bannerImageUrl });

async function change(weddingId: string, data: Partial<Row>) {
  const before = await prisma.wedding.findUniqueOrThrow({ where: { id: weddingId }, select: { bannerImageUrl: true } });
  const after = await prisma.wedding.update({ where: { id: weddingId }, data, select: { bannerTheme: true, bannerImageUrl: true } });
  const replaced = before.bannerImageUrl && before.bannerImageUrl !== after.bannerImageUrl ? before.bannerImageUrl : null;
  return { banner: view(after), replaced };
}

export const weddingBannerService = {
  /** A ready design. Choosing one also takes the photo off, so what they picked is what they see. */
  async setTheme(weddingId: string, theme: string) {
    if (!isBannerTheme(theme)) throw new ValidationError('Choose one of the designs');
    return change(weddingId, { bannerTheme: theme, bannerImageUrl: null });
  },
  async setPhoto(weddingId: string, storedUrl: string) {
    return change(weddingId, { bannerImageUrl: storedUrl });
  },
  async removePhoto(weddingId: string) {
    return change(weddingId, { bannerImageUrl: null });
  },
};
