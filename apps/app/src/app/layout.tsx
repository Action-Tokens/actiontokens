import "~/styles/globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { HolidayEffects } from "@actiontokens/ui/components/holiday-effects";
import { sharedThemeSeedScript } from "@actiontokens/ui/lib/shared-theme";

import { deckFonts } from "~/features/home/landing-fonts";

import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "Action Tokens: own the music you love", template: "%s · Action Tokens" },
  description: "Buy, collect and stream music from the organizations you love, on Stellar.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c1112" },
    { media: "(prefers-color-scheme: light)", color: "#f5f7f6" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: next-themes sets data-theme before hydration.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The theme the other Action Tokens sites chose, in place before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: sharedThemeSeedScript("theme") }} />
      </head>
      <body className={deckFonts}>
        <Providers>{children}</Providers>
        <HolidayEffects />
      </body>
    </html>
  );
}
