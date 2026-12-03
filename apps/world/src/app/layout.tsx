import "~/styles/globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { TRPCReactProvider } from "~/trpc/react";

import { AuthProviders } from "./providers";

export const metadata: Metadata = {
  title: { default: "Actionverse · Action Tokens", template: "%s · Actionverse" },
  description: "Walk the PLOT district on Mars: see every plot, who holds it, and visit it.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#1a0f0c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" data-theme="dark">
      <body className="overscroll-none">
        <TRPCReactProvider>
          <AuthProviders>{children}</AuthProviders>
        </TRPCReactProvider>
      </body>
    </html>
  );
}
