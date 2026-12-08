-- Phase 2 automation: auto-complete rules (ChecklistItem.auto*), automatic
-- flags (RiskItem/ActionItem.autoKey), project status reports, sprint retros.
-- Purely additive: new nullable/defaulted columns and new tables only.

-- AlterTable
ALTER TABLE "ActionItem" ADD COLUMN     "autoKey" TEXT;

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN     "autoOptOut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoRule" TEXT,
ADD COLUMN     "autoSnapshot" JSONB;

-- AlterTable
ALTER TABLE "RiskItem" ADD COLUMN     "autoKey" TEXT;

-- CreateTable
CREATE TABLE "StatusReport" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "commentary" TEXT,
    "data" JSONB NOT NULL,
    "docx" BYTEA NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Retro" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sprintId" TEXT,
    "title" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "columns" TEXT[],
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "summary" JSONB,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Retro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetroCard" (
    "id" TEXT NOT NULL,
    "retroId" TEXT NOT NULL,
    "column" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "authorName" TEXT,
    "authorKey" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "actionItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetroCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetroVote" (
    "id" TEXT NOT NULL,
    "retroId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "voterKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetroVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetroRating" (
    "id" TEXT NOT NULL,
    "retroId" TEXT NOT NULL,
    "voterKey" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,

    CONSTRAINT "RetroRating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatusReport_projectId_createdAt_idx" ON "StatusReport"("projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Retro_token_key" ON "Retro"("token");

-- CreateIndex
CREATE INDEX "Retro_projectId_idx" ON "Retro"("projectId");

-- CreateIndex
CREATE INDEX "RetroCard_retroId_idx" ON "RetroCard"("retroId");

-- CreateIndex
CREATE INDEX "RetroVote_retroId_voterKey_idx" ON "RetroVote"("retroId", "voterKey");

-- CreateIndex
CREATE UNIQUE INDEX "RetroVote_cardId_voterKey_key" ON "RetroVote"("cardId", "voterKey");

-- CreateIndex
CREATE UNIQUE INDEX "RetroRating_retroId_voterKey_key" ON "RetroRating"("retroId", "voterKey");

-- CreateIndex
CREATE UNIQUE INDEX "ActionItem_projectId_autoKey_key" ON "ActionItem"("projectId", "autoKey");

-- CreateIndex
CREATE UNIQUE INDEX "RiskItem_projectId_autoKey_key" ON "RiskItem"("projectId", "autoKey");

-- AddForeignKey
ALTER TABLE "StatusReport" ADD CONSTRAINT "StatusReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Retro" ADD CONSTRAINT "Retro_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Retro" ADD CONSTRAINT "Retro_sprintId_fkey" FOREIGN KEY ("sprintId") REFERENCES "Sprint"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetroCard" ADD CONSTRAINT "RetroCard_retroId_fkey" FOREIGN KEY ("retroId") REFERENCES "Retro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetroCard" ADD CONSTRAINT "RetroCard_actionItemId_fkey" FOREIGN KEY ("actionItemId") REFERENCES "ActionItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetroVote" ADD CONSTRAINT "RetroVote_retroId_fkey" FOREIGN KEY ("retroId") REFERENCES "Retro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetroVote" ADD CONSTRAINT "RetroVote_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "RetroCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetroRating" ADD CONSTRAINT "RetroRating_retroId_fkey" FOREIGN KEY ("retroId") REFERENCES "Retro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

