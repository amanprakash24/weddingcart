-- A listing's old web addresses (24 Dec 2026). The team can change a listing's address in the admin; the old address is kept
-- here and forwards permanently to the current one. Additive: one new table. No existing row changes.
CREATE TABLE "vendor_slug_redirects" (
    "id" TEXT NOT NULL,
    "oldSlug" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "changedById" TEXT,
    "changedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendor_slug_redirects_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vendor_slug_redirects_oldSlug_key" ON "vendor_slug_redirects"("oldSlug");
CREATE INDEX "vendor_slug_redirects_vendorId_idx" ON "vendor_slug_redirects"("vendorId");

ALTER TABLE "vendor_slug_redirects" ADD CONSTRAINT "vendor_slug_redirects_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
