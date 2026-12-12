import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

import { AppError, ErrorCodes } from "@actiontokens/errors";

import type { AiCall } from "./run";

export type TextOptions = {
  /** The output limit (on OpenAI reasoning models it covers the thinking too). */
  maxTokens?: number;
  temperature?: number;
};

type GeminiUsage = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
};

/** Gemini bills thinking as output, but counts it apart from the answer. */
export function logGemini(ai: AiCall, u: GeminiUsage | undefined, started: number, images = 0) {
  return ai.log(
    {
      input: u?.promptTokenCount ?? 0,
      cachedInput: u?.cachedContentTokenCount ?? 0,
      output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      reasoning: u?.thoughtsTokenCount ?? 0,
      images,
    },
    { durationMs: Date.now() - started },
  );
}

/** One system + user message in, plain text out, with the call's provider; logs its usage. */
export async function completeText(
  ai: AiCall,
  system: string,
  user: string,
  opts: TextOptions = {},
): Promise<string> {
  const started = Date.now();
  if (ai.provider === "openai") {
    const res = await new OpenAI({ apiKey: ai.apiKey }).responses.create({
      model: ai.model,
      input: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      ...(opts.maxTokens ? { max_output_tokens: opts.maxTokens } : {}),
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    });
    const u = res.usage;
    await ai.log(
      {
        input: u?.input_tokens ?? 0,
        cachedInput: u?.input_tokens_details?.cached_tokens ?? 0,
        output: u?.output_tokens ?? 0,
        reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
      },
      { durationMs: Date.now() - started },
    );
    return res.output_text.trim();
  }
  const res = await new GoogleGenAI({ apiKey: ai.apiKey }).models.generateContent({
    model: ai.model,
    contents: user,
    config: {
      systemInstruction: system,
      ...(opts.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}),
      ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    },
  });
  await logGemini(ai, res.usageMetadata, started);
  return (res.text ?? "").trim();
}

/**
 * A form filled in as structured data, with the call's provider. Null when the model returned
 * nothing that fits the schema; logs its usage.
 */
export async function completeStructured<S extends z.ZodType>(
  ai: AiCall,
  input: { system: string; user: string; schema: S },
): Promise<z.infer<S> | null> {
  const started = Date.now();
  if (ai.provider === "openai") {
    const res = await new OpenAI({ apiKey: ai.apiKey }).responses.parse({
      model: ai.model,
      input: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
      text: { format: zodTextFormat(input.schema, "form") },
    });
    const u = res.usage;
    await ai.log(
      {
        input: u?.input_tokens ?? 0,
        cachedInput: u?.input_tokens_details?.cached_tokens ?? 0,
        output: u?.output_tokens ?? 0,
        reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
      },
      { durationMs: Date.now() - started },
    );
    return (res.output_parsed as z.infer<S> | null) ?? null;
  }
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(input.schema) as Record<
    string,
    unknown
  >;
  const res = await new GoogleGenAI({ apiKey: ai.apiKey }).models.generateContent({
    model: ai.model,
    contents: input.user,
    config: {
      systemInstruction: input.system,
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema,
    },
  });
  await logGemini(ai, res.usageMetadata, started);
  try {
    const parsed = input.schema.safeParse(JSON.parse(res.text ?? ""));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** One turn of a conversation for `completeChat`; a user turn may carry a picture (data URL). */
export type ChatTurn = { role: "user" | "assistant"; text: string; image?: string };

/**
 * A strict structured answer to a conversation (OpenAI only): the map editor's Ask AI, whose
 * answer format is large and exact. Throws AI_GENERATION_FAILED when nothing usable comes back;
 * logs its usage.
 */
export async function completeChat<S extends z.ZodType>(
  ai: AiCall,
  input: {
    system: string;
    turns: ChatTurn[];
    schema: S;
    name: string;
    maxTokens?: number;
    reasoning?: "low" | "medium" | "high";
  },
): Promise<z.infer<S>> {
  if (ai.provider !== "openai")
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "This needs an OpenAI key (Gemini isn't supported here yet).",
    });
  const started = Date.now();
  const res = await new OpenAI({ apiKey: ai.apiKey }).responses.parse({
    model: ai.model,
    input: [
      { role: "system", content: input.system },
      ...input.turns.map((t) =>
        t.role === "assistant"
          ? { role: "assistant" as const, content: t.text }
          : {
              role: "user" as const,
              content: [
                { type: "input_text" as const, text: t.text },
                ...(t.image
                  ? [{ type: "input_image" as const, image_url: t.image, detail: "high" as const }]
                  : []),
              ],
            },
      ),
    ],
    text: { format: zodTextFormat(input.schema, input.name) },
    ...(input.maxTokens ? { max_output_tokens: input.maxTokens } : {}),
    ...(input.reasoning ? { reasoning: { effort: input.reasoning } } : {}),
  });
  const u = res.usage;
  await ai.log(
    {
      input: u?.input_tokens ?? 0,
      cachedInput: u?.input_tokens_details?.cached_tokens ?? 0,
      output: u?.output_tokens ?? 0,
      reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
    },
    { durationMs: Date.now() - started },
  );
  if (!res.output_parsed)
    throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
      message: "The AI didn't return a usable answer.",
    });
  return res.output_parsed as z.infer<S>;
}
