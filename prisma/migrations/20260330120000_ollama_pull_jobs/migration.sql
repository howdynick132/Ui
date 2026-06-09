-- CreateTable
CREATE TABLE "OllamaPullJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "modelName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pulling',
    "progress" REAL NOT NULL DEFAULT 0,
    "completedBytes" INTEGER,
    "totalBytes" INTEGER,
    "startedById" TEXT NOT NULL,
    "error" TEXT,
    "lastLine" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "OllamaPullJob_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "OllamaPullJob_status_createdAt_idx" ON "OllamaPullJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "OllamaPullJob_createdAt_idx" ON "OllamaPullJob"("createdAt");
