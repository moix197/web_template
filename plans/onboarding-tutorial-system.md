# Plan: Onboarding Tutorial System

**Created:** 2026-05-26
**Branch:** feature/onboarding-tutorial-system (deleted)
**Status:** ABANDONED — do not execute (see note below)

> ## ⚠️ Decision (2026-06-06): shelved — do NOT execute this plan
>
> This plan was partially built on `feature/onboarding-tutorial-system` and then
> abandoned. The branch and worktree were deleted. The feature is **not a
> priority**. Do not pick this plan up as-is — the approach proved fragile.
>
> **Why it was abandoned.** The design persisted tutorial state to the DB through
> several layered guards (loading gate, role gate, tab-ownership lock,
> create-vs-update decision, duplicate-create guard). Almost every bug we hit was
> the *same shape*: a DB write silently dropped by one of those guards at the
> wrong moment. We fixed them one at a time and kept finding more — a sign the
> pattern itself is wrong, not the individual sites.
>
> **Concrete issues encountered while building it:**
> 1. **`tutorialProgress` create → 500.** Config used `validation: "string"` for
>    `tutorialKey`/`status` instead of `"text"`, plus dead `completedSteps`/
>    `skippedSteps` array fields. The create never persisted, so the tutorial
>    re-triggered forever and the Replay button never appeared.
> 2. **`userPreferences` create-on-load → 500** (surfaced via the dashboard, not
>    onboarding itself). `SectionBorder` persisted box-state from a `useEffect`
>    that re-ran on callback-identity churn (defeated by React StrictMode's
>    double-invoke), firing a write while the doc was still loading → the client
>    took the *create* branch → hit the `preventDuplicateCreate` guard. (Fixed
>    separately and merged to `develop`: event-driven persistence in
>    `SectionBorder`, and "skip write while loading" in `useUserPreferences`.)
> 3. **Replay button inert.** `useAutoTrigger` never handled `status:
>    "not_started"` — the exact state `replay()` resets to — so it never
>    restarted. And `TutorialRunner` lives in the persistent `[tenantSlug]`
>    layout, so across the replay SPA-navigation the step machine kept its prior
>    position and was never reset.
> 4. **Dismiss / complete didn't persist.** The handlers called `releaseLock()`
>    *before* the state change, which synchronously flipped `isOwner=false`; the
>    persist effect's `!isOwner` write-guard then dropped the terminal
>    `dismissed`/`completed` write, so the tutorial reappeared on every refresh.
>
> **What to do instead.** Write a NEW plan that (a) builds on **how the new
> `userPreferences` actually works now** on `develop` (config-driven settings
> form via `BasicForm`, event-driven `SectionBorder` persistence, and the
> `useUserPreferences` write path that skips writes while loading), and (b)
> explicitly designs the tutorial-progress persistence around the lessons above:
> **one obvious owner for the write path**, no writes spread across effects +
> handlers, and no write that can be silently dropped by a guard. Treat the four
> issues above as the acceptance bar — the new design must make each of them
> structurally impossible, not patched.

## Context

New users joining the platform (especially weddings industry tenants) have no guided onboarding. They land on a dashboard with no indication of where to start, which causes drop-off before they reach first value. This plan introduces a config-driven, spotlight-based tutorial engine as a hidden system package (`@moix197/onboarding`). The engine auto-triggers once on first login, supports multi-page navigation, is replayable from user preferences, and is role-configurable per industry. The first full tutorial targets the weddings industry.

## Risk: medium

Config registration touches 4 shared files. A new MongoDB model with compound index must be created. The spotlight overlay requires precise DOM coordinate tracking across resize/scroll events. Multi-page tutorial navigation must integrate with Next.js routing without breaking back/forward browser history. The package introduces a new UI rendering paradigm (portal + SVG overlay) with no existing precedent in the codebase.

## Dependencies & Risks

