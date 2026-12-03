"use client";

import { SessionProvider } from "next-auth/react";
import type { ReactNode } from "react";

// The sign-in dialog (wallets, email, Google) and the toaster it uses, shared with the other apps.
import { ConnectWalletPopups } from "@actiontokens/wallet";

/** The signed-in session, and the connect-wallet dialog mounted once for the whole world. */
export function AuthProviders({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <ConnectWalletPopups className="" />
    </SessionProvider>
  );
}
