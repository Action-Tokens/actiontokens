-- Welcome window (ported from Wadzzo): Apple Hide My Email accounts confirm a real email with a code,
-- and a hidden address can sign in to the account that owns that real email. Additive only.
ALTER TABLE "users" ADD COLUMN "contactEmail" TEXT;
ALTER TABLE "users" ADD COLUMN "onboardedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "termsVersion" TEXT;

CREATE UNIQUE INDEX "users_contactEmail_key" ON "users"("contactEmail");

CREATE TABLE "email_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_codes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "email_codes_userId_createdAt_idx" ON "email_codes"("userId", "createdAt");

CREATE TABLE "email_aliases" (
    "email" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_aliases_pkey" PRIMARY KEY ("email")
);

CREATE INDEX "email_aliases_userId_idx" ON "email_aliases"("userId");

ALTER TABLE "email_codes" ADD CONSTRAINT "email_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_aliases" ADD CONSTRAINT "email_aliases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
