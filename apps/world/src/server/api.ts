import { headers } from "next/headers";
import { cache } from "react";

import {
  worldRouter,
  type ChainGateway,
  createCallerFactory,
  createChainGateway,
  createContext,
  liveSession,
} from "@actiontokens/api";
import { sessionUserOf } from "@actiontokens/auth";
import { db } from "@actiontokens/db/server";

import { getSession } from "./auth";

let gateway: ChainGateway | null = null;
/** Created on first use, so a missing chain setting fails the request that needs it, not the build. */
const chain = () => (gateway ??= createChainGateway(db));

/** The tRPC context for one request: the session, chain access and request facts for the activity log. */
export async function createWorldContext(requestHeaders: Headers) {
  return createContext({
    db,
    chain: chain(),
    app: "world",
    session: await liveSession(db, sessionUserOf(await getSession())),
    headers: requestHeaders,
  });
}

/** Calls the API from server components, once per request: `const api = await serverApi(); await api.world.district()`. */
export const serverApi = cache(async () =>
  createCallerFactory(worldRouter)(await createWorldContext(new Headers(await headers()))),
);
