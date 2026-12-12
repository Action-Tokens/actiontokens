-- Daily event finder: watches (an organization + an area) and the events they pinned.
CREATE TABLE "event_watches" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "areaName" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radiusKm" DOUBLE PRECISION NOT NULL,
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "maxPinsPerRun" INTEGER NOT NULL DEFAULT 10,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Chicago',
    "runHour" INTEGER NOT NULL DEFAULT 6,
    "claimLimit" INTEGER NOT NULL DEFAULT 0,
    "autoCollect" BOOLEAN NOT NULL DEFAULT false,
    "layerId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRunAt" TIMESTAMP(3),
    "lastRunSummary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_watches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "found_events" (
    "id" TEXT NOT NULL,
    "watchId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "venueName" TEXT,
    "address" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "gPlaceId" TEXT,
    "url" TEXT,
    "pinId" TEXT,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "found_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "event_watches_active_nextRunAt_idx" ON "event_watches"("active", "nextRunAt");
CREATE INDEX "event_watches_organizationId_idx" ON "event_watches"("organizationId");
CREATE UNIQUE INDEX "found_events_organizationId_fingerprint_key" ON "found_events"("organizationId", "fingerprint");
CREATE INDEX "found_events_watchId_createdAt_idx" ON "found_events"("watchId", "createdAt");
CREATE INDEX "found_events_organizationId_startDate_idx" ON "found_events"("organizationId", "startDate");

ALTER TABLE "event_watches" ADD CONSTRAINT "event_watches_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_watches" ADD CONSTRAINT "event_watches_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "pin_layers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "found_events" ADD CONSTRAINT "found_events_watchId_fkey" FOREIGN KEY ("watchId") REFERENCES "event_watches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
