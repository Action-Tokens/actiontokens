import NextAuth from "next-auth";

import { withSandboxCookies } from "@actiontokens/auth";

import { authOptions } from "~/server/auth";

// next-auth v4 types its route-handler form loosely
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const nextAuthHandler = NextAuth(authOptions);

// On v0 sandbox hosts only: partitioned cross-site cookies so sign-in works in the preview iframe.
const handler = withSandboxCookies(nextAuthHandler);

export { handler as GET, handler as POST };
