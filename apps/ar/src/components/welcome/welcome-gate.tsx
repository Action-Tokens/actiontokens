"use client";

import { signOut, useSession } from "next-auth/react";

import { resignInWithCurrentApple, WelcomeGate as Gate } from "@actiontokens/wallet";

import { api } from "~/trpc/react";

const leave = () => void signOut({ callbackUrl: "/" });

/**
 * The welcome window after a sign-in: an Apple "Hide My Email" account confirms a real email
 * before it can go on. Nobody else sees anything (see `@actiontokens/wallet` WelcomeGate).
 */
export function WelcomeGate() {
  const { data: session, status } = useSession();
  const utils = api.useUtils();
  return (
    <Gate
      userId={status === "authenticated" ? (session?.user.id ?? null) : null}
      client={utils.client.welcome}
      signOut={leave}
      resignInWithApple={resignInWithCurrentApple}
      onFinished={() => void utils.invalidate()}
    />
  );
}