- **Config registration (4 touchpoints)**: `configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts` — partial registration silently breaks dashboards; must invoke `new-config-category` skill
- **`get_config_api` before any config shape** — authoritative contract; TypeScript types are intentionally loose
- **`validate_config` after every registration edit** — mandatory, not optional
- **`userPreferences` plan is a prerequisite** — the "Replay Tutorial" button in Phase 5 attaches to the settings page introduced by that plan; confirm it is merged to `develop` before Phase 5 begins
- **Zero external dependencies** — the onboarding package has no runtime deps beyond React (peer). Tooltip positioning uses a custom `useTooltipPosition` hook built on `getBoundingClientRect()` + viewport boundary checks (~50-80 lines), not a positioning library. This keeps the bundle small and avoids dependency management overhead.
- **Portal mount point** — the overlay must render into `document.body` via `createPortal` to escape the sidebar's stacking context (z-50); if the dashboard layout ever wraps body in a transform the portal will need a different mount
- **`@moix197/server-helpers` boundary** — the onboarding package is client-only; never import server-helpers inside it
- **Compound index migration** — `tutorialProgress` is a new collection; index creation is safe on first deploy
- **Status values** — `not_started`, `in_progress`, `completed`, and `dismissed` do NOT exist in `packages/helpers/src/types/statusTypes.ts` (verified). They must be added there as a new `TutorialStatusValues` const array + `TutorialStatus` type in Phase 1, before the config is written. Never invent status strings inline in the config.
- **MCP meta-schema** — new `tutorialProgress` config top-level keys require `categoryConfigMetaSchema.ts` update + `npm test --workspace=apps/mcp-server`
- **`category: "userTenants"` invariant** — `requireUserWithRole` must always use this string regardless of actual data category
- **Idempotency** — progress document creation must check for an existing `(userTenantId, tutorialKey, tenantId)` record before insert; duplicate guard required
- **Two-tab race condition** — if the user has two dashboard tabs open simultaneously, both will attempt to create the progress doc on first render. The idempotency guard in `useTutorialProgress` must rely on the compound unique index (MongoDB will reject the second insert with a duplicate key error) and catch that error silently rather than surfacing it to the user. The second tab should re-fetch and find the existing doc.
- **Security — role manipulation** — `allowedRoles` is checked client-side only in `useAutoTrigger`. A user cannot use tutorial visibility to bypass role gating on actual data (the tutorial only highlights existing UI), so this is low severity. However, the `tutorialProgress` update endpoint must still validate that the caller's `userTenantId` owns the progress doc being updated (enforced by `buildDataScopeFilter` in the config — do not remove this filter).
- **Security — XSS via tutorial content** — tutorial `title` and `body` fields are TypeScript config, not DB-stored strings, so they are not user-supplied. However, if `TutorialTooltip` ever renders `body` via `dangerouslySetInnerHTML` for rich text, that path must be removed. All content must be rendered as React children (plain text or safe JSX), never as raw HTML.
- **ResizeObserver cleanup** — `useElementRect` must disconnect the `ResizeObserver` and remove the `scroll` listener in its cleanup function; failure to do so leaks memory across page navigations. The cleanup must run on both component unmount and route change.
- **Target element not found** — when `useElementRect` returns `null` (element not in DOM), `SpotlightOverlay` must render nothing (not a full-viewport blackout with no cutout). `TutorialRunner` already has the 2s poll timeout → skip logic; verify `SpotlightOverlay` also guards against a `null` rect prop.
- **Dark mode** — the semi-transparent SVG overlay color and tooltip background must use CSS variables from the design system (`--background`, `--foreground`, etc.) rather than hardcoded `rgba(0,0,0,0.5)` values. Confirm with `mcp__shadcn__get_audit_checklist` before finalizing the overlay styling.
- **Progress bar CSS** — the tooltip progress bar width must use a CSS variable or inline style driven by the step ratio, not a Tailwind width class (Tailwind purges dynamic class names). Use `style={{ width: \`${progress}%\` }}` with a `transition-all` class.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name `feature/onboarding-tutorial-system` and base ref `develop` with the user
- [ ] Run `git-wt create feature/onboarding-tutorial-system --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Package scaffold, model, and config registration

**Risk:** medium
**Mode:** afk
**Type:** config
**Success criteria:** The `tutorialProgress` config category is fully registered. The built-in CRUD endpoints are live: an authenticated user can create and read a tutorial progress document through the platform's standard data layer. The compound unique index on `(userTenantId, tutorialKey, tenantId)` is in place. `validate_config` passes with zero errors. `npm test --workspace=apps/mcp-server` passes with the updated meta-schema. The `@moix197/onboarding` package exists with a valid `package.json` and empty barrel — no behavior yet.
**Commit message:** `feat(onboarding): scaffold package, register tutorialProgress config and model`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/onboarding/package.json` | `name: "@moix197/onboarding"`, peers: `react`, no runtime deps; exports `./index` |
| create | `packages/onboarding/src/index.ts` | empty barrel — exports added in later phases |
| create | `packages/onboarding/src/types.ts` | `TutorialStep`, `TutorialConfig`, `TutorialProgressDoc` TypeScript interfaces |
| invoke skill | `new-config-category` | scaffold `tutorialProgress` config, model, and all 4 registration touchpoints |
| create | `apps/base-app/src/data/config/tutorialProgress.ts` | `hideFromNav: true`, `beforeNew` hook injecting `userTenantId`+`tenantId`+`tutorialKey` from session/body, `buildDataScopeFilter` by `userTenantId`; fields: `tutorialKey`, `status`, `completedSteps[]`, `skippedSteps[]`, `lastStepIndex`, `completedAt` |
| create | `apps/base-app/src/data/models/TutorialProgress.model.ts` | Mongoose model; compound unique index `{ userTenantId: 1, tutorialKey: 1, tenantId: 1 }`; compound query index `{ tenantId: 1, userTenantId: 1 }` |
| modify | `apps/base-app/src/data/config/configs.ts` | import + `basicConfigs` entry + `dashboardConfig.<all industries>` entries |
| modify | `apps/base-app/src/data/models/models.ts` | import + `basicModels` entry |
| modify | `apps/base-app/src/DashboardContext.tsx` | import + `_allImportedConfigs` + `configMetadata` entry |
| modify | `apps/base-app/src/data/roles/registry.ts` | all roles/industries: `tutorialProgress` read+update+create (self-scoped) |
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | add `tutorialProgress` entry with correct tier/type/counts/examples |

**Steps:**

