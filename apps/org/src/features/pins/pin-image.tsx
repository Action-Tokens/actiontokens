"use client";

import { useState } from "react";

import { site } from "@actiontokens/ar-core/site";

/** Action Tokens's mark (`public/brand/`, the same file the AR app uses). */
export const SITE_MARK = site.assets.mark;

/**
 * The first usable picture of `candidates` (missing and blank ones are skipped), else Action Tokens's
 * mark. Use it wherever a pin's picture is shown: the pin's own image, then its artist's, then
 * the site's.
 */
export const imageOrMark = (...candidates: readonly (string | null | undefined)[]): string =>
  candidates.find((c) => Boolean(c?.trim())) ?? SITE_MARK;

/**
 * A pin's picture. It never shows an empty box or the browser's broken-image glyph: a missing
 * picture is Action Tokens's mark, and so is one that fails to load.
 */
export function PinImage({
  src,
  fallback,
  alt = "",
  className,
  loading,
}: {
  src: string | null | undefined;
  /** Tried when the pin has no picture of its own, before the mark (e.g. the artist's). */
  fallback?: string | null;
  alt?: string;
  className?: string;
  loading?: "lazy" | "eager";
}) {
  const wanted = imageOrMark(src, fallback);
  // Remember which URL failed, so a recycled component given a new picture gets a fresh chance.
  const [failed, setFailed] = useState<string | null>(null);
  const url = failed === wanted ? SITE_MARK : wanted;
  const isMark = url === SITE_MARK;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      loading={loading}
      className={isMark ? `${className ?? ""} bg-surface-2 object-contain p-1` : className}
      onError={() => setFailed(wanted)}
    />
  );
}
