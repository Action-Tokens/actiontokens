import type { Db } from "@actiontokens/db";
import { withoutCamera, type BuiltMap } from "@actiontokens/map-style";

/**
 * GET /api/maps/:id/style/:theme?v=<publishedVersion>: a published custom map's Mapbox style, for
 * the portal, the fan app and website embeds (each loads it from its own origin).
 *
 * - 404 unless the map is published (a draft's id tells nothing).
 * - With `v` equal to the published version the response is immutable for a year; otherwise
 *   (no `v`, or an old one) it's cached for a minute.
 * - Published styles are public, so any origin may read them.
 */

/** The published style of a map in `theme`, with its version; null when there is none. */
export async function readMapStyle(
  database: Pick<Db, "customMap">,
  id: string,
  theme: string,
) {
  if (theme !== "light" && theme !== "dark") return null;
  const map = await database.customMap.findUnique({
    where: { id },
    select: { published: true, publishedVersion: true },
  });
  if (!map?.published) return null;
  const built = map.published as unknown as BuiltMap;
  return { style: withoutCamera(built[theme]), version: map.publishedVersion };
}

const CORS = { "Access-Control-Allow-Origin": "*" };

export async function mapStyleResponse(
  database: Pick<Db, "customMap">,
  req: Request,
  id: string,
  theme: string,
): Promise<Response> {
  const found = await readMapStyle(database, id, theme);
  if (!found)
    return new Response(
      JSON.stringify({ error: { code: "RESOURCE_NOT_FOUND", message: "Map not found" } }),
      {
        status: 404,
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=30", ...CORS },
      },
    );
  const v = new URL(req.url).searchParams.get("v");
  const etag = `"${id}-${found.version}-${theme}"`;
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control":
      v === String(found.version)
        ? "public, max-age=31536000, immutable"
        : "public, max-age=60, s-maxage=60",
    ETag: etag,
    ...CORS,
  };
  if (req.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });
  return new Response(JSON.stringify(found.style), { headers });
}

export const mapStyleOptions = () =>
  new Response(null, {
    status: 204,
    headers: { ...CORS, "Access-Control-Allow-Methods": "GET, OPTIONS" },
  });