- [ ] Call `get_config_api` to confirm the authoritative config shape before writing `tutorialProgress.ts`
- [ ] Call `explain_category` on `userPreferences` (or `filterPresets`) to confirm the `hideFromNav` + `beforeNew` + `buildDataScopeFilter` pattern
- [ ] Call `get_rbac` to confirm the RBAC format for all industries and roles before editing `registry.ts`
- [ ] Add `TutorialStatusValues = ["not_started", "in_progress", "completed", "dismissed"]` and `TutorialStatus` type to `packages/helpers/src/types/statusTypes.ts` (these values are confirmed absent — do not check, just add them). Include a `TutorialStatusValues` const export so the config field can reference the array.
- [ ] Invoke the `new-config-category` skill to scaffold all 4 registration touchpoints
- [ ] Verify `beforeNew` hook injects `userTenantId`, `tenantId`, and `tutorialKey` from session/body (never from unvalidated client fields)
- [ ] Add compound unique index `{ userTenantId: 1, tutorialKey: 1, tenantId: 1 }` and query index `{ tenantId: 1, userTenantId: 1 }` to the model
- [ ] Define `TutorialStep`, `TutorialConfig`, and `TutorialProgressDoc` interfaces in `packages/onboarding/src/types.ts`
- [ ] Update `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` with the new `tutorialProgress` key
- [ ] Call `validate_config` on `tutorialProgress` after all registration edits; resolve any errors
- [ ] Run `npm test --workspace=apps/mcp-server` to confirm meta-schema tests pass

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/onboarding/src/__tests__/types.test.ts` | structural smoke — `TutorialConfig` and `TutorialStep` shapes satisfy their interface contracts; `TutorialProgressDoc` includes all required fields |
| modify | `packages/helpers/src/__tests__/statusTypes.test.ts` | `TutorialStatusValues` contains exactly `["not_started", "in_progress", "completed", "dismissed"]`; `TutorialStatus` type assignability smoke |

No automated tests for the config registration itself — covered by `validate_config`. Built-in CRUD is platform-tested; not re-tested per category.

**Verification:**

- [ ] `npm test --workspace=packages/onboarding` passes
- [ ] `npm test --workspace=apps/mcp-server` passes
- [ ] `validate_config` returns zero errors for `tutorialProgress`
- [ ] Manual: `useDashboardData("tutorialProgress", ...)` returns an empty array for a signed-in user (collection is new)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(onboarding): scaffold package, register tutorialProgress config and model`
- [ ] Phase marked complete

---

