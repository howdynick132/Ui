-- AlterTable
ALTER TABLE "User" ADD COLUMN "webSearchAutonomy" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "webSearchFrequency" TEXT NOT NULL DEFAULT 'normal';
