# v0 previews: which app to run

This repo is a monorepo, and one v0 project exists per app. When you are working in v0, find the row for the current v0 project name and follow it. Do not ask the user which app to run, and never run `turbo run dev` (that starts every app).

| v0 project        | Run this only                          | Port | Open preview at |
| ----------------- | -------------------------------------- | ---- | --------------- |
| app-actiontokens  | `pnpm --filter @actiontokens/app dev`   | 3000 | `/`             |
| org-actiontokens  | `pnpm --filter @actiontokens/org dev`   | 3001 | `/`             |
| ar-actiontokens   | `pnpm --filter @actiontokens/ar dev`    | 3002 | `/map`          |

`apps/world` (`@actiontokens/world`, port 3003) has no v0 project today. If one is added, run `pnpm --filter @actiontokens/world dev` and open `/`.

If the project name is not in the table, or the environment variable `V0_APP` is set (`app`, `org`, `ar` or `world`), use `V0_APP` to pick the row.

Rules for every chat:

1. At the start, `git pull origin main`, then start the one app above and open its preview page on that port. Restart that same app after pulling new commits.
2. Only edit files under that app's folder (`apps/<app>`) and the shared `packages/*` it imports. Do not touch other apps.
3. Sign-in works in the preview pane with email and wallet only. Google and Apple sign-in do not work on v0 preview hosts.
4. The user is not a developer. Explain changes in plain language, and commit and push to `main` only when they ask you to.
