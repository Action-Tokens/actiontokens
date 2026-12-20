import {
  defaultSeasonalThemes,
  SEASONAL_THEME_IDS,
  SEASONAL_THEME_LABELS,
  seasonalThemesFromRows,
  type SeasonalThemes,
  type SeasonalThemeSetting,
} from "@actiontokens/utils/seasonal-themes";

import type { Context } from "../context";

/**
 * Seasonal themes (Christmas, Happy New Year): Admin › Settings › Seasons switches them on and
 * sets their dates; every site reads them from `/api/seasonal-themes`, which answers with
 * `seasonalThemesResponse`. Rules and defaults live in @actiontokens/utils/seasonal-themes.
 */

/** The site the rows belong to (one per database). */
export const SEASONAL_PLATFORM_ID = "actiontokens";

/** The site's themes, a theme with no row using its defaults (switched on). */
export async function readSeasonalThemes(db: Context["db"]): Promise<SeasonalThemes> {
  const rows = await db.seasonalTheme.findMany({ where: { platformId: SEASONAL_PLATFORM_ID } });
  return seasonalThemesFromRows(rows, true);
}

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

const describe = (setting: SeasonalThemeSetting) =>
  `${setting.enabled ? "On" : "Off"}, ${setting.startsOn} to ${setting.endsOn}`;

/** Saves both themes and returns each changed one as label, before and after. */
export async function updateSeasonalThemes(
  ctx: Pick<Context, "db" | "activity">,
  input: SeasonalThemes,
) {
  ctx.activity.set({ targetType: "SeasonalTheme", targetId: SEASONAL_PLATFORM_ID });
  const before = await readSeasonalThemes(ctx.db);
  await ctx.db.$transaction(
    SEASONAL_THEME_IDS.map((theme) => {
      const data = {
        enabled: input[theme].enabled,
        startsOn: day(input[theme].startsOn),
        endsOn: day(input[theme].endsOn),
      };
      return ctx.db.seasonalTheme.upsert({
        where: { platformId_theme: { platformId: SEASONAL_PLATFORM_ID, theme } },
        create: { platformId: SEASONAL_PLATFORM_ID, theme, ...data },
        update: data,
      });
    }),
  );
  const changes = SEASONAL_THEME_IDS.filter(
    (theme) => describe(before[theme]) !== describe(input[theme]),
  ).map((theme) => ({
    theme,
    label: SEASONAL_THEME_LABELS[theme],
    before: describe(before[theme]),
    after: describe(input[theme]),
  }));
  return { changes };
}

/**
 * GET /api/seasonal-themes for every site: public, cached for a minute at the edge. While the
 * table is missing or the database is down the sites get the defaults, so a page never breaks
 * over its decorations.
 */
export async function seasonalThemesResponse(db: Context["db"]): Promise<Response> {
  let themes: SeasonalThemes;
  try {
    themes = await readSeasonalThemes(db);
  } catch {
    themes = defaultSeasonalThemes(true);
  }
  return Response.json(themes, {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=600" },
  });
}
