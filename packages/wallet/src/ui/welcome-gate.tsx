"use client";

import { Loader2, MailCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@actiontokens/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@actiontokens/ui/components/dialog";
import { Input } from "@actiontokens/ui/components/input";

/** The person who owns an email that was just confirmed, already on another account. */
export type ExistingAccount = { name: string; image?: string | null; wallet: string };
export type VerifyResult = { kind: "confirmed" } | { kind: "existing"; account: ExistingAccount };

/** What `welcome.state` answers (the shared tRPC router). */
export type WelcomeState = {
  needed: boolean;
  account: { email: string | null; needsRealEmail: boolean };
};

/**
 * The app's plain tRPC client for the `welcome` router (`api.useUtils().client.welcome`), typed
 * by shape so every app's router fits.
 */
export type WelcomeClient = {
  state: { query: (input?: { surface?: "app" | "web" }) => Promise<WelcomeState> };
  sendEmailCode: { mutate: (input: { email: string }) => Promise<unknown> };
  verifyEmailCode: { mutate: (input: { email: string; code: string }) => Promise<VerifyResult> };
  continueAsExisting: { mutate: () => Promise<{ id: string }> };
  finish: { mutate: (input: { surface?: "app" | "web"; skipped?: boolean }) => Promise<unknown> };
};

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

const maskRelay = (email: string | null) => {
  const [local = "", domain = ""] = (email ?? "").split("@");
  return `${local.slice(0, 4)}•••@${domain}`;
};

type Step = "email" | "code" | "existing" | "done";

/**
 * ── Welcome gate (web) ─────────────────────────────────────────────────────
 *
 * After sign-in, asks the server whether this account has to confirm a real email (Apple
 * "Hide My Email" only; nobody else sees anything) and covers the page until it has. Once shown
 * it stays up until the finish, even when "continue as that account" swaps the signed-in user.
 */
export function WelcomeGate({
  userId,
  client,
  signOut,
  resignInWithApple,
  onFinished,
}: {
  /** The signed-in user, or null. */
  userId: string | null;
  client: WelcomeClient;
  signOut: () => void;
  /** Starts a session again from the Apple login in this browser (after joining). */
  resignInWithApple: () => Promise<boolean>;
  /** After the finish: refresh whatever the app shows about the user. */
  onFinished?: () => void;
}) {
  // The users this window belongs to: whoever it was opened for, plus the account joined mid-way.
  const [shown, setShown] = useState<{ owners: string[]; relay: string | null } | null>(null);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const ownedHere = !!userId && !!shown?.owners.includes(userId);

  useEffect(() => {
    if (!userId || ownedHere || closedFor === userId) return;
    let live = true;
    client.state
      .query({ surface: "web" })
      .then((s) => {
        if (live && s.needed) setShown({ owners: [userId], relay: s.account.email });
      })
      .catch(() => undefined); // offline: ask again on the next sign-in or visit
    return () => {
      live = false;
    };
  }, [userId, ownedHere, closedFor, client]);

  if (!shown || !ownedHere) return null;

  return (
    <WelcomeWindow
      relay={shown.relay}
      client={client}
      onJoined={(id) => setShown((s) => s && { ...s, owners: [...s.owners, id] })}
      resignInWithApple={resignInWithApple}
      leave={() => {
        setShown(null);
        signOut();
      }}
      onDone={() => {
        setClosedFor(userId);
        setShown(null);
        onFinished?.();
      }}
    />
  );
}

function WelcomeWindow({
  relay,
  client,
  onJoined,
  resignInWithApple,
  leave,
  onDone,
}: {
  relay: string | null;
  client: WelcomeClient;
  onJoined: (id: string) => void;
  resignInWithApple: () => Promise<boolean>;
  leave: () => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [existing, setExisting] = useState<ExistingAccount | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useMemo(
    () => async (work: () => Promise<void>, fallback: string) => {
      setBusy(true);
      setError(null);
      try {
        await work();
      } catch (e) {
        setError(errorText(e, fallback));
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const sendCode = () =>
    run(async () => {
      await client.sendEmailCode.mutate({ email: email.trim() });
      setCode("");
      setStep("code");
    }, "Couldn’t send the code. Try again.");

  const verify = () =>
    run(async () => {
      const result = await client.verifyEmailCode.mutate({ email: email.trim(), code });
      if (result.kind === "existing") {
        setExisting(result.account);
        setStep("existing");
        return;
      }
      await client.finish.mutate({ surface: "web" });
      setStep("done");
    }, "Couldn’t check the code. Try again.");

  const join = () =>
    run(async () => {
      const joined = await client.continueAsExisting.mutate();
      onJoined(joined.id);
      // The Apple login in this browser now resolves to the joined account. If it can't be
      // reused (expired, or another browser), sign out: the join is saved, so the next Sign in
      // with Apple opens that account.
      if (!(await resignInWithApple())) {
        leave();
        return;
      }
      await client.finish.mutate({ surface: "web" });
      setStep("done");
    }, "Couldn’t join the account. Try again.");

  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="max-w-md"
      >
        {step === "email" && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <DialogTitle>Add your email</DialogTitle>
            <DialogDescription>
              You signed in with Hide My Email{relay ? ` (${maskRelay(relay)})` : ""}, so we
              can’t reach you. Add the email you actually use and we’ll send a code to confirm it.
            </DialogDescription>
            <Input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="Your email"
              required
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.includes("@")}>
              {busy && <Loader2 className="animate-spin" />} Send code
            </Button>
            <Button type="button" variant="ghost" onClick={leave}>
              Sign out
            </Button>
          </form>
        )}

        {step === "code" && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <DialogTitle>Enter the code</DialogTitle>
            <DialogDescription>
              We sent a 6-digit code to {email.trim()}. It works for 10 minutes.
            </DialogDescription>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              aria-label="6-digit code"
              className="text-center font-mono text-2xl tracking-[0.5em]"
              autoFocus
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || code.length !== 6}>
              {busy && <Loader2 className="animate-spin" />} Confirm
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep("email")} disabled={busy}>
              Use a different email
            </Button>
          </form>
        )}

        {step === "existing" && existing && (
          <div className="grid gap-4">
            <DialogTitle>{email.trim()} already has an account</DialogTitle>
            <DialogDescription>
              Continue as {existing.name} and Sign in with Apple will open that account from now
              on.
            </DialogDescription>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button onClick={() => void join()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Continue as {existing.name}
            </Button>
            <Button variant="ghost" onClick={() => setStep("email")} disabled={busy}>
              Use a different email
            </Button>
          </div>
        )}

        {step === "done" && (
          <div className="grid justify-items-center gap-4 text-center">
            <MailCheck className="size-10 text-primary" />
            <DialogTitle>You’re all set</DialogTitle>
            <DialogDescription>Your email is confirmed.</DialogDescription>
            <Button onClick={onDone}>Continue</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
