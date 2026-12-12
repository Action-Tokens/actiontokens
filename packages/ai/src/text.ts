import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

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
