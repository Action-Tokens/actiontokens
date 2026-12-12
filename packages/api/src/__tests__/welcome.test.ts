import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Db } from "@actiontokens/db";

import { createContext, type SessionUser } from "../context";
import { appRouter } from "../root-app";
import type { ChainGateway } from "../services/chain-gateway";
import { hashCode } from "../services/account/welcome";
import { createCallerFactory } from "../trpc";

const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../services/email/mailer", () => mail);
vi.mock("@actiontokens/storage", () => ({
  signImageUpload: vi.fn(),
  isOwnS3Url: (url: string) => url.startsWith("https://cdn.example/"),
}));

const RELAY = "x7k2@privaterelay.appleid.com";
const apple: SessionUser = { id: "hidden", role: "FAN", walletAddress: "GH", walletType: "apple" };

type Row = Record<string, unknown>;

function setup(
  opts: {
    user?: Row;
    owner?: Row | null;
    items?: boolean;
    pending?: Row | null;
    session?: SessionUser;
  } = {},
) {
  const user = { email: RELAY, contactEmail: null, onboardedAt: null, ...opts.user };
  const db = {
    user: {
      findUnique: vi.fn(() => Promise.resolve({ displayName: null, avatarUrl: null, ...user })),
      findFirst: vi.fn(() => Promise.resolve(opts.owner ?? null)),
      update: vi.fn().mockResolvedValue({}),
    },
    emailCode: {
      count: vi.fn().mockResolvedValue(0),
      deleteMany: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: "code1" }),
      delete: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      findFirst: vi.fn(() => Promise.resolve(opts.pending ?? null)),
    },
    emailAlias: { upsert: vi.fn().mockResolvedValue({}) },
    ownership: { findFirst: vi.fn(() => Promise.resolve(opts.items ? { userId: "hidden" } : null)) },
    pinClaim: { findFirst: vi.fn().mockResolvedValue(null) },
    coinBalance: { findFirst: vi.fn().mockResolvedValue(null) },
    redeemClaim: { findFirst: vi.fn().mockResolvedValue(null) },
    order: { findFirst: vi.fn().mockResolvedValue(null) },
    bountyWinner: { findFirst: vi.fn().mockResolvedValue(null) },
    organization: { findUnique: vi.fn().mockResolvedValue(null) },
    activityLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const caller = createCallerFactory(appRouter)(
    createContext({
      db: db as unknown as Db,
      chain: {} as ChainGateway,
      app: "app",
      session: { user: opts.session ?? apple },
    }),
  );
  return { db, caller: caller.welcome };
}

beforeEach(() => {
  mail.sendEmail.mockReset().mockResolvedValue(true);
});

describe("welcome.state", () => {
  it("opens the window for a Hide My Email Apple account with no confirmed email", async () => {
    const { caller } = setup();
    expect(await caller.state({ surface: "web" })).toMatchObject({
      needed: true,
      account: { needsRealEmail: true },
    });
  });

  it("stays closed once an email is confirmed, and for everyone who isn't Hide My Email", async () => {
    expect((await setup({ user: { contactEmail: "sam@gmail.com" } }).caller.state()).needed).toBe(
      false,
    );
    const google = setup({
      user: { email: "sam@gmail.com" },
      session: { ...apple, walletType: "google" },
    });
    expect((await google.caller.state()).needed).toBe(false);
  });
});

