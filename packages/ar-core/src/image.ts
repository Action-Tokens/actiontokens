import { site } from "./site";

/**
 * The first usable picture of `candidates` (missing and blank ones are skipped, so `""` doesn't
 * win the way it would with `??`), else Action Tokens's own mark. Use it wherever a pin's picture is
 * shown: the pin's own image, then its artist's, then the site's.
 */
export const imageOrSite = (...candidates: readonly (string | null | undefined)[]): string =>
  candidates.find((c) => Boolean(c?.trim())) ?? site.assets.mark;