### Phase 2: Spotlight engine + 3-step hardcoded tutorial (first vertical slice)

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** A signed-in user on any dashboard page sees a spotlight tutorial auto-start (hardcoded 3-step sequence pointing at real DOM targets). They can click Next, Back, Skip Step, and Dismiss. Each action is reflected in the progress document written to MongoDB (`completedSteps[]`, `lastStepIndex`, `status`). The spotlight SVG cutout correctly outlines the target element. The tooltip shows step copy and a step counter ("Step 1 of 3"). The overlay renders above the sidebar (z-index correct). Progress saves without error.
**Commit message:** `feat(onboarding): spotlight engine, step state machine, DB progress writes — 3-step smoke tutorial`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/onboarding/src/engine/useStepMachine.ts` | pure step state machine: `current`, `next()`, `prev()`, `skip()`, `dismiss()`, `jumpTo(index)`; no DOM/fetch side effects |
| create | `packages/onboarding/src/engine/useElementRect.ts` | tracks `getBoundingClientRect()` for a given CSS selector; updates on resize + scroll via `ResizeObserver` + `scroll` listener |
| create | `packages/onboarding/src/components/SpotlightOverlay.tsx` | SVG full-viewport overlay with `<rect>` + `<rect clipPath>` cutout; accepts `rect: DOMRect`; portal to `document.body`; `z-index: 9998` |
| create | `packages/onboarding/src/components/TutorialTooltip.tsx` | custom-positioned tooltip anchored to target element via `useTooltipPosition` hook; shows title, body copy, step counter, progress bar, Next/Back/Skip/Dismiss buttons using `SolidButton`; `z-index: 9999`; portal to `document.body` |
| create | `packages/onboarding/src/engine/useTooltipPosition.ts` | custom positioning hook: reads target `DOMRect`, computes preferred placement (bottom, fallback top/left/right), clamps to viewport with padding, updates on resize/scroll; ~50-80 lines, zero deps |
| create | `packages/onboarding/src/hooks/useTutorialProgress.ts` | wraps `useDashboardData("tutorialProgress", ...)` filtered by `tutorialKey`; exposes `progressDoc`, `saveProgress(patch)` calling `addItemToDb` (create) or `updateItemFromDb` (update); idempotency guard on create |
| create | `packages/onboarding/src/TutorialRunner.tsx` | orchestrator component: composes `useStepMachine` + `useElementRect` + `useTutorialProgress` + `SpotlightOverlay` + `TutorialTooltip`; renders nothing when `steps` is empty or tutorial is dismissed/completed |
| create | `packages/onboarding/src/tutorials/smokeTutorial.ts` | hardcoded 3-step `TutorialConfig` targeting real sidebar nav elements (`[data-tutorial="nav-home"]`, etc.) — for smoke testing only; removed in Phase 5 |
| modify | `packages/onboarding/src/index.ts` | export `TutorialRunner`, `useTutorialProgress`, types |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | import `TutorialRunner`; render it with `smokeTutorial` config inside the tenant dashboard layout (client component); wrap in `Suspense` to avoid blocking layout |

**Steps:**

- [ ] Implement `useStepMachine` as a pure reducer (no side effects, no DOM): state = `{ currentIndex, status }`; actions: `NEXT`, `PREV`, `SKIP`, `DISMISS`, `COMPLETE`
- [ ] Add `data-tutorial="nav-home"` (and any other Phase 2 smoke targets) to the relevant sidebar/nav elements in `apps/base-app` **before** implementing `SpotlightOverlay` — targets must exist in the DOM before the tutorial can reference them
- [ ] Implement `useElementRect`: subscribes to `ResizeObserver` on the target element and a passive `scroll` event on `window`; cleanup function disconnects `ResizeObserver` AND removes the scroll listener on unmount AND on route change; returns `null` when element not found — `SpotlightOverlay` must render `null` (not a viewport-filling blackout) when `rect` is `null`
- [ ] Implement `SpotlightOverlay`: full-viewport SVG (`position: fixed, inset: 0`); outer `<rect>` fills viewport in semi-transparent black; inner `<rect>` is the cutout hole via SVG `clip-path` or `mask`; animate opacity in on mount (CSS transition)
- [ ] Implement `useTooltipPosition`: given a target `DOMRect` and tooltip dimensions, compute `{ top, left, placement }` with preferred placement `bottom`, fallbacks `top` → `left` → `right`; clamp to viewport with 8px padding; return new position on resize/scroll via the same listeners as `useElementRect`; no external deps
- [ ] Implement `TutorialTooltip`: use `useTooltipPosition` to anchor tooltip to target element; all interactive buttons use `SolidButton`; Escape key calls `dismiss()`; focus trap must be applied so Tab cycles only within the tooltip (not to the spotlit element or background); step counter and thin progress bar at tooltip bottom
- [ ] Progress bar: use `style={{ width: \`${((currentIndex + 1) / totalSteps) * 100}%\` }}` with a `transition-all duration-200` Tailwind class — do NOT use a dynamic Tailwind width class like `w-[${n}%]` (purged at build time)
- [ ] Overlay and tooltip colors must use CSS variables (`var(--background)`, `var(--foreground)`) not hardcoded `rgba` values; run `mcp__shadcn__get_audit_checklist` before finalizing overlay styling to confirm dark mode compliance
- [ ] `TutorialTooltip` must never render `body` via `dangerouslySetInnerHTML`; use React children or plain text only
- [ ] Implement `useTutorialProgress`: `useDashboardData("tutorialProgress", setProgress, false)` — filter client-side by `tutorialKey`; `saveProgress` — check `progressDoc._id` to decide create vs update; never call raw `fetch()`; `addItemToDb`/`updateItemFromDb` from `@moix197/db`; call `validateValuesFromDataModelAndReturnOnlyValidOnes` before any write; on `addItemToDb` catch a duplicate-key error (two tabs open simultaneously) silently and re-fetch the existing doc instead of surfacing an error to the user
- [ ] Implement `TutorialRunner`: when current step has a `targetSelector`, wait for element to appear (poll up to 2s with `requestAnimationFrame`); if element never appears, skip to next step
- [ ] Wire `smokeTutorial` into the tenant dashboard layout — ensure it only auto-starts once (checked by `progressDoc` absence); do not navigate between pages in this phase
- [ ] Confirm portal renders above sidebar: inspect z-index in browser DevTools; sidebar uses z-10 to z-50 range per Radix; overlay at z-[9998], tooltip at z-[9999]

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/onboarding/src/__tests__/useStepMachine.test.ts` | initial state; `next()` advances index; `prev()` decrements; `prev()` at index 0 is a no-op; `skip()` marks step in skipped list; `dismiss()` sets status dismissed; `complete()` at last step sets status completed; `jumpTo(n)` sets arbitrary index |
| create | `packages/onboarding/src/__tests__/useTutorialProgress.test.ts` | returns `null` when no progress doc exists; `saveProgress` calls `addItemToDb` when no `_id`; `saveProgress` calls `updateItemFromDb` when `_id` present; idempotency — does not double-create when called twice in the same tick; `validateValuesFromDataModelAndReturnOnlyValidOnes` is called before every write |

**Verification:**

- [ ] `npm test --workspace=packages/onboarding` passes
- [ ] Manual: sign in as a weddings tenant user → spotlight and tooltip appear over a nav element
- [ ] Click Next → tooltip advances; step counter reads "Step 2 of 3"
- [ ] Click Dismiss → overlay disappears; DB record shows `status: "dismissed"`
- [ ] Click Skip Step → step is recorded in `skippedSteps[]`; tutorial advances
- [ ] Overlay renders above sidebar in DevTools z-index stacking inspection
- [ ] Keyboard: press Escape → tutorial dismisses; Tab cycles only within tooltip buttons (focus does not escape to background page)
- [ ] Dark mode: toggle OS/app dark mode → overlay and tooltip use CSS variable colors, no hardcoded rgba bleed-through
- [ ] Resize browser to 375px → tooltip stays within screen (Phase 3 adds full mobile middleware; verify no crash at this width in Phase 2)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(onboarding): spotlight engine, step state machine, DB progress writes — 3-step smoke tutorial`
- [ ] Phase marked complete

---

### Phase 3: Multi-page navigation + responsive repositioning

**Risk:** medium
**Mode:** afk
**Type:** frontend
**Success criteria:** A tutorial step with `navigateTo: "/dashboard/[tenantSlug]/clients"` causes the app to navigate to that page before rendering the step's spotlight. The step target element on the new page is correctly tracked. Resizing the viewport or scrolling the page updates the spotlight cutout and tooltip anchor position in real time without flicker. On a 375px-wide viewport the tooltip renders fully within the screen (no overflow). The smoke tutorial is extended to span 2 different dashboard pages, and QA can walk through all steps end-to-end.
**Commit message:** `feat(onboarding): multi-page navigation, responsive repositioning, mobile viewport clamp`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/onboarding/src/engine/useStepMachine.ts` | expose `currentStep` derived from `steps[currentIndex]`; add `navigateTo?: string` to `TutorialStep` type |
| create | `packages/onboarding/src/engine/usePageNavigation.ts` | accepts `navigateTo?: string`; calls Next.js `router.push(interpolateString(navigateTo, { tenantSlug }))` when step changes and `navigateTo` differs from current pathname; signals "ready" once navigation settles (via `usePathname` check) |
| modify | `packages/onboarding/src/engine/useElementRect.ts` | debounce resize/scroll handler with `requestAnimationFrame`; reset rect to `null` on page change (element no longer in DOM) and re-acquire after navigation settles |
| modify | `packages/onboarding/src/components/TutorialTooltip.tsx` | enhance `useTooltipPosition` with viewport-edge shift (reposition when clipped) and flip (swap placement when no room); clamp tooltip max-width to `min(340px, 90vw)` for mobile |
| modify | `packages/onboarding/src/engine/useTooltipPosition.ts` | add shift logic (nudge tooltip horizontally/vertically to stay in viewport) and flip logic (swap placement when target is near edge); both are pure math on `DOMRect` + `window.innerWidth/Height` |
| modify | `packages/onboarding/src/TutorialRunner.tsx` | integrate `usePageNavigation`; pause rendering until navigation settles and target element is present; handle case where element never appears on new page (timeout → skip step) |
| modify | `packages/onboarding/src/tutorials/smokeTutorial.ts` | extend to 5 steps spanning 2 dashboard pages; add `navigateTo` on the 3rd step |

**Steps:**

- [ ] Add `data-tutorial="..."` attributes to all Phase 3 target elements (the second-page targets) **before** updating the smoke tutorial to reference them — attributes must exist in the DOM before a tutorial step can point to them
- [ ] Add `navigateTo?: string` and `waitForSelector?: string` to `TutorialStep` interface in `packages/onboarding/src/types.ts`
- [ ] Implement `usePageNavigation`: use `useRouter` and `usePathname` from `next/navigation`; interpolate `tenantSlug` into the path via `interpolateString` from `@moix197/helpers`; confirm navigation is complete by comparing `usePathname()` to the target path before signalling ready
- [ ] Update `useElementRect` to reset when the route changes (dependency on `pathname`); re-acquire element rect with `requestAnimationFrame` polling after navigation settles
- [ ] Enhance `useTooltipPosition` with shift (nudge to stay in viewport) and flip (swap placement when clipped) logic; set `maxWidth: "min(340px, 90vw)"` on tooltip container
- [ ] Test on 375px viewport (browser DevTools device emulation): confirm tooltip does not overflow horizontally
- [ ] Update smoke tutorial to 5 steps: steps 1-2 on the home/dashboard page, step 3 triggers navigate to a second route, steps 4-5 on the second page

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/onboarding/src/__tests__/usePageNavigation.test.ts` | calls `router.push` when `navigateTo` differs from current pathname; does NOT call `router.push` when already on correct page; interpolates `tenantSlug` correctly via `interpolateString`; signals "ready" only after `usePathname` matches target |
| modify | `packages/onboarding/src/__tests__/useStepMachine.test.ts` | new cases: step with `navigateTo` is skipped correctly when navigation fails (timeout path) |

**Verification:**

- [ ] `npm test --workspace=packages/onboarding` passes
- [ ] Manual: walk through the 5-step smoke tutorial; confirm app navigates on step 3 and spotlight appears on the new page's target
- [ ] Resize browser from 1280px → 375px mid-tutorial: spotlight and tooltip reposition without crash
- [ ] Scroll dashboard page mid-step: spotlight tracks the element
- [ ] On 375px viewport, tooltip stays within screen bounds on all 5 steps

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(onboarding): multi-page navigation, responsive repositioning, mobile viewport clamp`
- [ ] Phase marked complete

---

### Phase 4: Auto-trigger on first login + progress bar + step resume

**Risk:** low
**Mode:** afk
**Type:** mixed
**Success criteria:** A user with no tutorial progress document sees the tutorial auto-start on their next login. A user who dismissed mid-tutorial and logs in again sees the tutorial resume from their last step (not restart from step 1). The tooltip shows a thin progress bar that fills as steps are completed. Refreshing the page mid-tutorial resumes from the correct step without re-triggering from step 1. A user who completed the tutorial never sees it auto-start again.
**Commit message:** `feat(onboarding): auto-trigger on first login, step resume, progress bar`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/onboarding/src/hooks/useAutoTrigger.ts` | reads `progressDoc` from `useTutorialProgress`; returns `{ shouldStart: boolean, resumeIndex: number }`; `shouldStart = true` when `progressDoc` is `null` OR `status === "in_progress"`; `resumeIndex = progressDoc?.lastStepIndex ?? 0` |
| modify | `packages/onboarding/src/TutorialRunner.tsx` | consume `useAutoTrigger`; initialize `useStepMachine` at `resumeIndex`; call `saveProgress` on every step change (debounced 300ms to avoid burst writes on rapid clicking) |
| modify | `packages/onboarding/src/components/TutorialTooltip.tsx` | add thin progress bar below step counter: `width: (currentIndex + 1) / totalSteps * 100%`; CSS transition `width 0.2s ease` |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | pass `tutorialKey` + `autoTrigger={true}` to `TutorialRunner`; remove any previously hardcoded auto-start logic |

**Steps:**

- [ ] Implement `useAutoTrigger`: distinguish the three states — (a) no doc → start from 0, (b) `in_progress` doc → resume from `lastStepIndex`, (c) `completed` or `dismissed` doc → do not start
- [ ] Update `TutorialRunner` to accept `initialStepIndex` prop and pass it to `useStepMachine`'s initial state
- [ ] Debounce `saveProgress` calls: use a `useRef`-based timer so rapid Next/Back clicks do not flood the DB; flush on `dismiss` and `complete` immediately (no debounce on terminal transitions)
- [ ] Add the progress bar to `TutorialTooltip`: simple `div` with `transition-all duration-200` Tailwind class; no external animation library
- [ ] Verify: first login → tutorial starts at step 0 → dismiss at step 2 → reload → tutorial resumes at step 2 → complete → reload → no tutorial shown

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/onboarding/src/__tests__/useAutoTrigger.test.ts` | `null` doc → `shouldStart: true`, `resumeIndex: 0`; `in_progress` doc → `shouldStart: true`, `resumeIndex: lastStepIndex`; `completed` doc → `shouldStart: false`; `dismissed` doc → `shouldStart: false` |
| modify | `packages/onboarding/src/__tests__/useTutorialProgress.test.ts` | `saveProgress` is NOT called when called in rapid succession within debounce window (only called once after debounce settles); IS called immediately for `status: "completed"` |

**Verification:**

- [ ] `npm test --workspace=packages/onboarding` passes
- [ ] Manual: first-time user → tutorial auto-starts at step 0
- [ ] Dismiss at step 2 → reload → tutorial resumes at step 2
- [ ] Complete all steps → reload → tutorial does NOT auto-start
- [ ] Progress bar fills proportionally across steps

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(onboarding): auto-trigger on first login, step resume, progress bar`
- [ ] Phase marked complete

---

### Phase 5: Weddings tutorial content + role config + replay from settings

**Risk:** low
**Mode:** afk
**Type:** mixed
**Success criteria:** A weddings industry tenant user with role `admin` or `owner` completes the full weddings onboarding tutorial (all steps, correct copy, correct target elements, correct page navigation). A user with a role not in the weddings tutorial config never sees the tutorial (no auto-trigger, no overlay). The "Replay Tutorial" button on the user preferences settings page resets the progress document to `not_started` and immediately re-starts the tutorial. The smoke tutorial is removed. The industry-role config correctly gates tutorial visibility.
**Commit message:** `feat(onboarding): weddings tutorial content, role-based visibility, replay from settings`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/onboarding/src/tutorials/weddingsTutorial.ts` | full `TutorialConfig` for weddings industry — all steps, `targetSelector`, `navigateTo`, title, body copy, `allowedRoles: ["admin", "owner"]` |
| create | `apps/base-app/src/data/config/tutorials/weddings.ts` | industry-level tutorial config registration: maps `tutorialKey` → `TutorialConfig` + `allowedRoles` per industry; re-exports from `@moix197/onboarding` |
| modify | `packages/onboarding/src/hooks/useAutoTrigger.ts` | accept `allowedRoles: string[]` and `currentUserRole: string`; return `shouldStart: false` when role not in `allowedRoles` |
| modify | `packages/onboarding/src/TutorialRunner.tsx` | accept `allowedRoles` prop; pass through to `useAutoTrigger`; short-circuit render when role is not allowed |
| modify | `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx` | replace `smokeTutorial` with industry-resolved tutorial config (read from industry config via `getByPath`); pass `currentUserRole` from session; remove smoke tutorial import |
| modify | `apps/base-app/src/data/config/configs.ts` | remove `smokeTutorial` if registered; no-op if it was not |
| delete | `packages/onboarding/src/tutorials/smokeTutorial.ts` | smoke tutorial replaced by weddings tutorial |
| modify | `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` | add "Replay Tutorial" button (`SolidButton`) — visible only when `progressDoc` exists and `allowedRoles` includes the user's role; calls `onReplayTutorial` callback |
| create | `packages/onboarding/src/hooks/useReplayTutorial.ts` | resets progress doc via `updateItemFromDb` to `{ status: "not_started", completedSteps: [], skippedSteps: [], lastStepIndex: 0 }`; then calls a provided `onStart()` callback |
| modify | `apps/base-app/src/app/(dashboard)/settings/preferences/page.tsx` | wire `onReplayTutorial` callback — calls `useReplayTutorial().replay()` then navigate back to dashboard to trigger auto-start |

**Steps:**

- [ ] **Prerequisite gate**: confirm the `userPreferences` plan is merged to `develop` and `apps/base-app/src/components/settings/UserPreferencesSettingsPanel.tsx` exists before beginning this phase. If it is not merged, skip the "Replay Tutorial" button steps and create a separate follow-up task — do not block weddings tutorial content on this dependency.
- [ ] Call `explain_category` on `weddings` industry config to confirm how industry-specific configs are structured before writing `apps/base-app/src/data/config/tutorials/weddings.ts`
- [ ] Design the weddings tutorial steps: map out 6-8 steps covering (1) dashboard overview, (2) add first client, (3) create an event, (4) send a quote/invoice, (5) view calendar, (6) explore settings; write `targetSelector` for each using existing `data-tutorial="..."` attributes or add new `data-tutorial` attributes to the relevant nav/UI elements
- [ ] Add `data-tutorial="..."` attributes to ALL weddings tutorial target elements **before** writing `weddingsTutorial.ts` that references them — commit the attribute additions first so the tutorial config can be verified against real DOM targets in the same phase
- [ ] Implement `allowedRoles` gating in `useAutoTrigger` — uses `currentUserRole` passed from session; falls back to no-show when role is undefined
- [ ] Implement `useReplayTutorial`: reset doc to `not_started` + `lastStepIndex: 0` via `updateItemFromDb`; call `validateValuesFromDataModelAndReturnOnlyValidOnes` before write
- [ ] Wire "Replay Tutorial" button in `UserPreferencesSettingsPanel` with `onReplayTutorial` callback; after reset, navigate to dashboard root for the tenant so auto-trigger fires
- [ ] Remove `smokeTutorial.ts` and all references to it in the layout

**Tests:**

| Action | File | What it covers |
|---|---|---|
| modify | `packages/onboarding/src/__tests__/useAutoTrigger.test.ts` | role not in `allowedRoles` → `shouldStart: false` regardless of progress doc state; role in `allowedRoles` → existing behavior |
| create | `packages/onboarding/src/__tests__/useReplayTutorial.test.ts` | `replay()` calls `updateItemFromDb` with reset payload; calls `validateValuesFromDataModelAndReturnOnlyValidOnes` before write; calls `onStart()` callback after successful reset; does NOT call `onStart()` if `updateItemFromDb` throws |
| create | `packages/onboarding/src/__tests__/weddingsTutorial.test.ts` | all steps have `targetSelector`; all steps have non-empty `title` and `body`; `navigateTo` steps use valid path patterns; `allowedRoles` is non-empty array |

**Verification:**

- [ ] `npm test --workspace=packages/onboarding` passes
- [ ] Manual: weddings admin user → tutorial auto-starts with correct copy and targets
- [ ] Walk all steps end-to-end; confirm page navigation occurs at correct steps
- [ ] Sign in as a role NOT in `allowedRoles` (e.g., `staff` if not listed) → no tutorial shown
- [ ] Go to settings → "Replay Tutorial" button visible → click → navigate to dashboard → tutorial restarts from step 0
- [ ] Smoke tutorial is fully gone (no imports, no references)

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(onboarding): weddings tutorial content, role-based visibility, replay from settings`
- [ ] Phase marked complete

---

### Phase 6: Final Verification

**Mode:** hil

**Overall success criteria:**

- `validate_config` returns zero errors for `tutorialProgress`
- `npm test --workspace=apps/mcp-server` passes with updated `categoryConfigMetaSchema.ts`
- All automated tests pass: `npm test` (all workspaces)
- A first-time weddings `admin` user sees the full tutorial auto-start on login, walks all steps across multiple pages, completes it, and the tutorial does not re-appear on subsequent logins
- Dismissing mid-tutorial and logging back in resumes from the correct step
- "Replay Tutorial" from settings page resets and restarts the tutorial from step 0
- A user whose role is not in `allowedRoles` for the weddings tutorial sees no tutorial (no overlay, no spotlight)
- Spotlight SVG cutout correctly frames target elements at all viewport sizes (375px mobile through 1920px desktop)
- Tooltip stays within viewport bounds on mobile (375px); no horizontal overflow
- Overlay renders above the sidebar (`z-[9998]` / `z-[9999]`) on all pages
- No CLAUDE.md invariants violated (auth, DB helpers, notifications, button pattern, tenant scoping)
- No circular dependency: `packages/onboarding` does NOT import `@moix197/server-helpers` or any app-layer module
- `data-tutorial` attributes do not conflict with any existing DOM IDs or Cypress/test selectors
- Keyboard navigation: Escape dismisses tutorial; Tab and Enter work on tooltip buttons

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass: `npm test`
- [ ] MCP `validate_config` called on `tutorialProgress` — zero errors
- [ ] MCP meta-schema reflects `tutorialProgress` config key (`categoryConfigMetaSchema.ts` updated and tested)
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually — golden path: first login → full tutorial → complete → no re-trigger
- [ ] Edge cases tested: dismiss mid-tutorial; resume after reload; role-gated user sees no tutorial; replay from settings; open two tabs simultaneously — second tab does not crash or show duplicate-key error; target element never appears on page — tutorial skips that step gracefully
- [ ] Mobile test at 375px viewport: tooltip and spotlight render correctly on all steps
- [ ] Keyboard test: Escape dismisses; Tab/Enter work on all tooltip buttons
- [ ] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/onboarding` package public API (`TutorialRunner`, `useTutorialProgress`, `useReplayTutorial`, types) | `packages/onboarding/README.md` — create with general functionality + API/Available Methods & Components section |
| `TutorialConfig` / `TutorialStep` shape and how to author a new tutorial | `packages/onboarding/README.md` — "Authoring Tutorials" section |
| `tutorialProgress` config category | `apps/base-app/src/data/config/tutorialProgress.ts` — inline JSDoc on config file |
| Industry tutorial registration pattern | `apps/base-app/src/data/config/tutorials/weddings.ts` — inline JSDoc as reference for future industries |
| "Replay Tutorial" settings integration | `packages/base-dashboard/README.md` — note the `useReplayTutorial` hook and settings page wiring |

Documentation is added as a step within each relevant phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `TutorialStatusValues` contains all 4 values; `TutorialStatus` type smoke | `packages/helpers/src/__tests__/statusTypes.test.ts` (extended) |
| Phase 1 | `TutorialConfig` / `TutorialStep` / `TutorialProgressDoc` interface structural smoke | `packages/onboarding/src/__tests__/types.test.ts` |
| Phase 2 | Step state machine: all transitions, boundary conditions | `packages/onboarding/src/__tests__/useStepMachine.test.ts` |
| Phase 2 | Progress persistence: create-vs-update routing, idempotency, validation before write | `packages/onboarding/src/__tests__/useTutorialProgress.test.ts` |
| Phase 3 | Page navigation: `router.push` gating, `tenantSlug` interpolation, ready-signal | `packages/onboarding/src/__tests__/usePageNavigation.test.ts` |
| Phase 3 | Step machine: skip-on-navigation-timeout | `packages/onboarding/src/__tests__/useStepMachine.test.ts` (extended) |
| Phase 4 | Auto-trigger: null doc, in_progress resume, completed/dismissed suppression | `packages/onboarding/src/__tests__/useAutoTrigger.test.ts` |
| Phase 4 | Debounce: `saveProgress` batches rapid calls; flushes immediately on terminal status | `packages/onboarding/src/__tests__/useTutorialProgress.test.ts` (extended) |
| Phase 5 | Role gating: `allowedRoles` suppresses auto-trigger for excluded roles | `packages/onboarding/src/__tests__/useAutoTrigger.test.ts` (extended) |
| Phase 5 | Replay: reset payload, validation call, `onStart` callback, error suppression | `packages/onboarding/src/__tests__/useReplayTutorial.test.ts` |
| Phase 5 | Weddings tutorial content: all steps have required fields, valid path patterns | `packages/onboarding/src/__tests__/weddingsTutorial.test.ts` |

---

## Human Summary

**What and why:** New users joining a weddings tenant have no guided onboarding — they land on a blank dashboard with no direction. This plan builds a config-driven tutorial engine that shows a spotlight overlay (SVG cutout + anchored tooltip) to walk users through the platform step by step. It auto-starts once on first login, works across multiple dashboard pages, and can be replayed from the settings page. All tutorial content is version-controlled TypeScript config, not database-stored strings.

**How the phases connect:** Phase 1 is the minimal infrastructure prerequisite — package scaffold + MongoDB model + config registration. Nothing user-visible is built here, but it unblocks all subsequent phases. Phase 2 is the first true vertical slice: a working 3-step tutorial with spotlight, tooltip, keyboard nav, and DB persistence. From Phase 2 onward, every phase ships something QA can exercise. Phase 3 adds multi-page navigation and mobile responsiveness, extending the smoke tutorial to span two pages. Phase 4 adds the auto-trigger logic (first-login detection, step resume after dismiss, progress bar). Phase 5 replaces the smoke tutorial with the real weddings content, adds role-based gating, and wires the replay button into user preferences. Phase 6 is the human sign-off.

**End result:** A weddings tenant admin or owner sees a spotlight tutorial on their first login. They walk through 6-8 guided steps across multiple dashboard pages, with clear copy, a step counter, and a progress bar. They can dismiss, come back later and resume, or replay any time from their preferences page. Users on other roles (or future industries with no tutorial configured) see nothing. All tutorial configs are code-authored, type-safe, and version-controlled — adding a tutorial for a new industry is a single new TypeScript file.

**Key trade-offs:**
- Custom engine with zero external deps over a library (Shepherd.js, Intro.js): keeps the bundle small, avoids dependency management, and stays consistent with the config-driven pattern. Tooltip positioning is ~50-80 lines of custom `getBoundingClientRect()` + viewport math instead of pulling in `@floating-ui/react`. Cost: ~500 lines of engine code to maintain.
- Spotlight via SVG `<rect>` cutout rather than CSS `clip-path` on a backdrop div: SVG handles arbitrary element shapes and border-radius more consistently across browsers. Cost: SVG coordinate math must stay in sync with `getBoundingClientRect()`.
- No lifecycle hooks for v1: simpler model, sufficient for current use case. Trade-off: tutorial completion cannot trigger downstream automations (e.g., "after tutorial, create sample event") — deferred to v2.
- `tutorialProgress` is a hidden config (no nav entry, no admin CRUD): reduces surface area and prevents accidental data manipulation. Trade-off: no admin tooling to inspect or reset user progress — must be done via MongoDB directly or via a future admin tool.
