-- The client's food menu (2 Jan 2027, Client OS). Additive only: two new tables and one enum; no existing row or table changes.
-- CreateEnum
CREATE TYPE "FoodMenuStatus" AS ENUM ('CHOOSING', 'SENT', 'CHANGES_ASKED', 'CONFIRMED');

-- CreateTable
CREATE TABLE "food_menu_cards" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "included" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "food_menu_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_menus" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "weddingEventId" TEXT,
    "name" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "included" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "openedEarly" BOOLEAN NOT NULL DEFAULT false,
    "lastDaysBefore" INTEGER NOT NULL DEFAULT 10,
    "status" "FoodMenuStatus" NOT NULL DEFAULT 'CHOOSING',
    "picks" JSONB NOT NULL DEFAULT '{}',
    "request" TEXT,
    "teamNote" TEXT,
    "changeRequest" TEXT,
    "sentAt" TIMESTAMP(3),
    "sentById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "food_menus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "food_menu_cards_businessId_name_key" ON "food_menu_cards"("businessId", "name");

-- CreateIndex
CREATE INDEX "food_menu_cards_businessId_idx" ON "food_menu_cards"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "food_menus_weddingId_weddingEventId_key" ON "food_menus"("weddingId", "weddingEventId");

-- AddForeignKey
ALTER TABLE "food_menu_cards" ADD CONSTRAINT "food_menu_cards_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_menus" ADD CONSTRAINT "food_menus_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_menus" ADD CONSTRAINT "food_menus_weddingEventId_fkey" FOREIGN KEY ("weddingEventId") REFERENCES "wedding_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
