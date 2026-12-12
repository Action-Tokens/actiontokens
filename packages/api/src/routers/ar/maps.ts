import { z } from "zod";

import { fanBaseLook } from "../../services/maps/designs";
import { createRouter, publicProcedure } from "../../trpc";

/** Map designs for the fan map (layer designs). */
export const mapsRouter = createRouter({
  /**
   * The base look: with `organizationId` that organization's published one, else the site's. Shown when no
   * designed layer is on. `{ id, version, has3d }`, or null for the app's own map.
   */
  base: publicProcedure
    .input(z.object({ organizationId: z.string().optional() }).optional())
    .query(({ ctx, input }) => fanBaseLook(ctx.db, input?.organizationId)),
});
