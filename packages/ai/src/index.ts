// Server-only: keys, provider calls and the usage log. Browser code imports "@actiontokens/ai/catalog".
export * from "./catalog";
export { canStoreKeys, decryptSecret, encryptSecret } from "./crypto";
export type { SqlDb } from "./db";
export { generateImage, type ImageAspect, type ImageRequest, type ImageResult } from "./images";
export {
  classifyKeyError,
  clearChoice,
  keyUsable,
  listChoices,
  listKeys,
  liveModels,
  markKey,
  readKey,
  removeKey,
  saveKey,
  setChoice,
  type ModelChoice,
  type StoredKey,
} from "./keys";
export { hasPrice, priceCall, usdToMicro, type AiTokens } from "./prices";
export {
  dailyBudgetMicroUsd,
  freeBudgetUsedUp,
  freeDailyLimit,
  freeSpentToday,
  freeUsesLeft,
  quotaKindOf,
} from "./quota";
export {
  defaultModel,
  friendlyAiError,
  jobAi,
  platformKey,
  platformProviders,
  refundJobRoute,
  routeForJob,
  runAi,
  type AiCall,
  type AiConfig,
  type AiRequest,
  type JobAi,
  type JobAiRoute,
} from "./run";
export { webSearchText } from "./search";
export {
  completeChat,
  completeStructured,
  completeText,
  logGemini,
  type ChatTurn,
  type TextOptions,
} from "./text";
export { recordAiUsage, type UsageLogger, type UsageRow, type UsageScope } from "./usage";
