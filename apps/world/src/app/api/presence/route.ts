import { db } from "@actiontokens/db/server";

import { getSession } from "~/server/auth";
import { join, leave, type Post, receive } from "~/server/presence";

/**
 * The world's live connection. GET opens a visitor's stream of events (who's where, messages,
 * follow requests); POST sends their moves and messages. Nothing is stored.
 */
export const dynamic = "force-dynamic";

/** The signed-in visitor's name (their display name or username), or null for a guest. */
async function nameOf() {
  const session = await getSession().catch(() => null);
  const id = session?.user?.id;
  if (!id) return null;
  const user = await db.user.findUnique({
    where: { id },
    select: { displayName: true, username: true, walletAddress: true },
  });
  if (!user) return null;
  const wallet = user.walletAddress;
  return (
    user.displayName?.trim() ||
    user.username?.trim() ||
    (wallet ? `${wallet.slice(0, 4)}…${wallet.slice(-4)}` : null)
  );
}

export async function GET(request: Request) {
  const name = await nameOf();
  const encoder = new TextEncoder();
  let id = "";
  let ping: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // The stream has closed; the visitor is dropped when they go quiet.
        }
      };
      const me = join(name, send);
      id = me.id;
      send("hello", me);
      // A comment now and then keeps proxies from closing a quiet stream.
      ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(ping);
        }
      }, 15_000);
      request.signal.addEventListener("abort", () => {
        clearInterval(ping);
        leave(id);
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    },
    cancel() {
      clearInterval(ping);
      leave(id);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    token?: string;
    post?: Post;
  } | null;
  if (!body?.id || !body.token || !body.post)
    return Response.json({ error: "Bad request" }, { status: 400 });
  const error = receive(body.id, body.token, body.post);
  return error ? Response.json({ error }, { status: 409 }) : Response.json({ ok: true });
}
