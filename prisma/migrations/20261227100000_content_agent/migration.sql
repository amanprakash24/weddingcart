-- Content desk, drafting agent (27 Dec 2026): brand, the agent's brief, reject with a reason, revisions.
ALTER TYPE "ContentItemStatus" ADD VALUE 'REJECTED';

CREATE TYPE "ContentBrand" AS ENUM ('SHAADI_SHOPPING', 'VIVAH_OS');

ALTER TABLE "content_items"
  ADD COLUMN "brand" "ContentBrand" NOT NULL DEFAULT 'SHAADI_SHOPPING',
  ADD COLUMN "brief" JSONB,
  ADD COLUMN "batchId" TEXT,
  ADD COLUMN "rejectReason" TEXT,
  ADD COLUMN "rejectedAt" TIMESTAMP(3),
  ADD COLUMN "revisionOfId" TEXT;

CREATE INDEX "content_items_batchId_idx" ON "content_items"("batchId");

ALTER TABLE "content_items" ADD CONSTRAINT "content_items_revisionOfId_fkey" FOREIGN KEY ("revisionOfId") REFERENCES "content_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
