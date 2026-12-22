ALTER TABLE "Category"
  ADD COLUMN "coverImageKey" TEXT,
  ADD COLUMN "bannerImageKey" TEXT,
  ADD COLUMN "imageAlt" TEXT,
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "showInMenu" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "showOnHome" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "seoTitle" TEXT,
  ADD COLUMN "seoDescription" TEXT;

CREATE INDEX "Category_sortOrder_idx" ON "Category"("sortOrder");
