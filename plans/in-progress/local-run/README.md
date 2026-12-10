# Plan: Local run (`docker compose up` → signed in, no host setup)

**Created:** 2026-12-09
**Branch:** `feat/local-run` (worktree `H:/proyectos/web_template-wt/local-run`, base `develop`)
**Status:** in-progress (started 2026-12-10)
**Depends on:** hard: `app-secret` (merge order; C01-C03 work without it); soft: `first-boot-setup` (C05 sign-in step), `env-check` (mail-transport startup rule)

## Context

Today `docker compose up` needs a host MongoDB replica set (`host.docker.internal`), an AWS SES
account (the only mail transport; `packages/mailer/src/mailer.ts:12` `getMailer()`), and the README
Docker section tells users to copy `.env.docker` while compose reads `env_file: .env`. Goal: fresh
clone → create `.env` with a handful of values → `docker compose up` → request a sign-in link,
read it in a local inbox, be signed in. Also delivers the generic `SMTP_URL` transport that the
Vercel path needs (`DB_CONN_STRING` (Mongo URI), `DB_NAME`, `APP_SECRET`, `SYSTEM_OWNER_EMAIL`, `SMTP_URL`, `CRON_SECRET`).

## Dependencies on other PRDs (do not redo their work)

- `app-secret` (lands first): compose needs only `APP_SECRET`; derived `NEXTAUTH_SECRET`, `WS_SECRET`
  etc. are that PRD's job. `app-secret` Phase 3 already relaxes the compose `WS_SECRET` guard (`WS_SECRET: ${WS_SECRET:-}`). This plan adds NO secret plumbing and does not touch that line.
- `first-boot-setup`: automatic bootstrap of system tenant/owner/plans from `SYSTEM_OWNER_EMAIL`. This plan adds NO seeding.
- Behaviour if they have not landed: C01–C03 are independent of both and still deliver (SMTP, Mongo, Mailpit).
  C04 documents the minimal variable list in the "landed" form and a clearly marked interim block
  (`NEXTAUTH_SECRET`, `WS_SECRET`, manual `seed:system` + `SYSTEM_TENANT_ID`). C05's sign-in step is
  then expected to be blocked at "no system tenant"; C05 reports that as "blocked by first-boot-setup", not as a failure of this plan.

## Board shape decision

Four work cards kept. C04 (README) stays separate rather than folded into C03: C03 already carries compose + guard test + backstop + smoke script (7 files), the README rewrite is a distinct
~100-line edit to a hot file, and it is haiku-tier, so a separate cheap review costs less than overloading the opus card.

## Scope

- In: `SMTP_URL` transport (SES unchanged); `docker-compose.override.yml` (auto-loaded locally) with single-node
  Mongo replica set, Mailpit, uploads volume; smoke script; README Docker section.
- Out: secrets derivation, bootstrap, env validation (other PRDs); Mailpit/Mongo in prod; TLS for Mongo or auth
  on the bundled Mongo (internal network only); pinning `redis:7-alpine` and `node:22-alpine` (pre-existing, flagged only); Gmail/SES changes;
  a "log the link" transport (decided against).

## Key design decision: local-only wiring via `docker-compose.override.yml`

`docker compose up` auto-merges `docker-compose.override.yml`. Production runs `-f docker-compose.yml -f docker-compose.prod.yml`
(explicit `-f` disables the auto-override) and the deploy workflows copy only those files to the server
(`.github/workflows/deploy-production.yml:102`, `deploy-staging.yml:86`). So Mongo, Mailpit and their defaults live ONLY in
the override; the base file gets `SMTP_URL: ${SMTP_URL:-}` with no default. A runtime backstop (C03) logs a loud error at startup when `SMTP_URL` host is `mailpit` and the app URL is public (warn only; refusing to boot is outside `env-check`'s current rules, a later upgrade). A vitest text test (C03) fails the build if
`mailpit`, `mongo:`, or an SMTP default ever appears in base/prod files. Windows 11 + Docker Desktop is the owner's host: the smoke script is plain bash for Git Bash; `.gitattributes` already has `*.sh text eol=lf`. Residual risk: someone runs bare `docker compose up`
in a server checkout that contains the override; README warns (server deploys use the explicit `-f` pair or copy only those files).

## Images to pin (executor resolves the digest, never invent one)

`mongo:7.x` and `axllent/mailpit:vX.Y.Z` pinned as `tag@sha256:<digest>` via `docker buildx imagetools inspect <tag>`;
record digests in the card. `redis:7-alpine` is existing/unpinned (out of scope, mention to owner).

## Env variables for the owner's `.env*.example` files (agents cannot edit them)

| Variable | Where | Value / note |
|---|---|---|
| `SMTP_URL` | `.env.docker.example`, `apps/base-app/.env.example`, `.env.vercel.example` | `smtp://user:pass@host:587` or `smtps://...:465`; URL-encode credentials. Empty locally (override defaults to `smtp://mailpit:1025`). Never set to Mailpit in prod |
| `EMAIL_FROM` | all | already exists; required for either transport |
| `AWS_SES_*` | all | unchanged; when all three set, SES wins over `SMTP_URL` |
| `DB_CONN_STRING` | `.env.docker.example` | leave unset locally (default `mongodb://mongo:27017/?replicaSet=rs0`); set only for an external Mongo |
| `UPLOADS_ROOT_PATH` | `.env.docker.example` | leave unset locally (default `/data/uploads` in override) |
| `MAILPIT_UI_PORT` (optional) | `.env.docker.example` | host port for inbox, default 8025 |
| `APP_SECRET`, `SYSTEM_OWNER_EMAIL` | `.env.docker.example` | from the other PRDs |

Decided: `.env.docker.example` is NOT renamed; README instructs `cp .env.docker.example .env` (compose reads `.env`).

## How to execute

**Option A — `/execute-prd local-run` (recommended).** Runs in its own worktree, dispatches Ready cards
(C01 and C02 run in parallel; C03 waits for both), review gate per card, then Final Verification, then stops for merge approval.

**Option B — manual sessions** in the worktree following `.claude/skills/plan-issues/SKILL.md` pickup protocol.

Merging always waits for explicit approval.

## Documentation

| Change | Documentation location |
|---|---|
| `SMTP_URL`, transport selection, TLS rule | `packages/mailer/README.md` (C01) |
| Docker quick start, variables, inbox, volumes, prod warning | root `README.md` Docker section (C04) |

## Knowledge Base Impact

_None — no `.ai/` knowledge base exists in this repo._
