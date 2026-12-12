import { describe, expect, it } from "vitest";

import { countLine, designButtonText } from "./layers-panel-text";

describe("countLine", () => {
  it("names what's there and leaves out zeros", () => {
    expect(countLine({ pins: 3, hotspots: 1 })).toBe("3 pins · 1 hotspot");
    expect(countLine({ pins: 1, hotspots: 0 })).toBe("1 pin");
    expect(countLine({ pins: 0, hotspots: 2 })).toBe("2 hotspots");
    expect(countLine({ pins: 0, hotspots: 0 })).toBe("");
  });
});

describe("designButtonText", () => {
  it("offers to add a design, naming the layer", () => {
    expect(designButtonText({ name: "Venues", design: null })).toEqual({
      label: "Design",
      ariaLabel: "Give Venues its own map design",
    });
  });

  it("opens a published design, and says when it is only a draft", () => {
    expect(designButtonText({ name: "Hospital", design: { published: true } })).toEqual({
      label: "Design",
      ariaLabel: "Open Hospital's map design",
    });
    expect(designButtonText({ name: "Food stalls", design: { published: false } })).toEqual({
      label: "Draft",
      ariaLabel: "Open Food stalls' map design (a draft: it doesn't change the map yet)",
    });
  });

  it("words the regular pins' row as the base look", () => {
    expect(designButtonText({ name: "Regular pins", design: null, base: true }).label).toBe(
      "Base look",
    );
    expect(
      designButtonText({ name: "Regular pins", design: { published: true }, base: true }).ariaLabel,
    ).toBe("Open the base look");
  });
});
