import { describe, expect, it, vi } from "vitest";

import type { MapStyleResult } from "@actiontokens/map-style";
import { layerFolderOf, planGroupNames, type StyleSpecification } from "@actiontokens/map-style";

import type { ModelEdit } from "./convert";

const mapDraft = vi.hoisted((): { draft: unknown } => ({ draft: null }));
const stored = vi.hoisted((): { payload: unknown } => ({ payload: {} }));
const jobUpdate = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({})));
const progressWrites = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ count: 1 })));
const db = {
  mapStyleJob: {
    findUniqueOrThrow: vi.fn(async () => ({ id: "job", userId: "u", payload: stored.payload })),
    update: jobUpdate,
    updateMany: progressWrites,
  },
  customMap: { findUnique: vi.fn(async () => mapDraft) },
} as never;
// The model: each structured call answers with `answer` and records what it was sent.
const model = vi.hoisted((): { answer: unknown; sent: unknown[] } => ({ answer: {}, sent: [] }));
vi.mock("@actiontokens/ai", async (orig) => ({
  ...(await orig<object>()),
  jobAi: () => ({
    run: async (fn: (call: unknown) => unknown) => fn({}),
    refundFree: async () => undefined,
  }),
  completeChat: async (_call: unknown, input: unknown) => {
    model.sent.push(input);
    return model.answer;
  },
}));

const { checkAnswer, runMapStyleJob } = await import("./run");

const style = {
  version: 8,
  sources: { x: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
  layers: [
    {
      id: "water",
      type: "fill",
      source: "x",
      metadata: { "mapbox:group": "Land & water, water" },
      paint: { "fill-color": "#aad" },
    },
    {
      id: "road",
      type: "line",
      source: "x",
      metadata: { "mapbox:group": "Road network, roads" },
      paint: { "line-color": "#fff" },
    },
  ],
} as unknown as StyleSpecification;

const water = layerFolderOf(style.layers[0]!).title;

const set = (layer: string, name: string): ModelEdit =>
  ({
    op: "setProperty",
    layer,
    kind: "paint",
    name,
    valueJson: '"#123456"',
  }) as ModelEdit;

describe("checkAnswer with a scope", () => {
  it("leaves out edits outside the groups the person chose, saying why", () => {
    const r = checkAnswer(
      "job",
      style,
      [set("water", "fill-color"), set("road", "line-color")],
      [],
      [water],
    );
    expect(r.ok.map((e) => ("layer" in e ? e.layer : null))).toEqual(["water"]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0]!.reason).toContain("Outside the part of the map you chose");
    expect(r.failed[0]!.reason).toContain(water);
  });

  it("keeps everything without a scope", () => {
    const r = checkAnswer("job", style, [set("water", "fill-color"), set("road", "line-color")]);
    expect(r.ok).toHaveLength(2);
    expect(r.skipped).toEqual([]);
  });
});

const route = {
  source: "platform",
  provider: "openai",
  model: "gpt-5.4-mini",
  isAdmin: false,
  userId: "u",
  billing: "free",
};
const job = (payload: Record<string, unknown>) => {
  stored.payload = { mapId: "m", theme: "dark", prompt: "night", ai: route, ...payload };
  return "job";
};


describe("the snapshot check (mode look)", () => {
  const image = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  it("shows the model the picture and returns its notes", async () => {
    model.sent = [];
    model.answer = {
      good: false,
      notes: [
        { text: " Street names are hard to read. ", ask: "Make street names lighter" },
        { text: "", ask: "dropped: no text" },
      ],
    };
    const out = await runMapStyleJob(db, job({ mode: "look", image }));
    expect(out.look).toEqual({
      good: false,
      notes: [{ text: "Street names are hard to read.", ask: "Make street names lighter" }],
    });
    expect(out.edits).toEqual([]);
    expect(JSON.stringify(model.sent[0])).toContain(image);
    // The picture isn't kept in the job afterwards.
    expect(jobUpdate).toHaveBeenCalledWith({
      where: { id: "job" },
      data: { payload: { mapId: "m", theme: "dark", prompt: "night", ai: route, mode: "look" } },
    });
  });

  it("says it looks right when there's nothing to note", async () => {
    model.answer = { good: true, notes: [] };
    const out = await runMapStyleJob(db, job({ mode: "look", image }));
    expect(out.look).toEqual({ good: true, notes: [] });
    expect(out.summary).toMatch(/looks right/);
  });

  it("refuses a look without a picture, or with a link instead of one", async () => {
    await expect(runMapStyleJob(db, job({ mode: "look" }))).rejects.toThrow();
    await expect(
      runMapStyleJob(db, job({ mode: "look", image: "https://example.com/a.jpg" })),
    ).rejects.toThrow();
  });
});

describe("a run made part by part", () => {
  it("shares the parts done so far while the rest is made, then the final result", async () => {
    mapDraft.draft = { styles: { light: style } };
    model.answer = { summary: "Navy water", edits: [set("water", "fill-color")] };
    progressWrites.mockClear();
    const [g1, g2] = planGroupNames(style);
    const out = await runMapStyleJob(
      db,
      job({
        mode: "edit",
        theme: "light",
        plan: {
          summary: "A night look",
          parts: [
            { id: "p1", title: "Water", instruction: "navy water", groups: [g1] },
            { id: "p2", title: "Roads", instruction: "dim roads", groups: [g2] },
          ],
        },
      }),
    );
    const partials = progressWrites.mock.calls
      .map((c) => (c[0] as { data: { result: { partial?: MapStyleResult } } }).data.result.partial)
      .filter(Boolean);
    // The partial stays in later writes; only the first one has it newly (done 1 of 2).
    partials.splice(1);
    expect(partials).toHaveLength(1);
    expect(partials[0]).toMatchObject({ summary: "A night look", soFar: { done: 1, total: 2 } });
    expect(partials[0]!.edits).toHaveLength(1);
    expect(out.soFar).toBeUndefined();
    expect(out.edits.length).toBeGreaterThan(0);
  });
});
