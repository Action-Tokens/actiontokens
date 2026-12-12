import { verifyMessageSignature } from "@albedo-link/signature-verification";
import axios from "axios";
import { sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";

import type { Db, UserRole } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";
import { PLATFORM_ASSET, USER_ACCOUNT_URL } from "@actiontokens/wallet/config";
import { firebaseAuth } from "@actiontokens/wallet/firebase";
import {
  getOrCreateFirebaseUserFromApple,
  verifyFirebaseIdToken,
  verifyLoginChallenge,
} from "@actiontokens/wallet/server";
import {
  accountServiceResponseSchema,
  authCredentialSchema,
  WalletType,
} from "@actiontokens/wallet/shared";

/** What a successful sign-in resolves to (the shape NextAuth keeps in the JWT). */
export type AuthenticatedUser = {
  id: string;
  walletAddress: string;
  role: UserRole;
  name: string | null;
  email: string | null;
  image: string | null;
  walletType: WalletType;
  emailVerified: boolean;
};

/** Wallets that sign a server-issued challenge transaction to prove ownership. */
const SIGNED_CHALLENGE_WALLETS: readonly WalletType[] = [
  WalletType.rabet,
  WalletType.freighter,
  WalletType.walletConnect,
  WalletType.metamask,
  WalletType.xBull,
  WalletType.hana,
  WalletType.hotWallet,
];

/**
 * Turns a credential into a user: the one implementation every app's NextAuth
 * uses. `input` is whatever the browser sent, so it's validated here.
 *
 * Throws `WALLET_AUTH_FAILED` for a bad credential (Firebase error strings like
 * "Firebase: Error (auth/unverified-email)." are meant to reach the client).
 */
export async function authorizeCredentials(db: Db, input: unknown): Promise<AuthenticatedUser> {
  const parsed = authCredentialSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
      message: "That sign-in request is incomplete or malformed.",
    });
  }
  const credential = parsed.data;

  switch (credential.walletType) {
    case WalletType.emailPass: {
      const { email, password, fromAppSign } = credential;
      const { user } = await signInWithEmailAndPassword(firebaseAuth, email, password);
      if (!user.emailVerified) {
        await sendEmailVerification(user);
        throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
          message: "Firebase: Error (auth/unverified-email).",
        });
      }
      // Only an email Firebase has verified can open someone else's account.
      const confirmed = await confirmedOnHiddenAccount(db, user.email);
      if (confirmed) return signedIn(confirmed, credential.walletType);
      const publicKey = await custodialPublicKey({ email, uid: user.uid, fromAppSign });
      return signedIn(
        await findOrCreateUser(db, {
          publicKey,
          email,
          fromAppSign,
          method: credential.walletType,
        }),
        credential.walletType,
      );
    }

    case WalletType.albedo: {
      const { pubkey, signature, token, fromAppSign } = credential;
      if (!verifyMessageSignature(pubkey, token, signature)) throw invalidSignature();
      return signedIn(
        await findOrCreateUser(db, {
          publicKey: pubkey,
          fromAppSign,
          method: credential.walletType,
        }),
        credential.walletType,
      );
    }

    case WalletType.google:
    case WalletType.facebook: {
      const { token, email, fromAppSign } = credential;
      const decoded = await verifyFirebaseIdToken(token);
      const { uid } = decoded;
      // The email Google/Facebook vouched for (in the verified token), not the one the client sent.
      const confirmed = decoded.email_verified
        ? await confirmedOnHiddenAccount(db, decoded.email)
        : null;
      if (confirmed) return signedIn(confirmed, credential.walletType);
      const publicKey = await custodialPublicKey({ uid, email, fromAppSign });
      return signedIn(
        await findOrCreateUser(db, {
          publicKey,
          email,
          fromAppSign,
          method: credential.walletType,
        }),
        credential.walletType,
      );
    }

    case WalletType.apple: {
      const { appleToken, token, fromAppSign } = credential;
      let uid: string;
      let email = credential.email;
      /** The sign-in email as Apple/Firebase vouched for it, when they did. */
      let vouched: string | undefined;
      /** The sign-in email from the verified token: never the client's. */
      let tokenEmail: string | undefined;
      if (token) {
        const decoded = await verifyFirebaseIdToken(token);
        uid = decoded.uid;
        tokenEmail = decoded.email;
        email = decoded.email ?? email;
        if (decoded.email_verified) vouched = decoded.email;
      } else if (appleToken) {
        // The account comes from the Apple token itself, not from the email the client sent.
        const firebaseUser = await getOrCreateFirebaseUserFromApple(appleToken);
        uid = firebaseUser.uid;
        tokenEmail = firebaseUser.email;
        email = firebaseUser.email ?? email;
        if (firebaseUser.emailVerified) vouched = firebaseUser.email;
      } else {
        throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
          message: "Apple sign-in sent no token.",
        });
      }
      // A Hide My Email address joined to the account of the real email (the welcome window's
      // "continue as that account") signs in there. Looked up only by the token's email: a
      // client-sent one could name someone else's hidden address and open their account.
      const joined = tokenEmail ? await aliasedUser(db, tokenEmail) : null;
      if (joined) return signedIn(joined, credential.walletType);
      // A public Apple email that a Hide My Email account confirmed as its own.
      const confirmed = await confirmedOnHiddenAccount(db, vouched);
      if (confirmed) return signedIn(confirmed, credential.walletType);
      const publicKey = await custodialPublicKey({ uid, email, fromAppSign });
      return signedIn(
        await findOrCreateUser(db, {
          publicKey,
          email,
          fromAppSign,
          method: credential.walletType,
        }),
        credential.walletType,
      );
    }

    default: {
      if (!SIGNED_CHALLENGE_WALLETS.includes(credential.walletType)) {
        throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
          message: "That wallet can't sign in here.",
        });
      }
      const { pubkey, signedXDR, fromAppSign } = credential;
      if (!verifyLoginChallenge({ publicKey: pubkey, xdr: signedXDR })) throw invalidSignature();
      return signedIn(
        await findOrCreateUser(db, {
          publicKey: pubkey,
          fromAppSign,
          method: credential.walletType,
        }),
        credential.walletType,
      );
    }
  }
}

