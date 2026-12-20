import { seasonalThemesResponse } from "@actiontokens/api/seasonal-themes";
import { db } from "@actiontokens/db/server";

/**
 * GET /api/seasonal-themes: the Christmas and New Year decorations an admin switched on, with
 * their dates (Admin › Settings › Seasons). Public; the page decides on the visitor's own day.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return seasonalThemesResponse(db);
}
