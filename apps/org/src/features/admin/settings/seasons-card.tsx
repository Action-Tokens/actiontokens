"use client";

import { Loader2, PartyPopper, Snowflake, type LucideIcon } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@actiontokens/ui/components/button";
import { Input } from "@actiontokens/ui/components/input";
import { Skeleton } from "@actiontokens/ui/components/skeleton";
import { Switch } from "@actiontokens/ui/components/switch";
import { Field } from "@actiontokens/ui/patterns/form-page";
import {
  activeSeasonalTheme,
  SEASONAL_THEME_LABELS,
  validSeasonalThemeDates,
  type SeasonalThemeId,
  type SeasonalThemes,
} from "@actiontokens/utils/seasonal-themes";

import { api } from "~/trpc/react";

import { messageOf } from "../murals/model";
import { SettingCard } from "./setting-card";

const THEMES: { id: SeasonalThemeId; icon: LucideIcon; description: string }[] = [
  {
    id: "christmas",
    icon: Snowflake,
    description:
      "Falling snow in the site's colours, a string of lights along the top and Santa's sleigh dropping presents now and then.",
  },
  {
    id: "newYear",
    icon: PartyPopper,
    description:
      "Fireworks in the site's colours, gold sparkles and a small “Happy New Year” greeting visitors can close. Where its dates overlap Christmas, it shows instead.",
  },
];

/**
 * Admin › Settings › Seasons: switch the Christmas and New Year decorations on or off for every
 * Action Tokens site, and set the days they show. Visitors can still turn them off for themselves.
 */
export function SeasonsCard() {
  const themes = api.admin.settings.seasonalThemes.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  if (themes.isPending) return <Skeleton className="h-96 w-full rounded-[1.75rem]" />;
  if (!themes.data)
    return <p className="text-fg-muted text-sm">Couldn&apos;t load the holiday decorations.</p>;
  return <SeasonsForm key={JSON.stringify(themes.data)} saved={themes.data} />;
}

function SeasonsForm({ saved }: { saved: SeasonalThemes }) {
  const utils = api.useUtils();
  const [form, setForm] = useState(saved);
  const save = api.admin.settings.updateSeasonalThemes.useMutation({
    onSuccess: () => {
      toast.success("Holiday decorations saved");
      void utils.admin.settings.seasonalThemes.invalidate();
    },
    onError: (error) => toast.error(messageOf(error)),
  });
  const changed = JSON.stringify(form) !== JSON.stringify(saved);
  const valid = THEMES.every((theme) => validSeasonalThemeDates(form[theme.id]));
  const showing = activeSeasonalTheme(form);
  const set = (id: SeasonalThemeId, patch: Partial<SeasonalThemes[SeasonalThemeId]>) =>
    setForm({ ...form, [id]: { ...form[id], ...patch } });

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) save.mutate(form);
      }}
    >
      {THEMES.map((theme) => {
        const value = form[theme.id];
        const datesOk = validSeasonalThemeDates(value);
        return (
          <SettingCard
            key={theme.id}
            icon={theme.icon}
            title={SEASONAL_THEME_LABELS[theme.id]}
            description={theme.description}
            action={
              <Switch
                checked={value.enabled}
                onCheckedChange={(enabled) => set(theme.id, { enabled })}
                aria-label={`${SEASONAL_THEME_LABELS[theme.id]} decorations`}
              />
            }
          >
            <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
              <Field label="First day" htmlFor={`season-${theme.id}-start`}>
                <Input
                  id={`season-${theme.id}-start`}
                  type="date"
                  value={value.startsOn}
                  onChange={(event) => set(theme.id, { startsOn: event.target.value })}
                />
              </Field>
              <Field
                label="Last day"
                htmlFor={`season-${theme.id}-end`}
                error={datesOk ? null : "On or after the first day"}
              >
                <Input
                  id={`season-${theme.id}-end`}
                  type="date"
                  value={value.endsOn}
                  onChange={(event) => set(theme.id, { endsOn: event.target.value })}
                />
              </Field>
            </div>
          </SettingCard>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-fg-muted text-sm">
          {showing
            ? `Showing today: ${SEASONAL_THEME_LABELS[showing]}.`
            : "Nothing is showing today."}{" "}
          Each visitor&apos;s own date counts, and they can still turn the decorations off.
        </p>
        <Button
          type="submit"
          disabled={!changed || !valid || save.isPending}
          className="rounded-full"
        >
          {save.isPending && <Loader2 className="animate-spin" />}
          Save
        </Button>
      </div>
    </form>
  );
}
