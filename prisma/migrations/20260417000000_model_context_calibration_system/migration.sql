-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN "autoModelContextEnabled" BOOLEAN NOT NULL DEFAULT true;
-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN "manualModelNumCtx" INTEGER NOT NULL DEFAULT 8192;
-- AlterTable
ALTER TABLE "AppConfig" ADD COLUMN "maxConcurrentChatStreams" INTEGER NOT NULL DEFAULT 4;

-- CreateTable
CREATE TABLE "ModelContextCalibration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "modelName" TEXT NOT NULL,
    "ollamaBaseUrl" TEXT NOT NULL,
    "calibrationSchemaVersion" INTEGER NOT NULL,
    "baselineNumCtx" INTEGER NOT NULL DEFAULT 256,
    "bytesVram256" BIGINT NOT NULL,
    "bytesRam256" BIGINT NOT NULL,
    "probeNumCtx" INTEGER,
    "bytesVramProbe" BIGINT,
    "bytesRamProbe" BIGINT,
    "recommendedNumCtx" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ModelContextCalibration_modelName_ollamaBaseUrl_key" ON "ModelContextCalibration"("modelName", "ollamaBaseUrl");
