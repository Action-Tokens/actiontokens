-- AI providers and usage (docs/ai): people's own encrypted OpenAI / Gemini keys and model
-- choices, a log of every AI call with its cost, and free daily counters for music and video.
-- Additive only.
ALTER TABLE "ai_usage" ADD COLUMN "musicClip" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ai_usage" ADD COLUMN "musicSong" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ai_usage" ADD COLUMN "video" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ai_calls" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'openai',
    "keySource" TEXT NOT NULL DEFAULT 'platform',
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "reasoningTokens" INTEGER NOT NULL DEFAULT 0,
    "images" INTEGER NOT NULL DEFAULT 0,
    "units" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error" TEXT,
    "jobId" TEXT,
    "generationId" TEXT,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_provider_keys" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "encryptedKey" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "statusMessage" TEXT,
    "checkedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "models" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_provider_keys_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_model_choices" (
    "userId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_model_choices_pkey" PRIMARY KEY ("userId","slot")
);

CREATE INDEX "ai_calls_userId_createdAt_idx" ON "ai_calls"("userId", "createdAt");
CREATE INDEX "ai_calls_createdAt_idx" ON "ai_calls"("createdAt");
CREATE INDEX "ai_calls_jobId_idx" ON "ai_calls"("jobId");
CREATE UNIQUE INDEX "ai_provider_keys_userId_provider_key" ON "ai_provider_keys"("userId", "provider");

ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_provider_keys" ADD CONSTRAINT "ai_provider_keys_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_model_choices" ADD CONSTRAINT "ai_model_choices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