describe("welcome.sendEmailCode", () => {
  it("emails a code and stores only its hash", async () => {
    const { caller, db } = setup();
    await caller.sendEmailCode({ email: "Sam@Gmail.com" });
    const sent = mail.sendEmail.mock.calls[0]?.[0] as { to: string; text: string };
    expect(sent.to).toBe("sam@gmail.com");
    const code = /code is (\d{6})/.exec(sent.text)?.[1];
    expect(code).toBeTruthy();
    const stored = (db.emailCode.create.mock.calls[0]?.[0] as { data: { codeHash: string } }).data;
    expect(stored.codeHash).toBe(hashCode("hidden", "sam@gmail.com", code!));
  });

  it("refuses the hidden Apple address, and gives the code back when email isn't set up", async () => {
    await expect(setup().caller.sendEmailCode({ email: RELAY })).rejects.toThrow(/real email/);
    const { caller, db } = setup();
    mail.sendEmail.mockResolvedValue(false);
    await expect(caller.sendEmailCode({ email: "sam@gmail.com" })).rejects.toThrow(/isn't set up/);
    expect(db.emailCode.delete).toHaveBeenCalled();
  });
});

describe("welcome.verifyEmailCode", () => {
  const pending = (code: string) => ({
    id: "c1",
    email: "sam@gmail.com",
    codeHash: hashCode("hidden", "sam@gmail.com", code),
    attempts: 0,
    expiresAt: new Date(Date.now() + 60_000),
  });

  it("saves a free email as the account's confirmed email", async () => {
    const { caller, db } = setup({ pending: pending("123456") });
    expect(await caller.verifyEmailCode({ email: "sam@gmail.com", code: "123456" })).toEqual({
      kind: "confirmed",
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "hidden" },
      data: { contactEmail: "sam@gmail.com" },
    });
  });

  it("counts a wrong code against the five tries", async () => {
    const { caller, db } = setup({ pending: pending("123456") });
    await expect(caller.verifyEmailCode({ email: "sam@gmail.com", code: "000000" })).rejects.toThrow(
      /isn't right/,
    );
    expect(db.emailCode.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { attempts: { increment: 1 } },
    });
  });

  it("offers the account that owns the email, unless this login has items of its own", async () => {
    const owner = { id: "sam", displayName: "Sam", email: "sam@gmail.com", avatarUrl: null };
    const joinable = setup({ pending: pending("123456"), owner });
    expect(
      await joinable.caller.verifyEmailCode({ email: "sam@gmail.com", code: "123456" }),
    ).toMatchObject({ kind: "existing", account: { name: "Sam" } });

    const stranded = setup({ pending: pending("123456"), owner, items: true });
    await expect(
      stranded.caller.verifyEmailCode({ email: "sam@gmail.com", code: "123456" }),
    ).rejects.toThrow(/can’t be joined/);
  });
});

describe("welcome.continueAsExisting", () => {
  it("joins the hidden address to the owning account", async () => {
    const owner = { id: "sam", displayName: "Sam", email: "sam@gmail.com", avatarUrl: null };
    const { caller, db } = setup({
      owner,
      pending: { id: "c1", email: "sam@gmail.com", verifiedAt: new Date() },
    });
    expect(await caller.continueAsExisting()).toMatchObject({ id: "sam" });
    expect(db.emailAlias.upsert).toHaveBeenCalledWith({
      where: { email: RELAY },
      create: { email: RELAY, userId: "sam" },
      update: { userId: "sam" },
    });
  });

  it("needs a recently confirmed email, and never strands items", async () => {
    await expect(setup().caller.continueAsExisting()).rejects.toThrow(/Confirm the email again/);
    const owner = { id: "sam", displayName: "Sam", email: "sam@gmail.com", avatarUrl: null };
    const stranded = setup({
      owner,
      items: true,
      pending: { id: "c1", email: "sam@gmail.com", verifiedAt: new Date() },
    });
    await expect(stranded.caller.continueAsExisting()).rejects.toThrow(/can’t be joined/);
  });
});

describe("welcome.finish", () => {
  it("won't close until the email is confirmed", async () => {
    await expect(setup().caller.finish({ surface: "web" })).rejects.toThrow(/Confirm your email/);
    const { caller, db } = setup({ user: { contactEmail: "sam@gmail.com" } });
    await caller.finish({ surface: "web" });
    expect(db.user.update).toHaveBeenCalled();
  });
});
