import { randomInt } from "node:crypto";

import { z } from "zod";

import { AppError, ErrorCodes } from "@actiontokens/errors";
import { isOwnS3Url, signImageUpload } from "@actiontokens/storage";
import { truncateMiddle } from "@actiontokens/utils/string";
import { WalletType } from "@actiontokens/wallet/shared";

import {
  accountForEmail,
  BRAND_NAME,
  CODE_MAX_ATTEMPTS,
  CODE_TTL_MS,
  CODES_PER_HOUR,
  codeEmail,
  hashCode,
  HAS_ITEMS_MESSAGE,
  hasOwnItems,
  isPrivateRelay,
  isUniqueClash,
  needsContactEmail,
  normalizeEmail,
  sameHash,
  TERMS_VERSION,
  verifiedCode,
} from "../services/account/welcome";
import { sendEmail } from "../services/email/mailer";
import { authedProcedure, createRouter } from "../trpc";

/**
 * The welcome window after sign-in (see services/account/welcome): Apple "Hide My Email" accounts
 * confirm a real email with a code. Used by every web app; shared with a future mobile app.
 */

export type OnboardingSurface = "app" | "web";
const surfaceInput = z.enum(["app", "web"]).default("web");

const methodOf = (walletType: string): "google" | "email" | "apple" | "wallet" => {
  switch (walletType as WalletType) {
    case WalletType.google:
    case WalletType.facebook:
      return "google";
    case WalletType.emailPass:
      return "email";
    case WalletType.apple:
      return "apple";
    default:
      return "wallet";
  }
};

/**
 * A wallet-made name isn't a real name, so the profile step starts empty for it. A name taken
 * from the email ("sam.lee") is kept as the starting value.
 */
const realName = (id: string, name: string | null) =>
  name && name !== truncateMiddle(id) && name !== truncateMiddle(id, 4, 4) ? name : null;

const declaredImage = z.object({
  fileName: z.string().max(255),
  fileType: z.string().regex(/^image\//, "Only images can be used here"),
  fileSize: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024),
  checksum: z.string().max(100),
});

