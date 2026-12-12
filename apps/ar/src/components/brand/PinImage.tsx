import { useState } from "react";

import { imageOrSite } from "@actiontokens/ar-core/image";

/**
 * A pin's picture. The server already falls back (pin → artist → site), but a URL it sent can
 * still be empty or dead, so this swaps to Action Tokens's mark instead of showing the browser's
 * broken-image glyph.
 */
export function PinImage({
  src,
  alt = "",
  className,
  loading,
  onLoad,
}: {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  loading?: "lazy" | "eager";
  onLoad?: () => void;
}) {
  // Remember which URL failed, so a recycled component given a new picture gets a fresh chance.
  const [failedSrc, setFailedSrc] = useState<string | null | undefined>();
  const failed = failedSrc === src;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={failed ? imageOrSite() : imageOrSite(src)}
      alt={alt}
      className={className}
      loading={loading}
      onLoad={onLoad}
      onError={() => setFailedSrc(src)}
    />
  );
}
