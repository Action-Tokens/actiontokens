import type { AiModel } from "../services/ai/model";
import type { AiAsk, AiRunner } from "../services/ai/quota";

/** A runner for tests: no keys, no database, the work gets the given fake model. */
export function fakeRunner(model: AiModel): AiRunner & { asks: AiAsk[] } {
  const asks: AiAsk[] = [];
  const runner: AiRunner = (_ctx, ask, work) => {
    asks.push(ask);
    return work(model);
  };
  return Object.assign(runner, { asks });
}
