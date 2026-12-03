import { describe, expect, it, vi } from "vitest";

import { demoRows, hueOf, PLOT_MASTER_WALLET, toDistrict, type PlotRow } from "../plots";

const row = (over: Partial<PlotRow>): PlotRow => ({
  number: 1,
  code: "PLOT00001",
  issuer: "GISSUER",
  gridX: 0,
  gridY: 0,
  ownerWallet: null,
  imageUrl: null,
  status: "owned",
  ...over,
});

describe("the world district", () => {
  it("counts an owner's plots and leaves the master wallet's unclaimed", () => {
    const district = toDistrict([
      row({ number: 1, ownerWallet: "GA" }),
      row({ number: 2, ownerWallet: "GA" }),
      row({ number: 3, ownerWallet: PLOT_MASTER_WALLET }),
      row({ number: 4, ownerWallet: "GB", status: "unresolved" }),
    ]);
    expect(district.plots.map((plot) => plot.state)).toEqual([
      "owned",
      "owned",
      "unclaimed",
      "unresolved",
    ]);
    expect(district.plots[0]).toMatchObject({ owner: "GA", ownerPlots: 2 });
    expect(district.plots[2]).toMatchObject({ owner: null, ownerPlots: 0 });
    expect(district).toMatchObject({ owners: 1, claimed: 2, demo: false });
  });

  it("gives an owner the same colour every time", () => {
    expect(hueOf("GABC")).toBe(hueOf("GABC"));
    expect(hueOf("GABC")).toBeGreaterThanOrEqual(0);
    expect(hueOf("GABC")).toBeLessThan(6);
  });

  it("makes a demo district with unique cells", () => {
    const rows = demoRows();
    expect(new Set(rows.map((r) => `${r.gridX},${r.gridY}`)).size).toBe(rows.length);
    expect(toDistrict(rows, true).demo).toBe(true);
  });
});

describe("a plot's subplots", () => {
  it("fills in the kept ones and drops expired leases", async () => {
    const { toSubplots } = await import("../subplots");
    const now = new Date("2026-12-04T00:00:00Z");
    const subplots = toSubplots(
      [
        {
          index: 2,
          state: "listed",
          price: { toString: () => "100" },
          asset: "USDC",
          termDays: 30,
          tenantWallet: null,
          tenantName: null,
          endsAt: null,
        },
        {
          index: 5,
          state: "leased",
          price: { toString: () => "50" },
          asset: "ACTION",
          termDays: 7,
          tenantWallet: "GT",
          tenantName: "Shop",
          endsAt: new Date("2026-12-10"),
        },
        {
          index: 9,
          state: "leased",
          price: { toString: () => "50" },
          asset: "ACTION",
          termDays: 7,
          tenantWallet: "GT",
          tenantName: "Gone",
          endsAt: new Date("2026-12-01"),
        },
      ],
      now,
    );
    expect(subplots).toHaveLength(16);
    expect(subplots[0]!.state).toBe("kept");
    expect(subplots[2]).toMatchObject({
      state: "listed",
      lease: { price: "100", asset: "USDC", termDays: 30 },
    });
    expect(subplots[5]).toMatchObject({ state: "leased", tenant: { name: "Shop" } });
    expect(subplots[9]!.state).toBe("kept");
  });
});

describe("map positions", () => {
  it("names a plot by its column and row, as the live world does", async () => {
    const { gridRef } = await import("../plots");
    expect(gridRef(3, -5)).toBe("3, -5");
    expect(gridRef(-10, 0)).toBe("-10, 0");
  });
});

describe("facades", () => {
  it("keeps only https pictures on the four sides", async () => {
    const { facadesOf } = await import("../plots");
    expect(facadesOf(null)).toEqual({});
    expect(
      facadesOf({
        north: "https://x.test/n.jpg",
        east: "http://x.test/e.jpg",
        up: "https://x.test/u.jpg",
        west: 3,
      }),
    ).toEqual({ north: "https://x.test/n.jpg" });
  });

  it("are shown only on owned plots", () => {
    const district = toDistrict([
      row({ number: 1, ownerWallet: "GOWNER", facades: { north: "https://x.test/n.jpg" } }),
      row({
        number: 2,
        ownerWallet: PLOT_MASTER_WALLET,
        facades: { north: "https://x.test/n.jpg" },
      }),
    ]);
    expect(district.plots[0]!.facades).toEqual({ north: "https://x.test/n.jpg" });
    expect(district.plots[1]!.facades).toEqual({});
  });
});

describe("builds", () => {
  const piece = { t: "wall", i: 0, j: 1, l: 0, r: 2, m: 1 } as const;

  it("keeps only pieces that fit the grid", async () => {
    const { piecesOf } = await import("../builds");
    expect(piecesOf([piece, { ...piece, i: 6 }, { ...piece, t: "castle" }, "x"])).toEqual([piece]);
    // On the merged ground just outside the plot is fine.
    expect(piecesOf([{ ...piece, i: -3 }])).toHaveLength(1);
    expect(piecesOf(null)).toEqual([]);
  });

  it("lets only the plot's owner save", async () => {
    const { saveBuild } = await import("../builds");
    const upsert = vi.fn().mockResolvedValue({});
    const db = {
      worldPlot: { findUnique: vi.fn().mockResolvedValue({ ownerWallet: "GOWNER" }) },
      worldBuild: { upsert, deleteMany: vi.fn() },
    };
    await expect(saveBuild(db as never, "GSOMEONE", 7, [piece])).rejects.toThrow(/owner/);
    await expect(saveBuild(db as never, null, 7, [piece])).rejects.toThrow(/owner/);
    await expect(saveBuild(db as never, "GOWNER", 7, [piece])).resolves.toEqual({ saved: 1 });
    expect(upsert).toHaveBeenCalledOnce();
  });
});

describe("subplot builds", () => {
  it("lets only the plot's owner build on its subplots", async () => {
    const { saveSubplotBuild } = await import("../builds");
    const upsert = vi.fn().mockResolvedValue({});
    const db = {
      worldPlot: { findUnique: vi.fn().mockResolvedValue({ ownerWallet: "GOWNER" }) },
      worldSubplotBuild: { upsert, deleteMany: vi.fn() },
    };
    const piece = { t: "floor", i: 3, j: 0, l: 0, r: 0, m: 0 } as const;
    await expect(saveSubplotBuild(db as never, "GOTHER", 7, 2, [piece])).rejects.toThrow(/owner/);
    await expect(saveSubplotBuild(db as never, "GOWNER", 7, 2, [piece])).resolves.toEqual({
      saved: 1,
    });
    expect(upsert).toHaveBeenCalledOnce();
  });
});
