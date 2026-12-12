import { mapStyleOptions, mapStyleResponse } from "@actiontokens/api";
import { db } from "@actiontokens/db/server";

// A published custom map's style (see services/maps/style-response).
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string; theme: string }> },
) {
  const { id, theme } = await ctx.params;
  return mapStyleResponse(db, req, id, theme);
}

export const OPTIONS = mapStyleOptions;
