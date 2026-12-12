import { createHash, timingSafeEqual } from "node:crypto";

import type { Db } from "@actiontokens/db";
import { CUSTODIAL_WALLET_TYPES } from "@actiontokens/wallet/shared";

/**
 * ── The welcome window ─────────────────────────────────────────────────────
 *
 * Apple "Hide My Email" accounts (app and web) confirm a real email with a
 * 6-digit code before they can use the site: a relay address can't be reached.
 * Apple's hidden address stays the account's `email` (the custodial wallet is
 * keyed by it); the real one goes in `contactEmail`. When the real email
 * already has an account, the hidden address becomes an `EmailAlias` of it, so
 * every later Apple sign-in lands in that account.
 */

/** The name in the code email. */
export const BRAND_NAME = process.env.BRAND_NAME ?? "Action Tokens";

/** Bump when the terms change; everyone accepts the new version once. */
export const TERMS_VERSION = "2026-12-11";

export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const CODES_PER_HOUR = 5;
/** How long after confirming the code "continue as that account" still works. */
export const VERIFIED_WINDOW_MS = 30 * 60_000;

export const isPrivateRelay = (email?: string | null) =>
  !!email && /@privaterelay\.appleid\.com$/i.test(email);

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const hashCode = (userId: string, email: string, code: string) =>
  createHash("sha256").update(`${userId}:${email}:${code}`).digest("hex");

export const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A Hide My Email Apple account that hasn't confirmed a real email yet. */
export const needsContactEmail = (
  walletType: string,
  user: { email: string | null; contactEmail: string | null },
) => walletType === "apple" && isPrivateRelay(user.email) && !user.contactEmail;

/** A unique-index clash on `users.<field>` (the index name is in the message with the pg adapter). */
export const isUniqueClash = (e: unknown, field: string) => {
  // By code, not `instanceof`: the client that throws can be a different copy of Prisma's runtime.
  const err = e as { code?: unknown; message?: unknown; meta?: { target?: unknown } } | null;
  if (err?.code !== "P2002") return false;
  const index = `users_${field}_key`;
  const target = err.meta?.target;
  return (
    (typeof err.message === "string" && err.message.includes(index)) ||
    (Array.isArray(target) ? target.includes(field) : target === index)
  );
};

export function codeEmail(code: string) {
  const name = BRAND_NAME;
  return {
    subject: `${code} is your ${name} code`,
    text: [
      `Your ${name} code is ${code}.`,
      "",
      "Enter it on the site to confirm this email. It works for 10 minutes.",
      "If you didn't ask for it, you can ignore this email.",
    ].join("\n"),
    html: `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f4f4f6;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:20px;padding:32px;text-align:center">
<p style="margin:0 0 8px;font-size:13px;letter-spacing:3px;text-transform:uppercase;font-weight:700">${escapeHtml(name)}</p>
<h1 style="margin:0 0 20px;font-size:20px">Confirm your email</h1>
<p style="margin:0 0 8px;font-size:38px;letter-spacing:10px;font-weight:800;font-family:Menlo,monospace">${escapeHtml(code)}</p>
<p style="margin:16px 0 0;font-size:14px;line-height:21px;color:#55605a">Enter this code on the site. It works for 10 minutes.<br>If you didn't ask for it, you can ignore this email.</p>
</div></body></html>`,
  };
}

/** The verified code this user may still act on, if any. */
export function verifiedCode(db: Db, userId: string) {
  return db.emailCode.findFirst({
    where: { userId, verifiedAt: { gte: new Date(Date.now() - VERIFIED_WINDOW_MS) } },
    orderBy: { verifiedAt: "desc" },
  });
}

/**
 * Whether an account has anything of its own: items, coins, rewards, purchases, bounty wins,
 * pin claims or an organization page. Joining a Hide My Email login to another account leaves its
 * own account behind, so one that has any of this can't be joined (nothing gets stranded).
 */
export async function hasOwnItems(db: Db, userId: string) {
  const found = await Promise.all([
    db.ownership.findFirst({ where: { userId }, select: { userId: true } }),
    db.pinClaim.findFirst({ where: { userId }, select: { id: true } }),
    db.coinBalance.findFirst({ where: { userId, balance: { gt: 0 } }, select: { userId: true } }),
    db.redeemClaim.findFirst({ where: { userId }, select: { id: true } }),
    db.order.findFirst({ where: { buyerId: userId }, select: { id: true } }),
    db.bountyWinner.findFirst({ where: { userId }, select: { id: true } }),
    db.organization.findUnique({ where: { userId }, select: { id: true } }),
  ]);
  return found.some(Boolean);
}

export const HAS_ITEMS_MESSAGE =
  "That email already has an account, but this Apple login has its own collection, so the two can’t be joined. Use a different email, or contact support to move your items.";

/** The other account that owns `email`, either as its login email or its confirmed email. */
export function accountForEmail(db: Db, email: string, exceptUserId: string) {
  return db.user.findFirst({
    where: {
      id: { not: exceptUserId },
      AND: [
        {
          OR: [
            { email: { equals: email, mode: "insensitive" } },
            { contactEmail: { equals: email, mode: "insensitive" } },
          ],
        },
        // Only accounts whose keys the server holds: an Apple login joined to a browser-wallet
        // account couldn't sign anything.
        { OR: [{ signUpMethod: null }, { signUpMethod: { in: [...CUSTODIAL_WALLET_TYPES] } }] },
      ],
    },
    select: { id: true, displayName: true, username: true, avatarUrl: true, email: true },
  });
}
