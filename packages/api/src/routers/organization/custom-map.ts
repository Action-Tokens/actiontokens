import { AppError, ErrorCodes } from "@actiontokens/errors";
import {
  cleanImportedStyle,
  MAP_TEMPLATES,
  newMapDoc,
  templateById,
  type MapDoc,
  type MapStylePayload,
  type SanitizeOptions,
  type StyleSpecification,
} from "@actiontokens/map-style";
import { getBucketName, isOwnS3Url, signCreatorUpload } from "@actiontokens/storage";
import { z } from "zod";

import { ownerAreaCenter } from "../../services/maps/area-center";
import { editAccess, loadMapForEdit, resolveOwner } from "../../services/maps/access";
import { extras, pollMapStyle, queueMapStyle, usablePlan } from "../../services/maps/ai";
import { customMaps } from "../../services/maps/custom-maps";
import { fanBaseLook } from "../../services/maps/designs";
import { templateStyles } from "../../services/maps/mapbox-styles";
import {
  aiEditInput,
  aiLookInput,
  aiRequestInput,
  createMapSchema,
  mapIdInput,
  mapOwnerSchema,
  publishMapSchema,
  renameMapSchema,
  revertMapSchema,
  saveDraftSchema,
} from "../../services/maps/schemas";
import { authedProcedure, createRouter } from "../../trpc";

/**
 * Custom maps: `customMap.*`. Organizations edit their own maps; admins every map, and the site's.
 * Each procedure checks access through services/maps/access.ts.
 */

/** URLs allowed in styles besides Mapbox: our own bucket (uploaded GeoJSON, images). */
function sanitizeOptions(): SanitizeOptions {
  try {
    return { extraHosts: [`${getBucketName()}.s3.amazonaws.com`] };
  } catch {
    return {};
  }
}

type Ctx = Parameters<typeof loadMapForEdit>[0];
const service = (ctx: Ctx) => customMaps(ctx.db, sanitizeOptions());

