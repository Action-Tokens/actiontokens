import { fetchRequestHandler } from "@trpc/server/adapters/fetch";

import { worldRouter } from "@actiontokens/api";

import { createWorldContext } from "~/server/api";

const handler = (req: Request) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: worldRouter,
    createContext: () => createWorldContext(req.headers),
    onError:
      process.env.NODE_ENV === "development"
        ? ({ path, error }) =>
            console.error(`tRPC failed on ${path ?? "<no-path>"}: ${error.message}`)
        : undefined,
  });

export { handler as GET, handler as POST };
