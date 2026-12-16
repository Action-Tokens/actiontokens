/**
 * What can be chosen: providers, the "slots" (kinds of work) a person picks a model for, the
 * models offered for each, and how usage is shown. Safe in the browser (no keys, no network).
 */

export const PROVIDERS = ["openai", "gemini"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_INFO: Record<
  Provider,
  { label: string; keyUrl: string; keyPlaceholder: string }
> = {
  openai: {
    label: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-…",
  },
  gemini: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    keyPlaceholder: "AIza…",
  },
};

/**
 * One provider and model per slot:
 * - text: writing, form filling, tags
 * - image: AI images and pin silhouettes
 * - agent: the map assistant (needs tool calling, so OpenAI only for now)
 * - map: the map editor's Ask AI (a large strict answer format, so OpenAI only for now)
 * - music: Studio music (Lyria, Google)
 * - video: Studio video (Google)
 */
export const SLOTS = ["text", "image", "agent", "map", "music", "video"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_INFO: Record<Slot, { label: string; hint: string }> = {
  text: { label: "Text", hint: "Writing, form filling and tags" },
  image: { label: "Images", hint: "AI images and pin silhouettes" },
  agent: { label: "Map assistant", hint: "The assistant that places pins on the map" },
  map: { label: "Map editor", hint: "Ask AI in the map editor" },
  music: { label: "Music", hint: "Studio music: clips, songs and live jams" },
  video: { label: "Video", hint: "Studio video" },
};

/** Models offered for each slot, best default first. People may also pick any model their key lists. */
export const CURATED: Record<Provider, Record<Slot, readonly string[]>> = {
  openai: {
    text: ["gpt-5.4-mini", "gpt-4o-mini", "gpt-4o"],
    image: ["gpt-image-2"],
    agent: ["gpt-5.4-mini"],
    map: ["gpt-5.4-mini"],
    music: [],
    video: [],
  },
  gemini: {
    text: ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"],
    image: ["gemini-3.1-flash-image", "gemini-3.1-flash-lite-image", "gemini-3-pro-image"],
    // Offered only once it passes a test against the editor's answer format.
    agent: [],
    map: [],
    music: ["lyria-3-clip-preview", "lyria-3-pro-preview"],
    video: ["gemini-omni-1.1-flash"],
  },
};

/** Whether a provider can serve a slot at all. */
export const providerServes = (provider: Provider, slot: Slot) =>
  CURATED[provider][slot].length > 0;

/**
 * Whether a model id from a provider's live model list fits a slot. The live list is long and
 * includes audio, embedding and video models; this keeps the ones that make sense.
 */
export function modelFitsSlot(provider: Provider, id: string, slot: Slot): boolean {
  if (slot === "agent" || slot === "map" || slot === "music" || slot === "video")
    return CURATED[provider][slot].includes(id);
  const isImage =
    provider === "openai" ? /^(gpt-image|dall-e)/.test(id) : /image|nano-banana/.test(id);
  if (slot === "image") return isImage;
  if (isImage) return false;
  const skip =
    /(embed|tts|audio|realtime|transcribe|whisper|moderation|live|search|computer|robotics|deep-research|omni|genie|antigravity|decision|codex|instruct|babbage|davinci|sora|veo|lyria)/;
  if (skip.test(id)) return false;
  return provider === "openai" ? /^(gpt-|o\d)/.test(id) : id.startsWith("gemini-");
}

/** One credit is this many millionths of a US dollar (1 credit = $0.001). */
export const CREDIT_MICRO_USD = 1_000;
export const toCredits = (costMicroUsd: number) => costMicroUsd / CREDIT_MICRO_USD;

/** How an operation is named in the usage history. */
export const OPERATION_LABELS: Record<string, string> = {
  "ai.fill": "Fill a form",
  "ai.text": "Write a field",
  "ai.image": "AI image",
  "ai.enhance": "Enhance description",
  "silhouette.draw": "Pin silhouette",
  "silhouette.enhance": "Enhance silhouette",
  "tags.generate": "Suggest tags",
  "agent.run": "Map assistant",
  "agent.web": "Map assistant: tags for its pins",
  "agent.events": "Event finder: search",
  "map.plan": "Map editor: plan",
  "map.edit": "Map editor: edits",
  "map.look": "Map editor: look at the map",
  "studio.image": "Studio image",
  "studio.video": "Studio video",
  "studio.text": "Studio writing",
  "studio.music": "Studio music",
  "studio.live": "Studio live music",
};
export const operationLabel = (op: string) => OPERATION_LABELS[op] ?? op;

/** Where a call's key came from. */
export type KeySource = "user" | "platform";

/** A saved key's state, as the settings screen shows it. */
export type KeyStatus = "ok" | "invalid" | "no_credits" | "error";
export const KEY_STATUS_LABEL: Record<KeyStatus, string> = {
  ok: "Working",
  invalid: "Invalid key",
  no_credits: "Out of credits",
  error: "Couldn't check",
};

/** The kinds of free daily use (docs/ai): what the free allowance counts. */
export const QUOTA_KINDS = ["text", "image", "musicClip", "musicSong", "video"] as const;
export type QuotaKind = (typeof QUOTA_KINDS)[number];
export const QUOTA_LABEL: Record<QuotaKind, string> = {
  text: "AI text uses",
  image: "AI images",
  musicClip: "music clips",
  musicSong: "songs",
  video: "videos",
};
/** Kinds that cost real money per run: they also need a verified email and count toward the daily budget. */
export const PREMIUM_QUOTA: readonly QuotaKind[] = ["musicClip", "musicSong", "video"];
export const isPremiumQuota = (kind: QuotaKind) => PREMIUM_QUOTA.includes(kind);
