import type { Db } from "@actiontokens/db";

/**
 * Where a new map should open: the middle of the organization's own pins. Median, not mean, so one
 * far-away pin doesn't pull the view into the ocean. Null when the owner has no pins (or the map
 * is the site's), and the editor keeps its default view.
 */
export function medianCenter(
  points: readonly { latitude: number; longitude: number }[],
): [number, number] | null {
  if (points.length === 0) return null;
  const median = (values: number[]) => {
    const s = [...values].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  };
  return [median(points.map((p) => p.longitude)), median(points.map((p) => p.latitude))];
}

export async function ownerAreaCenter(
  db: Db,
  organizationId: string | null,
): Promise<[number, number] | null> {
  if (!organizationId) return null;
  const pins = await db.pin.findMany({
    where: { organizationId, isHidden: false },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { latitude: true, longitude: true },
  });
  return medianCenter(pins);
}
