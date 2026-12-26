-- Content desk (26 Dec 2026): connected social accounts and one queue for Instagram, Facebook and blog items.
-- New tables only; nothing existing changes (content_items.blogId points at blogs, removed with its article).
CREATE TYPE "ContentChannel" AS ENUM ('INSTAGRAM', 'FACEBOOK', 'BLOG');
CREATE TYPE "ContentItemStatus" AS ENUM ('DRAFT', 'APPROVED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'CANCELLED');

CREATE TABLE "social_accounts" (
    "id" TEXT NOT NULL,
    "platform" "ContentChannel" NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "tokenSavedAt" TIMESTAMP(3),
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "social_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "social_accounts_platform_externalId_key" ON "social_accounts"("platform", "externalId");

CREATE TABLE "content_items" (
    "id" TEXT NOT NULL,
    "channel" "ContentChannel" NOT NULL,
    "caption" TEXT NOT NULL,
    "imageUrls" TEXT[],
    "videoUrl" TEXT,
    "blogId" TEXT,
    "status" "ContentItemStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduledFor" TIMESTAMP(3),
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "externalId" TEXT,
    "permalink" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "content_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "content_items_blogId_key" ON "content_items"("blogId");
CREATE INDEX "content_items_status_scheduledFor_idx" ON "content_items"("status", "scheduledFor");
CREATE INDEX "content_items_channel_status_idx" ON "content_items"("channel", "status");
ALTER TABLE "content_items" ADD CONSTRAINT "content_items_blogId_fkey" FOREIGN KEY ("blogId") REFERENCES "blogs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
