-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN "webSearchEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AppConfig" ADD COLUMN "searxngBaseUrl" TEXT NOT NULL DEFAULT 'http://127.0.0.1:8000';
ALTER TABLE "AppConfig" ADD COLUMN "webSearchAmount" TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE "AppConfig" ADD COLUMN "webSearchRegionMode" TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE "AppConfig" ADD COLUMN "webSearchRegion" TEXT;
ALTER TABLE "AppConfig" ADD COLUMN "webSearchSafeSearch" INTEGER NOT NULL DEFAULT 1;
