-- What staff get ready on a lead before the booking is paid for (30 Dec 2026): whose event it is and its digital invitation. Applied to
-- the event the moment it is created. Additive: one new table, nothing existing changes.
CREATE TABLE "event_preparations" (
    "id" TEXT NOT NULL,
    "leadId" TEXT,
    "enquiryId" TEXT,
    "consultationId" TEXT,
    "brideName" TEXT,
    "groomName" TEXT,
    "invitationSlug" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "event_preparations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_preparations_one_source" CHECK (num_nonnulls("leadId", "enquiryId", "consultationId") = 1)
);
CREATE UNIQUE INDEX "event_preparations_leadId_key" ON "event_preparations"("leadId");
CREATE UNIQUE INDEX "event_preparations_enquiryId_key" ON "event_preparations"("enquiryId");
CREATE UNIQUE INDEX "event_preparations_consultationId_key" ON "event_preparations"("consultationId");
CREATE UNIQUE INDEX "event_preparations_invitationSlug_key" ON "event_preparations"("invitationSlug");
ALTER TABLE "event_preparations" ADD CONSTRAINT "event_preparations_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_preparations" ADD CONSTRAINT "event_preparations_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_preparations" ADD CONSTRAINT "event_preparations_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
