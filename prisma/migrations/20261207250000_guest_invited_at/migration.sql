-- When a guest was last invited or reminded on WhatsApp from the app (7 Dec 2026). One empty column; no existing row changes.
ALTER TABLE "guests" ADD COLUMN "invitedAt" TIMESTAMP(3);
