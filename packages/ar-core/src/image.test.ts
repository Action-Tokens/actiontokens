import { describe, expect, it } from "vitest";

import { imageOrSite } from "./image";
import { site } from "./site";

describe("imageOrSite", () => {
  it("takes the first usable picture", () => {
    expect(imageOrSite("pin.png", "artist.png")).toBe("pin.png");
  });

  it("skips missing and blank ones", () => {
    expect(imageOrSite(null, undefined, "", "   ", "artist.png")).toBe("artist.png");
  });

  it("ends at the site's mark", () => {
    expect(imageOrSite()).toBe(site.assets.mark);
    expect(imageOrSite(null, "")).toBe(site.assets.mark);
  });
});
