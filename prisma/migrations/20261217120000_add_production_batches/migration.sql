-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('active', 'completed', 'discarded');

-- AlterEnum
ALTER TYPE "SyncResource" ADD VALUE 'batches';

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "initialCount" INTEGER NOT NULL,
    "initialStage" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'active',
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchTank" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "tankId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchTank_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Batch_organizationId_startedAt_idx" ON "Batch"("organizationId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Batch_organizationId_code_key" ON "Batch"("organizationId", "code");

-- CreateIndex
CREATE INDEX "BatchTank_tankId_startedAt_idx" ON "BatchTank"("tankId", "startedAt");

-- CreateIndex
CREATE INDEX "BatchTank_batchId_idx" ON "BatchTank"("batchId");

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTank" ADD CONSTRAINT "BatchTank_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTank" ADD CONSTRAINT "BatchTank_tankId_fkey" FOREIGN KEY ("tankId") REFERENCES "Tank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One open assignment per tank (progress.md → Production batches). Partial
-- indexes cannot be expressed in schema.prisma; keep this line in future
-- migrations that regenerate BatchTank indexes.
CREATE UNIQUE INDEX "BatchTank_one_open_per_tank" ON "BatchTank"("tankId") WHERE "endedAt" IS NULL;

