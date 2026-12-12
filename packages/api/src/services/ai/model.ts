import type { z } from "zod";

import {
  completeStructured,
  completeText,
  generateImage,
  type AiCall,
  type ImageAspect,
} from "@actiontokens/ai";
import { AppError, ErrorCodes } from "@actiontokens/errors";

export type ImageSize = "1024x1024" | "1536x1024" | "1024x1536";

/** The four things the portal asks an AI for. Tests pass a fake. */
export type AiModel = {
  /** A form filled in as structured data; null when the model returned nothing usable. */
  fill: <S extends z.ZodType>(input: {
    system: string;
    user: string;
    schema: S;
  }) => Promise<z.infer<S> | null>;
  write: (input: { system: string; user: string }) => Promise<string>;
  /** PNG bytes, or null when no image came back. */
  image: (input: {
    prompt: string;
    size: ImageSize;
    quality?: "low" | "medium";
  }) => Promise<Buffer | null>;
  /** A picture redrawn from reference pictures (PNG, JPG or WebP); PNG bytes, or null. */
  edit: (input: {
    prompt: string;
    images: { bytes: Buffer; type: string }[];
  }) => Promise<Buffer | null>;
};

const ASPECT: Record<ImageSize, ImageAspect> = {
  "1024x1024": "square",
  "1536x1024": "landscape",
  "1024x1536": "portrait",
};

/**
 * The AI model for one resolved call (whose key and model `runAi` chose: the person's own, or the
 * free allowance): OpenAI or Gemini, with every call logged.
 */
export function modelFor(ai: AiCall): AiModel {
  return {
    fill: (input) => completeStructured(ai, input),
    write: ({ system, user }) => completeText(ai, system, user),
    async image({ prompt, size, quality }) {
      try {
        const out = await generateImage(ai, { prompt, aspect: ASPECT[size], quality });
        return out.bytes;
      } catch (error) {
        if (error instanceof Error && error.message === "No image came back") return null;
        throw error;
      }
    },
    async edit({ prompt, images }) {
      try {
        const out = await generateImage(ai, {
          prompt,
          aspect: "square",
          quality: "low",
          references: images.map((i) => ({ bytes: i.bytes, mimeType: i.type })),
        });
        return out.bytes;
      } catch (error) {
        if (error instanceof Error && error.message === "No image came back") return null;
        throw error;
      }
    },
  };
}

export const aiNotSetUp = () =>
  new AppError(ErrorCodes.CONFIG_MISSING, { message: "AI help isn't switched on yet." });