export const welcomeRouter = createRouter({
  /** Whether the window shows, and which steps. `surface`: "web" shows it for Hide My Email only. */
  state: authedProcedure
    .input(z.object({ surface: surfaceInput }).nullish())
    .query(async ({ ctx, input }) => {
      const surface: OnboardingSurface = input?.surface ?? "web";
      const { id, walletType } = ctx.session.user;
      const user = await ctx.db.user.findUnique({
        where: { id },
        select: {
          displayName: true,
          email: true,
          contactEmail: true,
          avatarUrl: true,
          onboardedAt: true,
        },
      });
      if (!user) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "User not found" });

      const needsRealEmail = needsContactEmail(walletType, user);
      const profileStep = surface === "app" && !user.onboardedAt;
      return {
        needed: needsRealEmail || profileStep,
        termsVersion: TERMS_VERSION,
        account: {
          method: methodOf(walletType),
          /** The sign-in email (the hidden Apple one for Hide My Email). */
          email: user.email,
          name: realName(id, user.displayName),
          image: user.avatarUrl,
          needsRealEmail,
          profileStep,
        },
      };
    }),

  /** Name and photo, both optional (null clears). */
  saveProfile: authedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(100).nullable().optional(),
        image: z.url().nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.image && !isOwnS3Url(input.image)) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Images must be uploaded through the site",
        });
      }
      await ctx.db.user.update({
        where: { id: ctx.session.user.id },
        data: { displayName: input.name ?? undefined, avatarUrl: input.image },
      });
      return { ok: true };
    }),

  /** A presigned upload for the profile photo. */
  imageUploadUrl: authedProcedure
    .input(declaredImage)
    .mutation(({ input, ctx }) =>
      signImageUpload(input, { owner: "users", ownerId: ctx.session.user.id, kind: "avatars" }),
    ),

  /** Emails a 6-digit code to confirm a real email (for Hide My Email accounts). */
  sendEmailCode: authedProcedure
    .input(z.object({ email: z.email().max(254) }))
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const email = normalizeEmail(input.email);
      if (isPrivateRelay(email)) {
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "Use your real email, not the hidden Apple one.",
        });
      }
      const recent = await ctx.db.emailCode.count({
        where: { userId: me, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
      });
      if (recent >= CODES_PER_HOUR) {
        throw new AppError(ErrorCodes.RATE_LIMITED, {
          message: "Too many codes. Try again in an hour.",
        });
      }

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      // Only the newest code works.
      await ctx.db.emailCode.deleteMany({ where: { userId: me, verifiedAt: null } });
      const row = await ctx.db.emailCode.create({
        data: {
          userId: me,
          email,
          codeHash: hashCode(me, email, code),
          expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
      });
      let sent = false;
      try {
        sent = await sendEmail({ to: email, ...codeEmail(code) });
      } catch (cause) {
        await ctx.db.emailCode.delete({ where: { id: row.id } });
        throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
          message: "Couldn't send the email. Try again in a moment.",
          cause,
        });
      }
      if (!sent) {
        // Never sent: it mustn't count against the hourly limit.
        await ctx.db.emailCode.delete({ where: { id: row.id } });
        throw new AppError(ErrorCodes.CONFIG_MISSING, {
          message: `Email isn't set up on this server (SMTP_HOST / MAIL_FROM), so ${BRAND_NAME} can't send a code.`,
        });
      }
      return { sent: true };
    }),

  /**
   * Checks the code. A free email is saved as the account's confirmed email; one that already
   * has an account returns that account, to continue into.
   */
  verifyEmailCode: authedProcedure
    .input(
      z.object({
        email: z.email().max(254),
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const email = normalizeEmail(input.email);
      const pending = await ctx.db.emailCode.findFirst({
        where: { userId: me, email, verifiedAt: null },
        orderBy: { createdAt: "desc" },
      });
      if (!pending || pending.expiresAt < new Date()) {
        throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
          message: "That code has expired. Send a new one.",
        });
      }
      if (pending.attempts >= CODE_MAX_ATTEMPTS) {
        throw new AppError(ErrorCodes.RATE_LIMITED, {
          message: "Too many tries. Send a new code.",
        });
      }
      if (!sameHash(pending.codeHash, hashCode(me, email, input.code))) {
        await ctx.db.emailCode.update({
          where: { id: pending.id },
          data: { attempts: { increment: 1 } },
        });
        throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: "That code isn't right" });
      }
      await ctx.db.emailCode.update({
        where: { id: pending.id },
        data: { verifiedAt: new Date() },
      });

      const existing = await accountForEmail(ctx.db, email, me);
      if (existing) {
        if (await hasOwnItems(ctx.db, me)) {
          throw new AppError(ErrorCodes.RESOURCE_CONFLICT, { message: HAS_ITEMS_MESSAGE });
        }
        return {
          kind: "existing" as const,
          account: {
            // Its real name, else what a new account would be called now.
            name:
              realName(existing.id, existing.displayName) ??
              existing.username ??
              (existing.email?.split("@")[0] ? existing.email.split("@")[0]! : null) ??
              truncateMiddle(existing.id, 4, 4),
            image: existing.avatarUrl,
            wallet: existing.id,
          },
        };
      }
      try {
        await ctx.db.user.update({ where: { id: me }, data: { contactEmail: email } });
      } catch (e) {
        if (isUniqueClash(e, "contactEmail")) {
          throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
            message: "That email was just confirmed on another account.",
          });
        }
        throw e;
      }
      return { kind: "confirmed" as const };
    }),

  /**
   * After `verifyEmailCode` found an account: this Apple login (its hidden email) signs in to
   * that account from now on. Returns that account, so the caller can start a session for it;
   * this login's own account (always empty: one with items can't be joined) is left as it is.
   */
  continueAsExisting: authedProcedure.mutation(async ({ ctx }) => {
    const me = ctx.session.user.id;
    const self = await ctx.db.user.findUnique({ where: { id: me }, select: { email: true } });
    const relay = self?.email ? normalizeEmail(self.email) : null;
    if (!relay || !isPrivateRelay(relay)) {
      throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
        message: "Only a hidden Apple email can be joined to another account.",
      });
    }
    const confirmed = await verifiedCode(ctx.db, me);
    if (!confirmed) {
      throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
        message: "Confirm the email again first.",
      });
    }
    const target = await accountForEmail(ctx.db, confirmed.email, me);
    if (!target?.email) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
        message: "That account isn't there any more.",
      });
    }
    // Checked again here: the join must never strand this login's own items.
    if (await hasOwnItems(ctx.db, me)) {
      throw new AppError(ErrorCodes.RESOURCE_CONFLICT, { message: HAS_ITEMS_MESSAGE });
    }
    await ctx.db.emailAlias.upsert({
      where: { email: relay },
      create: { email: relay, userId: target.id },
      update: { userId: target.id },
    });
    await ctx.db.emailCode.deleteMany({ where: { userId: me } });
    ctx.activity.set({ targetType: "User", targetId: target.id });
    return {
      id: target.id,
      name: target.displayName,
      email: target.email,
      image: target.avatarUrl,
    };
  }),

  /**
   * Closes the window for good (finished or skipped) and records the current terms. A Hide My
   * Email account can't do either until it has confirmed a real email.
   */
  finish: authedProcedure
    .input(z.object({ surface: surfaceInput, skipped: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      const { id: me, walletType } = ctx.session.user;
      const user = await ctx.db.user.findUnique({
        where: { id: me },
        select: { email: true, contactEmail: true },
      });
      if (!user) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "User not found" });
      if (needsContactEmail(walletType, user)) {
        throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
          message: "Confirm your email first.",
        });
      }
      const now = new Date();
      await ctx.db.user.update({
        where: { id: me },
        data: { termsAcceptedAt: now, termsVersion: TERMS_VERSION, onboardedAt: now },
      });
      return { ok: true, skipped: input.skipped, termsVersion: TERMS_VERSION };
    }),
});
