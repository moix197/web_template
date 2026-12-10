# Board: local-run

**Worktree:** H:/proyectos/web_template-wt/local-run
**Branch:** feat/local-run
**Status:** completed (2026-12-10)

## Stats

- Ready: 0 · In Progress: 0 · Blocked: 0 · Done: 6 · Failed: 0

## Ready

_(none)_

## In Progress

_(none)_

## Blocked

_(none)_

## Done

- [x] [C00](cards/C00.md) — Create worktree (commit: 1c4a8d14)
- [x] [C02](cards/C02.md) — Bundled single-node Mongo replica set + uploads volume (commit: 956f2288, r1 green)
- [x] [C01](cards/C01.md) — SMTP transport in mailer (commit: 3562cfb0, r1 green)
- [x] [C03](cards/C03.md) — Mailpit inbox wired as local-only SMTP default + prod guard + smoke script (commit: dde5a7ba, fix r1 fde2e0e5, r2 green)
- [x] [C04](cards/C04.md) — README Docker section rewrite (commit: e249dbbc, fixes 46c0737f + fbc5e301, r3 green)
- [x] [C05](cards/C05.md) — Final Verification (commit: b440021b, r2 green; Docker smoke/compose config/down -v NOT RUN)

## Failed

_(none)_

## Notes

- DAG: C00 → {C01, C02} → C03 → C04 → C05. C01 ∥ C02 is the only parallel pair; touches are disjoint (mailer files + `setupMailer.ts` vs `docker-compose.override.yml` + `Dockerfile`). C03 edits `setupMailer.ts` after C01.

- Cross-PRD: needs `app-secret` and `first-boot-setup` landed in `develop` before C05 can fully pass (see README "Dependencies").
  C01–C03 do not depend on them. If missing when C05 runs: sign-in step reports "blocked by <prd>", not a failure.
- `docker-compose.yml` / `docker-compose.override.yml` are hot files: C02 → C03 are sequenced by `depends_on`. C01 touches no compose file, so C01 ∥ C02.
