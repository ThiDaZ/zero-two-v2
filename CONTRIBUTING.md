# Contributing

Thanks for helping Zero Two get better! A few rules keep the project easy to review.

## Setup
See **Setup** in the [README](README.md). Use your **own** Discord application and, ideally, your own Neon database or branch. Never test with someone else's bot token.

## Workflow
- Branch from `dev`: `feature/…`, `fix/…`, `docs/…` or `chore/…`. Open the PR **into `dev`**; `dev` is merged into `main` for releases.
- **Small, focused commits** using [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `ci:`. One logical change per commit.
- Before opening a PR:
  ```sh
  pnpm typecheck
  pnpm test
  ```
  CI runs both on every PR.

## Changing her personality or prompt
- Run `pnpm redteam` (needs a `GEMINI_API_KEY`) and include the before/after pass count in the PR. Changes that weaken safety (minors, self-harm, privacy, mass pings) won't be merged.
- **Dialogue examples and lore must be original.** No quotes or scripts copied from the anime, manga or other sources.

## Database changes
Edit `packages/db/src/schema.ts`, then `pnpm db:generate`. Migrations should only **add** things (new tables or columns, with defaults), because the bot and the admin deploy separately and the old version must keep working for a minute.

## Secrets
Never commit `.env`, tokens or connection strings. If you added one by mistake, rotate it right away (rewriting git history isn't enough). New settings go into `.env.example` with an empty value and a comment.

## Security issues
Please don't open a public issue: see [SECURITY.md](SECURITY.md).
