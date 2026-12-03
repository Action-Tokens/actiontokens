import { type NextRequest, NextResponse } from "next/server";

import { clearLegacySessionCookie } from "@actiontokens/auth";

/** One login across *.action-tokens.com (see apps/ar/src/proxy.ts); only the world may frame itself. */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
  clearLegacySessionCookie(request, response);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|webp|ico)$).*)"],
};
