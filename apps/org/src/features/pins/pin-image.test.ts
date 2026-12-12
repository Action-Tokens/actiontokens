import { describe, expect, it } from "vitest";

import { imageOrMark, SITE_MARK } from "./pin-image";

describe("imageOrMark", () => {
  it("takes the first usable picture", () => {
    expect(imageOrMark("pin.png", "artist.png")).toBe("pin.png");
  });

  it("skips missing and blank ones", () => {
    expect(imageOrMark(null, undefined, "", "  ", "artist.png")).toBe("artist.png");
  });

  it("ends at the site's mark", () => {
    expect(imageOrMark()).toBe(SITE_MARK);
    expect(imageOrMark(null, "")).toBe(SITE_MARK);
  });
});
