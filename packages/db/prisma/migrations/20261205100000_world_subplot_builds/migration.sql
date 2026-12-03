-- CreateTable
CREATE TABLE "world_subplot_builds" (
    "plotNumber" INTEGER NOT NULL,
    "index" INTEGER NOT NULL,
    "pieces" JSONB NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_subplot_builds_pkey" PRIMARY KEY ("plotNumber","index")
);
