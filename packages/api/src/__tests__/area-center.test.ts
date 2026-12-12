import { describe, expect, it } from "vitest";

import { medianCenter } from "../services/maps/area-center";

describe("medianCenter", () => {
  it("is null with no pins", () => {
    expect(medianCenter([])).toBeNull();
  });

  it("is [lng, lat] of the middle pin", () => {
    expect(
      medianCenter([
        { latitude: 41.5, longitude: -90.5 },
        { latitude: 41.6, longitude: -90.6 },
        { latitude: 41.7, longitude: -90.7 },
      ]),
    ).toEqual([-90.6, 41.6]);
  });

  it("is not pulled by one far-away pin", () => {
    const [lng, lat] = medianCenter([
      { latitude: 41.5, longitude: -90.5 },
      { latitude: 41.52, longitude: -90.52 },
      { latitude: 41.54, longitude: -90.54 },
      { latitude: -33.9, longitude: 151.2 },
    ])!;
    expect(lat).toBeGreaterThan(41);
    expect(lng).toBeLessThan(-90);
  });
});
