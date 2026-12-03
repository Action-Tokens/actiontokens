"use client";

import { Wallet } from "lucide-react";
import { useSession } from "next-auth/react";

import { useConnectWalletDialogStore } from "@actiontokens/wallet";

import { HudButton } from "./panel";

const short = (wallet: string) => `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

/**
 * Sign in with a Stellar wallet (Freighter, xBull, Albedo, LOBSTR, WalletConnect…), email or
 * Google, through the same dialog as the other Action Tokens apps. Signed in, it shows the
 * wallet; clicking it opens the dialog again, with the account and Log out.
 */
export function WalletButton() {
  const session = useSession();
  const open = useConnectWalletDialogStore((s) => s.setIsOpen);
  const wallet = (session.data?.user as { walletAddress?: string; id?: string } | undefined)
    ?.walletAddress;

  if (session.status === "loading") return null;
  if (session.status !== "authenticated")
    return (
      <button
        type="button"
        onClick={() => open(true)}
        className="flex h-9 items-center gap-1.5 rounded-xl bg-[#4dff2a] px-3 text-sm font-semibold text-black shadow hover:brightness-110"
      >
        <Wallet className="size-4" />
        <span className="hidden sm:inline">Connect wallet</span>
      </button>
    );
  return (
    <HudButton active={false} onClick={() => open(true)} title="Your account" className="px-2.5">
      <Wallet className="size-4 text-[#4dff2a]" />
      <span className="hidden font-mono text-xs md:inline">
        {wallet ? short(wallet) : (session.data?.user?.name ?? "Account")}
      </span>
    </HudButton>
  );
}
