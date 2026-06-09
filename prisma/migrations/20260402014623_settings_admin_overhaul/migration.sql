-- CreateTable
CREATE TABLE "AppConfig" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "globalSystemPrompt" TEXT NOT NULL DEFAULT '',
    "defaultTheme" TEXT,
    "autoRebootEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoRebootHours" INTEGER NOT NULL DEFAULT 24,
    "autoRebootMinute" INTEGER NOT NULL DEFAULT 0,
    "lastAutoRebootAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Memory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Memory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "defaultModel" TEXT,
    "ollamaBaseUrlOverride" TEXT,
    "theme" TEXT,
    "systemPrompt" TEXT,
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_User" ("createdAt", "defaultModel", "displayName", "email", "id", "isAdmin", "ollamaBaseUrlOverride", "passwordHash", "updatedAt") SELECT "createdAt", "defaultModel", "displayName", "email", "id", "isAdmin", "ollamaBaseUrlOverride", "passwordHash", "updatedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Memory_userId_createdAt_idx" ON "Memory"("userId", "createdAt");
