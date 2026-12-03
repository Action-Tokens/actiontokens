-- CreateTable
CREATE TABLE "world_builds" (
    "plotNumber" INTEGER NOT NULL,
    "pieces" JSONB NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_builds_pkey" PRIMARY KEY ("plotNumber")
);
