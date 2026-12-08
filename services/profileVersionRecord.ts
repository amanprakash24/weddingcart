import type { Prisma } from '@/generated/prisma/client';

type Tx = Prisma.TransactionClient;

// Records the listing's next approved public-profile version (vendor registration plan, PR 8) — see vendorProfileVersion.service.ts.
// Its own module so the services that edit a listing can call it without importing each other.
export async function actorName(tx: Tx, actorId: string | null) {
  if (!actorId) return null;
  return (await tx.user.findUnique({ where: { id: actorId }, select: { name: true } }))?.name?.trim() || 'Shaadi Shopping team';
}

export async function recordVersion(tx: Tx, vendorId: string, opts: { reason: string; actorId?: string | null; sourceApplicationId?: string | null }) {
  await tx.$queryRaw`SELECT "id" FROM "vendors" WHERE "id" = ${vendorId} FOR UPDATE`;
  const [{ snapshot }] = await tx.$queryRaw<{ snapshot: unknown }[]>`SELECT vendor_profile_snapshot(${vendorId}) AS "snapshot"`;
  const last = await tx.vendorProfileVersion.findFirst({ where: { vendorId }, orderBy: { version: 'desc' }, select: { version: true, snapshot: true } });
  if (last && JSON.stringify(last.snapshot) === JSON.stringify(snapshot)) return last.version; // nothing public changed
  const version = (last?.version ?? 0) + 1;
  await tx.vendorProfileVersion.create({
    data: { vendorId, version, snapshot: snapshot as Prisma.InputJsonValue, reason: opts.reason, sourceApplicationId: opts.sourceApplicationId ?? null, approvedById: opts.actorId ?? null, approvedByName: await actorName(tx, opts.actorId ?? null) },
  });
  await tx.vendor.update({ where: { id: vendorId }, data: { profileVersion: version } });
  return version;
}

