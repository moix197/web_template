# Lint Cleanup — Post Next.js 16 Upgrade

## Context
The Next.js 16 upgrade migrated from `next lint` (Next's wrapper) to plain `eslint .` with `eslint-config-next@^16` flat-config. Two consequences surfaced:

1. **`.next/` artifacts were being linted** — fixed by adding an `ignores` block to `eslint.config.mjs` (committed in Phase 1).
2. **`eslint-config-next@16` ships stricter TypeScript defaults** than v15 — producing 332 real source-file problems that `next lint` never surfaced. This plan addresses those.

These are NOT regressions introduced by our code — they are pre-existing issues exposed by the stricter ruleset. None of them break the build; they fail `npm run lint` only.

## Current State (captured 2026-04-08 on `feat/next16-phase1`)

```
✖ 332 problems (295 errors, 37 warnings)
```

### Distribution by rule

| Rule | Count | Nature |
|---|---:|---|
| `@typescript-eslint/no-explicit-any` | 281 | `any` → `unknown` or real type |
| `@typescript-eslint/no-unused-vars` | 31 | Delete unused imports / locals |
| `react-hooks/*` | 14 | Missing deps / rules-of-hooks — per-case review |
| `prefer-const` | 2 | Auto-fixable |
| `@typescript-eslint/no-this-alias` | 2 | Small refactor |
| `@typescript-eslint/no-wrapper-object-types` | 1 | `Number` → `number` |
| `@typescript-eslint/no-unsafe-function-type` | 1 | `Function` → real signature |

- **77 unique files affected** (all under `apps/base-app/src/` + 1 in `scripts/`)
- **Only 2 auto-fixable** via `eslint --fix` (the two `prefer-const`s)

### Decision — temporary shim already in place?
**No.** Phase 1 ships with `@typescript-eslint/no-explicit-any` at error level (as shipped by `eslint-config-next@16`). Lint exits 1. CI lint must either be:
- (a) not run until this plan completes, OR
- (b) the rule temporarily downgraded to `warn` in `eslint.config.mjs` as a **deliberate baseline shim** that gets removed at the end of Phase C.

If (b) is chosen, add this comment above the override:
```js
// TODO(lint-cleanup): remove once plans/LINT_CLEANUP_NEXT16.md Phase C completes
```

---

## Strategy

Phase by rule type, not by file. Each rule class has a different workflow, risk profile, and review technique:

- **Phase A — Mechanical fixes (low risk, batch-friendly)** — all non-`any`, non-hooks rules. Bulk PR.
- **Phase B — React hooks (behavior-sensitive, per-case review)** — 14 items, each needs local reasoning + manual smoke.
- **Phase C — `no-explicit-any` bulk pass (largest, splittable)** — 281 items, split into sub-PRs by directory to keep review manageable.

Phases are independent — they can be executed in any order or in parallel by different people.

---

## Phase A — Mechanical fixes

**Scope:** 37 problems across 5 rules.
- 31 × `@typescript-eslint/no-unused-vars`
- 2 × `prefer-const`
- 2 × `@typescript-eslint/no-this-alias`
- 1 × `@typescript-eslint/no-wrapper-object-types`
- 1 × `@typescript-eslint/no-unsafe-function-type`

### Steps
1. Run `npm run lint --workspace=apps/base-app -- --fix` to auto-fix the 2 `prefer-const`s.
2. `no-unused-vars`: for each report, confirm the variable is genuinely dead (not a typed-only import, not a side-effect import, not a stub for a future feature). Delete when safe. If the variable IS used dynamically (e.g., via reflection), add `// eslint-disable-next-line @typescript-eslint/no-unused-vars` with a comment explaining why.
3. `no-wrapper-object-types`: replace `Number`/`String`/`Boolean`/`Object`/`Symbol`/`BigInt` type references with their lowercase primitive equivalents.
4. `no-unsafe-function-type`: replace `Function` type with a specific signature (e.g., `(...args: unknown[]) => unknown`) or `CallableFunction` if the exact signature is genuinely unknown.
5. `no-this-alias`: rewrite `const self = this; … self.x` as an arrow function capture, or use `.bind()` — whichever reads cleaner in context.

### Exit criteria
- `npm run lint` from base-app reports 0 instances of the 5 rules above.
- `npx turbo run test` still green (37 mechanical fixes should not affect runtime).
- `npm run dev` boots clean.

### Rollback
Trivial — revert the Phase A commits. No runtime state to restore.

---

## Phase B — React hooks

**Scope:** 14 × `react-hooks/exhaustive-deps` and/or `react-hooks/rules-of-hooks`.

### Why this phase is risky
`react-hooks/exhaustive-deps` surfaces missing dependencies in `useEffect`/`useMemo`/`useCallback`. **Naively adding the missing dep can change behavior** — e.g., an effect that was intended to run once now re-runs every render, or a memoized callback gets a new identity and cascades re-renders.

For every finding, ask:
1. Is the missing dep genuinely missed? → add it.
2. Was it intentionally omitted? → refactor (move the value out of the component, use a ref, or use `useEffectEvent` from React 19.2) and document why.
3. Does the hook violate rules-of-hooks (conditional call)? → restructure the component — this almost always hides a bug.

### Steps
1. Get the list of 14 findings: `npm run lint --workspace=apps/base-app 2>&1 | grep 'react-hooks'`
2. For each finding, open the file and classify it into one of the three buckets above.
3. Apply the fix. After each file, run `npx vitest run <relevant-test-file>` if a test exists for that component; otherwise do a manual smoke of the affected page in `npm run dev`.
4. Commit per file (not per rule) so bisection is cheap if a regression surfaces later.

### Exit criteria
- 0 `react-hooks/*` reports from lint.
- All 14 commits reviewed in a single PR by at least one other pair of eyes — this phase is the most regression-prone.
- Full vitest suite green.
- Manual smoke: login → dashboard → at least 3 different category pages → logout. Watch for infinite render loops (React DevTools Profiler: no component re-rendering more than ~3× on an idle page).

### Rollback
Per-file revert if a regression appears in staging. Do NOT bulk-revert Phase B — each commit represents a deliberate decision.

---

## Phase C — `no-explicit-any` bulk pass

**Scope:** 281 × `@typescript-eslint/no-explicit-any`.

### Default rule
Replace `any` with `unknown` wherever TypeScript continues to compile after the swap. Use a specific type only when:
- The shape is obvious at the use site (e.g., `any` in a `route.ts` body destructure where we already have a config category).
- The `any` is a return type from a known helper in `@moix197/helpers` or `@moix197/db`.
- TypeScript rejects `unknown` and narrowing the type is simpler than keeping `any`.

**Do not invent types.** `unknown` is safe; it forces narrowing at the use site. Inventing a type based on a guess is worse than `unknown` because it lies to callers.

### Split strategy
281 fixes is too many for a single PR. Split into sub-phases by directory (numbers approximate — re-count before starting each):

- **C.1** — `src/app/api/**/route.ts` (API routes, ~60 findings)
- **C.2** — `src/data/config/**` and `src/data/models/**` (configs/models, ~80 findings)
- **C.3** — `src/lib/**` and `src/types/**` (internal utilities & types, ~70 findings)
- **C.4** — `src/DashboardContext.tsx`, `src/app/**/page.tsx`, `src/components/**` (client state & pages, ~50 findings)
- **C.5** — Everything else (sweep, ~20 findings)

Each sub-phase is its own PR. Merge to `develop` between sub-phases so review load stays bounded.

### Per-sub-phase steps
1. Re-run lint and list the files scoped to this sub-phase.
2. For each file, read it, apply the default rule (`any` → `unknown`), and fix narrowing at the use site where TS errors.
3. If a single file has >15 findings, make it its own commit within the sub-phase PR.
4. `npx turbo run build` must pass before pushing — TypeScript errors introduced by narrowing are the #1 failure mode.
5. `npx turbo run test` must pass.

### Exit criteria for the whole Phase C
- 0 `@typescript-eslint/no-explicit-any` reports.
- If the temporary rule-downgrade shim was added in Phase A's intro (see "Decision" above), **remove the override and the TODO comment now**.
- `npm run lint` exits 0 for the first time post-Next-16.

### Rollback
Per-sub-phase. If C.2 breaks something, revert the C.2 PR only — earlier sub-phases stay.

---

## Overall effort estimate

| Phase | Realistic effort | Risk |
|---|---:|---|
| A | 0.5–1 hr | Low |
| B | 1–2 hr | Medium (behavior) |
| C | 5–9 hr (split across 5 sub-PRs) | Medium (type narrowing) |
| **Total** | **~7–12 hrs** | |

Phases are independently mergeable — no dependencies between them. If only Phase A + B ship, the `no-explicit-any` count drops to 281 and the rule can remain downgraded indefinitely without losing ground on the other rules.

---

## Out of scope

- Any `ignores` block changes to `eslint.config.mjs` beyond what Phase 1 already shipped.
- Fixing lint in `packages/**` — those packages have their own lint scripts (or none) and are not scanned by `apps/base-app`'s `eslint .` root.
- Updating `eslint-config-next` or any ESLint plugin — the rule set is frozen at the versions shipped with the Next 16 upgrade.
- Suppressing individual findings with `// eslint-disable-line` as a shortcut. Only acceptable when accompanied by a comment explaining why the rule cannot apply (see Phase A step 2).
