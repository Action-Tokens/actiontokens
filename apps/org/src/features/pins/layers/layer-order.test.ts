import { describe, expect, it } from "vitest";

import { onOrder } from "./layer-view";

describe("the order layers were turned on", () => {
  it("keeps the earlier ones where they were and adds new ones last", () => {
    expect(onOrder(["a", "b"], "a", ["b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("drops a layer that's no longer on", () => {
    expect(onOrder(["a", "b", "c"], null, ["a", "c"])).toEqual(["a", "c"]);
  });

  it("counts the layer you're in as on", () => {
    expect(onOrder([], "x", [])).toEqual(["x"]);
    expect(onOrder(["b"], "x", ["b"])).toEqual(["b", "x"]);
  });

  it("shows nothing for no layer at all", () => {
    expect(onOrder([], null, [])).toEqual([]);
  });
});
