-- CreateTable
CREATE TABLE "world_plots" (
    "number" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "gridX" INTEGER NOT NULL,
    "gridY" INTEGER NOT NULL,
    "ownerWallet" TEXT,
    "imageUrl" TEXT,
    "facades" JSONB,
    "status" TEXT NOT NULL DEFAULT 'owned',
    "checkedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_plots_pkey" PRIMARY KEY ("number")
);

-- CreateIndex
CREATE UNIQUE INDEX "world_plots_code_issuer_key" ON "world_plots"("code", "issuer");

-- CreateIndex
CREATE INDEX "world_plots_ownerWallet_idx" ON "world_plots"("ownerWallet");

-- CreateTable
CREATE TABLE "world_subplots" (
    "plotNumber" INTEGER NOT NULL,
    "index" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "price" DECIMAL(20,7),
    "asset" TEXT,
    "termDays" INTEGER,
    "tenantWallet" TEXT,
    "tenantName" TEXT,
    "endsAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_subplots_pkey" PRIMARY KEY ("plotNumber","index")
);
