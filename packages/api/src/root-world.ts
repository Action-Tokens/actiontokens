import { accountRouter } from "./routers/app/account";
import { districtRouter } from "./routers/world/world";
import { createRouter } from "./trpc";

/** Actionverse's API (apps/world): the plot district, plus the account for sign-in. */
export const worldRouter = createRouter({
  account: accountRouter,
  world: districtRouter,
});

export type WorldRouter = typeof worldRouter;
