-- Vendor registration plan, PR 2 (8 Dec 2026): every photo, menu card and video of a registration gets its own review.
-- Listings are NOT touched: what is public today stays public.

CREATE TYPE "ApplicationMediaKind" AS ENUM ('PHOTO', 'MENU', 'VIDEO');
CREATE TYPE "MediaReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "vendor_application_media" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" "ApplicationMediaKind" NOT NULL,
    "url" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "status" "MediaReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "isCover" BOOLEAN NOT NULL DEFAULT false,
    "reviewedById" TEXT,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendor_application_media_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vendor_application_media_applicationId_kind_url_key" ON "vendor_application_media"("applicationId", "kind", "url");
CREATE INDEX "vendor_application_media_applicationId_position_idx" ON "vendor_application_media"("applicationId", "position");
-- At most one cover per application.
CREATE UNIQUE INDEX "vendor_application_media_one_cover" ON "vendor_application_media"("applicationId") WHERE "isCover";

ALTER TABLE "vendor_application_media" ADD CONSTRAINT "vendor_application_media_applicationId_fkey"
    FOREIGN KEY ("applicationId") REFERENCES "vendor_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Fill in what existing registrations uploaded. A registration that already made a listing (it has a vendorId) had its photos
-- and video published at approval: they are marked APPROVED. Everything else waits for review. Menu cards were never published
-- and wait too.
INSERT INTO "vendor_application_media" ("id", "applicationId", "kind", "url", "position", "status")
SELECT gen_random_uuid()::text, a."id", 'PHOTO', p.url, p.pos::int,
       CASE WHEN a."vendorId" IS NOT NULL THEN 'APPROVED'::"MediaReviewStatus" ELSE 'PENDING'::"MediaReviewStatus" END
FROM "vendor_applications" a
CROSS JOIN LATERAL (
    SELECT trim(u) AS url, min(o) AS pos
    FROM unnest(array_prepend(a."coverImage", a."portfolioImages")) WITH ORDINALITY AS t(u, o)
    WHERE trim(u) <> ''
    GROUP BY trim(u)
) p
ON CONFLICT DO NOTHING;

INSERT INTO "vendor_application_media" ("id", "applicationId", "kind", "url", "position", "status")
SELECT gen_random_uuid()::text, a."id", 'MENU', trim(m.u), m.o::int, 'PENDING'
FROM "vendor_applications" a
CROSS JOIN LATERAL unnest(a."foodMenuImages") WITH ORDINALITY AS m(u, o)
WHERE trim(m.u) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO "vendor_application_media" ("id", "applicationId", "kind", "url", "position", "status")
SELECT gen_random_uuid()::text, a."id", 'VIDEO', trim(a."tourVideo"), 0,
       CASE WHEN a."vendorId" IS NOT NULL THEN 'APPROVED'::"MediaReviewStatus" ELSE 'PENDING'::"MediaReviewStatus" END
FROM "vendor_applications" a
WHERE trim(a."tourVideo") <> ''
ON CONFLICT DO NOTHING;

-- The cover: the first photo, as the listing was published (lib/vendor/listing.ts listingPhotos).
UPDATE "vendor_application_media" m SET "isCover" = true
FROM (
    SELECT DISTINCT ON ("applicationId") "id" FROM "vendor_application_media"
    WHERE "kind" = 'PHOTO' AND "status" <> 'REJECTED'
    ORDER BY "applicationId", "position", "id"
) first_photo
WHERE m."id" = first_photo."id";