/** The account a Hide My Email address was joined to (`EmailAlias`), if any. */
async function aliasedUser(db: Db, email: string) {
  const alias = await db.emailAlias.findUnique({
    where: { email: email.trim().toLowerCase() },
    include: { user: true },
  });
  return alias?.user ?? null;
}

/**
 * One person, one account: the Hide My Email account that confirmed this email as its real one
 * (the welcome window), when no account signs in with the email itself yet. Signing in with
 * Google, Facebook, email + password or a public Apple email then opens that account instead of
 * making a second one.
 *
 * Callers pass only an email the provider verified, never the client's.
 */
async function confirmedOnHiddenAccount(db: Db, email: string | null | undefined) {
  const clean = email?.trim().toLowerCase();
  if (!clean || clean.endsWith("@privaterelay.appleid.com")) return null;
  const owner = await db.user.findFirst({
    where: { email: { equals: clean, mode: "insensitive" } },
    select: { id: true },
  });
  if (owner) return null; // that account is the one; the usual path finds it
  const user = await db.user.findFirst({
    where: { contactEmail: { equals: clean, mode: "insensitive" } },
  });
  // Its own (hidden) email stays the session's: custodial signing is keyed by it.
  return user?.email ? user : null;
}

const invalidSignature = () =>
  new AppError(ErrorCodes.WALLET_AUTH_FAILED, { message: "Invalid signature" });

type UserRow = Awaited<ReturnType<typeof findOrCreateUser>>;

function signedIn(user: UserRow, walletType: WalletType): AuthenticatedUser {
  if (user.suspendedAt) throw new AppError(ErrorCodes.AUTH_SUSPENDED);
  return {
    id: user.id,
    walletAddress: user.walletAddress!,
    role: user.role,
    name: user.displayName ?? user.username,
    email: user.email,
    image: user.avatarUrl,
    walletType,
    // Custodial sign-ins only get here with a verified email; wallets have none to verify.
    emailVerified: true,
  };
}

/** The user for a wallet: created on first sign-in, email and sign-up method filled in later if missing. */
export async function findOrCreateUser(
  db: Db,
  input: {
    publicKey: string;
    email?: string;
    fromAppSign?: string;
    method: WalletType;
    /** False for an account made for someone else (a gift, a guest order): nobody proved the email yet */
    emailVerified?: boolean;
  },
) {
  const { publicKey, email, method } = input;
  const verifiedAt = input.emailVerified === false ? null : new Date();
  const existing = await db.user.findUnique({ where: { walletAddress: publicKey } });
  if (!existing) {
    return db.user.create({
      data: {
        walletAddress: publicKey,
        email,
        emailVerifiedAt: email ? verifiedAt : null,
        signUpMethod: method,
        signedUpFromApp: input.fromAppSign === "true",
      },
    });
  }
  const missing = {
    ...(!existing.email && email ? { email, emailVerifiedAt: verifiedAt } : {}),
    ...(!existing.signUpMethod ? { signUpMethod: method } : {}),
  };
  return Object.keys(missing).length > 0
    ? db.user.update({ where: { id: existing.id }, data: missing })
    : existing;
}

/** Asks the accounts service for (and, the first time, creates) a Firebase user's Stellar account. */
export async function custodialPublicKey(input: {
  uid: string;
  email: string;
  fromAppSign: string | undefined;
}) {
  const response = await axios.get<unknown>(USER_ACCOUNT_URL, {
    params: {
      uid: input.uid,
      email: input.email,
      from: PLATFORM_ASSET.code,
      fromAppSign: input.fromAppSign ? "true" : "false",
    },
  });
  return accountServiceResponseSchema.parse(response.data).publicKey;
}
