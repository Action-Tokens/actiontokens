# v0 previews: which app to run

This repo is a monorepo, and one v0 project exists per app. When you are working in v0, find the row for the current v0 project name and follow it. Do not ask the user which app to run, and never run `turbo run dev` (that starts every app).

| v0 project        | Run this only                          | Port | Open preview at |
| ----------------- | -------------------------------------- | ---- | --------------- |
| app-actiontokens  | `pnpm --filter @actiontokens/app dev`   | 3000 | `/`             |
| org-actiontokens  | `pnpm --filter @actiontokens/org dev`   | 3001 | `/`             |
| ar-actiontokens   | `pnpm --filter @actiontokens/ar dev`    | 3002 | `/map`          |

`apps/world` (`@actiontokens/world`, port 3003) has no v0 project today. If one is added, run `pnpm --filter @actiontokens/world dev` and open `/`.

**Important: a preview service may already be running when the chat starts (usually on port 3000, and it is often the wrong app). Never report the preview as ready because "the existing preview is healthy". Always do these steps, in order, every time the user asks to start or restart the preview:**

1. `git pull origin main`.
2. Find your row in the table. Stop whatever is listening on that row's port (and any other dev server started for a different app).
3. Start only the command in your row, wait until it responds on the row's port, then open the preview at the row's page on that port.
4. Check that the page you opened belongs to your app, not another one. If it shows a missing-environment error or the wrong app, fix the cause instead of reporting success.

If the project name is not in the table, or the environment variable `V0_APP` is set (`app`, `org`, `ar` or `world`), use `V0_APP` to pick the row.

Rules for every chat:

1. At the start, `git pull origin main`, then start the one app above and open its preview page on that port. Restart that same app after pulling new commits.
2. Only edit files under that app's folder (`apps/<app>`) and the shared `packages/*` it imports. Do not touch other apps.
3. Sign-in works in the preview pane with email and wallet only. Google and Apple sign-in do not work on v0 preview hosts.
4. The user is not a developer. Explain changes in plain language, and commit and push to `main` only when they ask you to.
