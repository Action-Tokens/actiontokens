import type { Db } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";

/**
 * Who may do what with custom maps, in one place:
 * - an organization: their own maps;
 * - an admin: every map, and the site's own maps (no organization).
 * Maps the caller can't touch are RESOURCE_NOT_FOUND, so their existence isn't revealed.
 */

export type MapCtx = {
  db: Db;
  session: { user: { id: string; role?: string | null } };
};

/** A map's owner: an organization, or the site (organizationId null). */
export type MapOwner = { organizationId: string | null };

export type OwnerInput = "me" | "site" | { organizationId: string };

const isAdmin = (ctx: MapCtx) => ctx.session.user.role === "ADMIN";

const notFound = () => new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Map not found" });

/** The owner a list or create acts for. */
export async function resolveOwner(
  ctx: MapCtx,
  owner: OwnerInput,
): Promise<MapOwner & { viaAdmin: boolean }> {
  if (owner === "site") {
    if (!isAdmin(ctx)) throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY);
    return { organizationId: null, viaAdmin: true };
  }
  if (owner === "me") {
    const organization = await ctx.db.organization.findUnique({
      where: { userId: ctx.session.user.id },
      select: { id: true, status: true },
    });
    if (!organization) throw new AppError(ErrorCodes.AUTH_NOT_A_CREATOR);
    if (organization.status !== "APPROVED")
      throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
        message: "Your organization profile is waiting for approval.",
      });
    return { organizationId: organization.id, viaAdmin: false };
  }
  if (!isAdmin(ctx)) throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY);
  const organization = await ctx.db.organization.findUnique({
    where: { id: owner.organizationId },
    select: { id: true },
  });
  if (!organization) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Organization not found" });
  return { organizationId: organization.id, viaAdmin: true };
}

/**
 * Whether the caller may edit a map owned by `map.organizationId`: `"owner"` for their own organization
 * page, `"admin"` for an admin, null for neither.
 */
export async function editAccess(
  ctx: MapCtx,
  map: { organizationId: string | null },
): Promise<"owner" | "admin" | null> {
  if (map.organizationId) {
    const own = await ctx.db.organization.findUnique({
      where: { userId: ctx.session.user.id },
      select: { id: true },
    });
    if (own?.id === map.organizationId) return "owner";
  }
  return isAdmin(ctx) ? "admin" : null;
}

/** A map the caller may edit, with whether that's through admin rights. */
export async function loadMapForEdit(ctx: MapCtx, id: string) {
  const map = await ctx.db.customMap.findUnique({
    where: { id },
    select: { id: true, organizationId: true },
  });
  if (!map) throw notFound();
  const access = await editAccess(ctx, map);
  if (!access) throw notFound();
  return { ...map, viaAdmin: access === "admin" };
}
