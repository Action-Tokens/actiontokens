import OpenAI from "openai";

import type { AiCall, JobAi } from "@actiontokens/ai";
import type { ResponseInputItem, ResponseOutputItem } from "openai/resources/responses/responses";
import { z } from "zod";

import { AppError, ErrorCodes } from "@actiontokens/errors";

/**
 * The agent's AI: OpenAI's Responses API with function tools, and its web
 * search for lists and events the map can't give. Everything the agent knows
 * comes from tools; the model name is overridable per environment.
 */
export type ToolSpec = { name: string; description: string; schema: z.ZodType };
export type Item = ResponseInputItem;
export type Reply = {
  output: ResponseOutputItem[];
  text: string;
  calls: { id: string; name: string; args: unknown }[];
};

/** What the runner needs from the AI. Tests pass a fake. */
export type AgentModel = {
  respond(input: {
    instructions: string;
    items: Item[];
    tools: ToolSpec[];
    maxTokens?: number;
  }): Promise<Reply>;
  /** The model reads the web and answers in text (used for lists and events). */
  web(prompt: string): Promise<string>;
};

const parameters = (schema: z.ZodType) => {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
  return json;
};

/** The agent over one resolved call (OpenAI only: the agent needs tool calling). */
function agentModelOver(run: <T>(work: (ai: AiCall) => Promise<T>) => Promise<T>): AgentModel {
  const openai = (ai: AiCall) => {
    if (ai.provider !== "openai")
      throw new AppError(ErrorCodes.CONFIG_MISSING, {
        message: "The map assistant needs an OpenAI key.",
      });
    return new OpenAI({ apiKey: ai.apiKey });
  };
  const used = (
    ai: AiCall,
    started: number,
    u:
      | {
          input_tokens?: number;
          output_tokens?: number;
          input_tokens_details?: { cached_tokens?: number };
          output_tokens_details?: { reasoning_tokens?: number };
        }
      | undefined,
  ) =>
    ai.log(
      {
        input: u?.input_tokens ?? 0,
        cachedInput: u?.input_tokens_details?.cached_tokens ?? 0,
        output: u?.output_tokens ?? 0,
        reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0,
      },
      { durationMs: Date.now() - started },
    );
  return {
    respond: ({ instructions, items, tools, maxTokens = 4000 }) =>
      run(async (ai) => {
        const started = Date.now();
        const response = await openai(ai).responses.create({
          model: ai.model,
          instructions,
          input: items,
          max_output_tokens: maxTokens,
          tools: tools.map((tool) => ({
            type: "function" as const,
            name: tool.name,
            description: tool.description,
            parameters: parameters(tool.schema),
            strict: false,
          })),
        });
        await used(ai, started, response.usage);
        const calls = response.output
          .filter((item) => item.type === "function_call")
          .map((item) => {
            let args: unknown = {};
            try {
              args = JSON.parse(item.arguments || "{}");
            } catch {
              // The tool reports invalid arguments back to the model.
            }
            return { id: item.call_id, name: item.name, args };
          });
        return { output: response.output, text: response.output_text.trim(), calls };
      }),

    web: (prompt) =>
      run(async (ai) => {
        const started = Date.now();
        const response = await openai(ai).responses.create({
          model: ai.model,
          input: prompt,
          max_output_tokens: 8000,
          tools: [{ type: "web_search" }],
        });
        await used(ai, started, response.usage);
        return response.output_text;
      }),
  };
}

/** The agent for a queued run: its calls go on the key the run was routed to (see routeForJob). */
export const agentModelForJob = (job: JobAi): AgentModel => agentModelOver((work) => job.run(work));

/** The agent on a resolved call (one call, no failover). */
export const agentModelForCall = (ai: AiCall): AgentModel => agentModelOver((work) => work(ai));
