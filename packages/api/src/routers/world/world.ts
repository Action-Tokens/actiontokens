import { z } from "zod";

import {
  buildSchema,
  loadBuilds,
  loadSubplotBuilds,
  saveBuild,
  saveSubplotBuild,
  subplotBuildSchema,
} from "../../services/world/builds";
import { loadDistrict } from "../../services/world/plots";
import { loadSubplots } from "../../services/world/subplots";
import { authedProcedure, createRouter, publicProcedure } from "../../trpc";

/** Actionverse: the plot district and who is walking in it. */
export const districtRouter = createRouter({
  /** Every plot, its grid cell and owner: public, so the world draws for visitors too. */
  district: publicProcedure.query(({ ctx }) => loadDistrict(ctx.db)),

  /** Inside one plot: its 16 subplots and who keeps or leases each. Public, like the plot. */
  subplots: publicProcedure
    .input(z.object({ plot: z.number().int().positive(), demo: z.boolean().default(false) }))
    .query(({ ctx, input }) =>
      loadSubplots(ctx.db, input.plot, input.demo && process.env.NODE_ENV !== "production"),
    ),

  /** What owners have built on their plots: public, so everyone walking by sees it. */
  builds: publicProcedure.query(({ ctx }) => loadBuilds(ctx.db)),

  /** Saves what's built on a plot. Only the plot's owner may. */
  saveBuild: authedProcedure
    .input(z.object({ plot: z.number().int().positive(), pieces: buildSchema }))
    .mutation(({ ctx, input }) =>
      saveBuild(ctx.db, ctx.session.user.walletAddress, input.plot, input.pieces),
    ),

  /** What the owner has built on a plot's subplots: public, like the plot. */
  subplotBuilds: publicProcedure
    .input(z.object({ plot: z.number().int().positive() }))
    .query(({ ctx, input }) => loadSubplotBuilds(ctx.db, input.plot)),

  /** Saves what's built on one subplot. Only the plot's owner may. */
  saveSubplotBuild: authedProcedure
    .input(
      z.object({
        plot: z.number().int().positive(),
        index: z.number().int().min(0).max(15),
        pieces: subplotBuildSchema,
      }),
    )
    .mutation(({ ctx, input }) =>
      saveSubplotBuild(
        ctx.db,
        ctx.session.user.walletAddress,
        input.plot,
        input.index,
        input.pieces,
      ),
    ),

  /** The signed-in visitor's wallet and name, so the world can point out their own plots. */
  me: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.session) return null;
    const user = await ctx.db.user.findUnique({
      where: { id: ctx.session.user.id },
      select: { displayName: true, username: true },
    });
    return {
      wallet: ctx.session.user.walletAddress,
      name: user?.displayName?.trim() || user?.username?.trim() || null,
    };
  }),
});
