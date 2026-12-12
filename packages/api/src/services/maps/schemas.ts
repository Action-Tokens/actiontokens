import { z } from "zod";

import { MAP_LIMITS, MAX_PALETTE, MAX_PLAN_PARTS, TEMPLATE_IDS } from "@actiontokens/map-style";

/** Whose maps: the caller's organization page, the site's (admins), or an organization an admin names. */
export const mapOwnerSchema = z.union([
  z.literal("me"),
  z.literal("site"),
  z.object({ organizationId: z.string().min(1) }),
]);
export type MapOwnerInput = z.infer<typeof mapOwnerSchema>;

export const mapIdInput = z.object({ id: z.string().min(1) });

const name = z.string().trim().min(1, "Give the map a name").max(MAP_LIMITS.nameLength);
const description = z.string().trim().max(MAP_LIMITS.descriptionLength);

export const createMapSchema = z.object({
  name,
  description: description.optional(),
  template: z.enum(TEMPLATE_IDS).exclude(["imported"]).default("standard"),
  owner: mapOwnerSchema.default("me"),
  /** Make it a pin layer's design (the layer must belong to the owner). */
  layerId: z.string().min(1).optional(),
  /** Duplicate this map's draft instead of starting from the template. */
  fromMapId: z.string().optional(),
  /** Import (Advanced): a style JSON used for both themes, template "imported". */
  importStyle: z.unknown().optional(),
});

export const renameMapSchema = z.object({
  id: z.string().min(1),
  name: name.optional(),
  description: description.nullable().optional(),
});

export const saveDraftSchema = z.object({
  id: z.string().min(1),
  rev: z.number().int().min(0),
  /** Checked against mapDocSchema and the size limits by the server. */
  doc: z.unknown(),
  /** Overwrite even if someone else saved since `rev`. */
  force: z.boolean().optional(),
});

export const publishMapSchema = z.object({
  id: z.string().min(1),
  note: z.string().trim().max(500).optional(),
  /** Uploaded first; must be one of our bucket's URLs. */
  thumbnailUrl: z.string().url().optional(),
});

export const revertMapSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().min(1),
});

/** Longest picture (a data URL) the snapshot check takes; a 1024px JPEG is well under. */
export const MAX_LOOK_IMAGE = 3_000_000;

export const aiRequestInput = z.object({
  id: z.string().min(1),
  theme: z.enum(["light", "dark"]),
  prompt: z.string().trim().min(1).max(2000),
  /** Earlier turns (oldest first), for follow-ups like "a bit darker". */
  history: z
    .array(z.object({ prompt: z.string().max(600), summary: z.string().max(600) }))
    .max(4)
    .optional(),
  /** Colours to build the look from (hex). */
  palette: z
    .array(z.string().regex(/^#[0-9a-f]{6}$/i))
    .max(MAX_PALETTE)
    .optional(),
  /** Plan group names to limit the request to; none means the whole map. */
  scope: z.array(z.string().max(120)).max(40).optional(),
});

export const planInput = z.object({
  summary: z.string().max(600),
  parts: z
    .array(
      z.object({
        id: z.string().max(20),
        title: z.string().trim().min(1).max(80),
        instruction: z.string().trim().min(1).max(600),
        groups: z.array(z.string().max(120)).max(40),
      }),
    )
    .min(1)
    .max(MAX_PLAN_PARTS),
});

export const aiEditInput = aiRequestInput.extend({
  planJobId: z.string().min(1).optional(),
  plan: planInput.optional(),
});

export const aiLookInput = z.object({
  id: z.string().min(1),
  theme: z.enum(["light", "dark"]),
  prompt: z.string().trim().min(1).max(2000),
  image: z
    .string()
    .max(MAX_LOOK_IMAGE)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
});