export const customMapRouter = createRouter({
  /** Starting points for a new map. */
  templates: authedProcedure.query(() =>
    MAP_TEMPLATES.filter((t) => t.id !== "blank").map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      standard: t.standard,
      /** mapbox:// URL of the light style, for a Static Images preview. */
      preview: t.styles.light,
    })),
  ),

  /** A signed upload for a map's thumbnail, picture or GeoJSON, under the caller's organization page. */
  upload: authedProcedure
    .input(
      z.object({
        fileName: z.string().min(1).max(255),
        fileType: z.string().min(1).max(100),
        fileSize: z.number().int().positive(),
        checksum: z.string().min(1).max(100),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const organization = await ctx.db.organization.findUnique({
        where: { userId: ctx.session.user.id },
        select: { id: true },
      });
      if (!organization && ctx.session.user.role !== "ADMIN")
        throw new AppError(ErrorCodes.AUTH_NOT_A_CREATOR);
      return signCreatorUpload(input, {
        owner: organization ? "artists" : "shared",
        ownerId: organization?.id,
        kind: "maps",
      });
    }),

  /** An owner's maps. */
  list: authedProcedure
    .input(z.object({ owner: mapOwnerSchema.default("me") }))
    .query(async ({ ctx, input }) => {
      const owner = await resolveOwner(ctx, input.owner);
      return service(ctx).list(owner);
    }),

  /**
   * The base look the caller's pin map shows when no designed layer is on: their published one,
   * else the site's. `{ id, version, has3d }` or null.
   */
  base: authedProcedure.query(async ({ ctx }) => {
    const organization = await ctx.db.organization.findUnique({
      where: { userId: ctx.session.user.id },
      select: { id: true },
    });
    return fanBaseLook(ctx.db, organization?.id);
  }),

  /** A map with its draft, for the editor. */
  get: authedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const found = await service(ctx).get(map.id);
    // A map that has never been positioned opens on its organization's own pins, not a fixed city.
    const draft = found.draft as { view?: unknown };
    const areaCenter = draft.view ? null : await ownerAreaCenter(ctx.db, map.organizationId);
    return { ...found, viaAdmin: map.viaAdmin, areaCenter };
  }),

  /** A new map from a template, a copy of another map, or an imported style. */
  create: authedProcedure.input(createMapSchema).mutation(async ({ ctx, input }) => {
    const owner = await resolveOwner(ctx, input.owner);
    let doc: MapDoc;
    if (input.fromMapId) {
      const source = await loadMapForEdit(ctx, input.fromMapId);
      doc = (await service(ctx).get(source.id)).draft;
    } else if (input.importStyle !== undefined) {
      const style = cleanImportedStyle(input.importStyle as StyleSpecification);
      doc = newMapDoc("imported", { light: style, dark: structuredClone(style) });
    } else {
      const template = templateById(input.template);
      if (!template)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Unknown template" });
      doc = newMapDoc(template.id, await templateStyles(template));
    }
    return service(ctx).create(owner, {
      name: input.name,
      description: input.description,
      doc,
      userId: ctx.session.user.id,
      layerId: input.layerId,
    });
  }),

  rename: authedProcedure.input(renameMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).rename(map.id, input);
  }),

  /** Autosave. A stale `rev` is RESOURCE_CONFLICT (reload, or overwrite with `force`). */
  saveDraft: authedProcedure.input(saveDraftSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).saveDraft(map.id, { ...input, userId: ctx.session.user.id });
  }),

  /** Style errors in the saved draft; publishing is blocked while there are any. */
  validate: authedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).validate(map.id);
  }),

  /** Publishes the saved draft as a new version. */
  publish: authedProcedure.input(publishMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    if (input.thumbnailUrl && !isOwnS3Url(input.thumbnailUrl))
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "Upload the thumbnail first" });
    return service(ctx).publish(map.id, {
      note: input.note,
      thumbnailUrl: input.thumbnailUrl,
      userId: ctx.session.user.id,
    });
  }),

  /** Takes a map off every viewer (it stays as a draft). */
  unpublish: authedProcedure.input(mapIdInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).unpublish(map.id);
  }),

  /** Makes a published map the owner's live map (the one their pin map shows), or stops it. */
  setLive: authedProcedure
    .input(z.object({ id: z.string().min(1), live: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const map = await loadMapForEdit(ctx, input.id);
      return service(ctx).setLive(map.id, input.live);
    }),

  versions: authedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).versions(map.id);
  }),

  /** Copies a published version into the draft (doesn't publish it). */
  revert: authedProcedure.input(revertMapSchema).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).revert(map.id, input.version, ctx.session.user.id);
  }),

  delete: authedProcedure.input(mapIdInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    return service(ctx).remove(map.id);
  }),

  /**
   * Ask AI, step one for a big request: plan it (the parts it splits into), for the person to
   * review. One AI generation; running the plan (aiEdit with planJobId) doesn't use another.
   */
  aiPlan: authedProcedure.input(aiRequestInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const who = { userId: ctx.session.user.id, isAdmin: ctx.session.user.role === "ADMIN" };
    return queueMapStyle(ctx.db, who, "map.plan", (ai) => ({
      mapId: map.id,
      theme: input.theme,
      prompt: input.prompt,
      mode: "plan",
      ...extras(input),
      ai,
    }));
  }),

  /**
   * Ask AI's edits: for a request on its own (one generation), or for a plan the person made with
   * aiPlan and reviewed (`planJobId` + the plan as they left it; free, once per plan).
   */
  aiEdit: authedProcedure.input(aiEditInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const userId = ctx.session.user.id;
    const who = { userId, isAdmin: ctx.session.user.role === "ADMIN" };
    if (input.planJobId && input.plan) {
      const prompt = await usablePlan(ctx.db, userId, input.planJobId, map.id, input.theme);
      const plan = input.plan;
      const planJobId = input.planJobId;
      return queueMapStyle(
        ctx.db,
        who,
        "map.edit",
        (ai): MapStylePayload => ({
          mapId: map.id,
          theme: input.theme,
          prompt,
          mode: "edit",
          plan,
          planJobId,
          ...extras(input),
          ai,
        }),
        { uncounted: true },
      );
    }
    return queueMapStyle(
      ctx.db,
      who,
      "map.edit",
      (ai): MapStylePayload => ({
        mapId: map.id,
        theme: input.theme,
        prompt: input.prompt,
        ...extras(input),
        ai,
      }),
    );
  }),

  /** Ask AI's snapshot check: the AI looks at a picture of the previewed changes. One generation. */
  aiLook: authedProcedure.input(aiLookInput).mutation(async ({ ctx, input }) => {
    const map = await loadMapForEdit(ctx, input.id);
    const who = { userId: ctx.session.user.id, isAdmin: ctx.session.user.role === "ADMIN" };
    return queueMapStyle(
      ctx.db,
      who,
      "map.look",
      (ai): MapStylePayload => ({
        mapId: map.id,
        theme: input.theme,
        prompt: input.prompt,
        mode: "look",
        image: input.image,
        ai,
      }),
    );
  }),

  /** Progress of an "Ask AI" run, then its proposed edits. Only the person who asked sees it. */
  aiPoll: authedProcedure
    .input(z.object({ jobId: z.string().min(1) }))
    .query(({ ctx, input }) => pollMapStyle(ctx.db, ctx.session.user.id, input.jobId)),

  /** Whether the caller may edit this map (an "Edit map" button). */
  canEdit: authedProcedure.input(mapIdInput).query(async ({ ctx, input }) => {
    const map = await ctx.db.customMap.findUnique({
      where: { id: input.id },
      select: { organizationId: true },
    });
    return { canEdit: Boolean(map && (await editAccess(ctx, map))) };
  }),
});
