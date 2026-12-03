/**
 * Copies the live Actionverse's plots (https://www.action-tokens.com/world) into world_plots, so
 * the new world shows exactly what production shows and the two can be checked side by side:
 * every plot's number, NFT (code and issuer), grid position, owning wallet, state, and the facade
 * pictures its owner put up. Only public facts are read: the live page sends them to every
 * visitor, and the owners are public on Stellar.
 *
 *   pnpm --filter @actiontokens/db world:import
 *
 * Writes only to a local database (see guard.ts). Safe to run again: each plot is upserted.
 */
import "dotenv/config";

import { db } from "../src/client";
import { assertWritable } from "./guard";

const LIVE = "https://www.action-tokens.com/world";
/** The wallet holding every plot nobody has claimed (same as the API's PLOT_MASTER_WALLET). */
const MASTER = "GDZ4SHUHW2CKBIHID2X57V6YXCGJAPE7IOTZLQEFHSBE7EVULF6K5HAS";

type LivePlot = {
  number: number;
  /** Null for a plot whose NFT isn't issued yet. */
  code: string | null;
  issuer: string;
  gridX: number;
  gridY: number;
  state: "owned" | "unclaimed" | "unissued" | "unresolved";
  owner: string | null;
  facades?: Record<string, string>;
};

/** The plots array from the page's React Server Components payload. */
async function livePlots(): Promise<LivePlot[]> {
  const response = await fetch(`${LIVE}?_rsc=import`, {
    headers: { rsc: "1", "user-agent": "actiontokens-world-import" },
  });
  if (!response.ok) throw new Error(`The live world answered ${response.status}`);
  const text = await response.text();
  const at = text.indexOf('"id":"PLOT');
  if (at < 0) throw new Error("No plots found in the live world's page");
  const start = text.lastIndexOf("[", at);
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "[") depth++;
    else if (text[i] === "]" && --depth === 0)
      return JSON.parse(text.slice(start, i + 1)) as LivePlot[];
  }
  throw new Error("The live plots list was cut short");
}

async function main() {
  const { hostname, database } = assertWritable(process.env.DATABASE_URL, "import the live world");
  const plots = await livePlots();
  console.log(`${plots.length} plots from ${LIVE}; writing to ${database} on ${hostname}`);

  let owned = 0;
  for (const plot of plots) {
    const facades = plot.facades && Object.keys(plot.facades).length > 0 ? plot.facades : undefined;
    const row = {
      // An unissued plot has no asset yet: keep the code it's listed under (PLOT00124).
      code: plot.code ?? `PLOT${String(plot.number).padStart(5, "0")}`,
      issuer: plot.issuer,
      gridX: plot.gridX,
      gridY: plot.gridY,
      // Unclaimed plots sit in the master wallet; unissued and unresolved ones have no owner.
      ownerWallet: plot.state === "owned" ? plot.owner : plot.state === "unclaimed" ? MASTER : null,
      status: plot.state === "unissued" || plot.state === "unresolved" ? plot.state : "owned",
      facades: facades ?? undefined,
      checkedAt: new Date(),
    };
    if (plot.state === "owned") owned++;
    await db.worldPlot.upsert({
      where: { number: plot.number },
      create: { number: plot.number, ...row },
      update: row,
    });
  }
  console.log(`Done: ${plots.length} plots (${owned} owned).`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void db.$disconnect());
