-- Turning a digital invitation off and on from the dashboard (30 Dec 2026). A row means the invitation is off. Additive: one new table.
CREATE TABLE "invitation_pauses" (
    "slug" TEXT NOT NULL,
    "pausedById" TEXT,
    "pausedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invitation_pauses_pkey" PRIMARY KEY ("slug")
);
-- Off today through a rule in next.config.ts, which this replaces: it stays off until staff turn it on.
INSERT INTO "invitation_pauses" ("slug") VALUES ('braj-aakriti');
