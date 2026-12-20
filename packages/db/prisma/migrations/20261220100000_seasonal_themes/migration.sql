-- Seasonal themes: the Christmas and New Year decorations an admin switches on, with their dates.
CREATE TABLE "seasonal_themes" (
    "platformId" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seasonal_themes_pkey" PRIMARY KEY ("platformId","theme")
);
