-- Custom maps: the map editor's maps and their published versions.

-- CreateTable
CREATE TABLE "custom_maps" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "template" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "draftRev" INTEGER NOT NULL DEFAULT 0,
    "draftUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "draftUpdatedBy" TEXT,
    "published" JSONB,
    "publishedVersion" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "publishedBy" TEXT,
    "isLive" BOOLEAN NOT NULL DEFAULT false,
    "thumbnailUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_map_versions" (
    "id" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "doc" JSONB NOT NULL,
    "built" JSONB NOT NULL,
    "note" TEXT,
    "publishedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_map_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "custom_maps_organizationId_idx" ON "custom_maps"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "custom_map_versions_mapId_version_key" ON "custom_map_versions"("mapId", "version");

-- One live map per owner (an organization, or the site for organizationId NULL). Prisma can't express this.
CREATE UNIQUE INDEX "custom_maps_one_live_per_owner" ON "custom_maps" (COALESCE("organizationId", '')) WHERE "isLive";

-- AddForeignKey
ALTER TABLE "custom_maps" ADD CONSTRAINT "custom_maps_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_map_versions" ADD CONSTRAINT "custom_map_versions_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "custom_maps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "map_style_jobs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "payload" JSONB NOT NULL,
    "result" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "map_style_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "map_style_jobs_userId_createdAt_idx" ON "map_style_jobs"("userId", "createdAt");
