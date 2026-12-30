-- The RSVP form on an event's digital invitation (30 Dec 2026): which invitation belongs to the event, and whether it takes replies.
-- Replies are saved as the event's guests. Additive: two new columns, nothing existing changes.
ALTER TABLE "weddings" ADD COLUMN "invitationSlug" TEXT,
ADD COLUMN "invitationRsvpOpen" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "weddings_invitationSlug_key" ON "weddings"("invitationSlug");
