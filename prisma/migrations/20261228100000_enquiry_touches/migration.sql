-- Enquiry source tracking (Phase 1a, 28 Dec 2026). Additive: two enums and one new child table; no existing table changes.
-- Where the website visit behind a new Lead / Consultation / Enquiry came from. Marketing data only (never referral or
-- commission evidence). Older records keep no rows and read as "Unrecorded".

CREATE TYPE "EnquiryTouchKind" AS ENUM ('FIRST', 'LAST_NON_DIRECT');

CREATE TYPE "EnquiryChannel" AS ENUM ('PARTNER', 'CAMPAIGN', 'SOCIAL', 'ORGANIC_SEARCH', 'REFERRAL', 'DIRECT');

CREATE TABLE "enquiry_touches" (
    "id" TEXT NOT NULL,
    "kind" "EnquiryTouchKind" NOT NULL,
    "leadId" TEXT,
    "consultationId" TEXT,
    "enquiryId" TEXT,
    "channel" "EnquiryChannel" NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "landingPath" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "hasGclid" BOOLEAN NOT NULL DEFAULT false,
    "referrerHost" TEXT,
    "partnerCode" TEXT,
    "growthPartnerId" TEXT,
    "touchedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enquiry_touches_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "enquiry_touches_channel_createdAt_idx" ON "enquiry_touches"("channel", "createdAt");

CREATE INDEX "enquiry_touches_utmCampaign_idx" ON "enquiry_touches"("utmCampaign");

CREATE INDEX "enquiry_touches_growthPartnerId_idx" ON "enquiry_touches"("growthPartnerId");

CREATE UNIQUE INDEX "enquiry_touches_leadId_kind_key" ON "enquiry_touches"("leadId", "kind");

CREATE UNIQUE INDEX "enquiry_touches_consultationId_kind_key" ON "enquiry_touches"("consultationId", "kind");

CREATE UNIQUE INDEX "enquiry_touches_enquiryId_kind_key" ON "enquiry_touches"("enquiryId", "kind");

ALTER TABLE "enquiry_touches" ADD CONSTRAINT "enquiry_touches_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "enquiry_touches" ADD CONSTRAINT "enquiry_touches_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "enquiry_touches" ADD CONSTRAINT "enquiry_touches_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "enquiry_touches" ADD CONSTRAINT "enquiry_touches_growthPartnerId_fkey" FOREIGN KEY ("growthPartnerId") REFERENCES "growth_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Exactly one record per touch.
ALTER TABLE "enquiry_touches" ADD CONSTRAINT "enquiry_touches_one_parent" CHECK (num_nonnulls("leadId", "consultationId", "enquiryId") = 1);
