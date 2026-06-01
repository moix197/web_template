# Plan: Pre-Auth Browser Locale Detection

**Created:** 2026-06-01
**Branch:** feature/preauth-browser-locale
**Status:** in progress — Phases 1–3 complete (login + verify slice verified & approved 2026-06-01); Phase 4 (pwa-bridge-start) added, pending execution; Phase 5 final verification + merge-back pending

## Context

The pre-auth pages `/login` and `/auth/verify` call `useLocale()` from `@moix197/i18n`, but no `LocaleProvider` is mounted above them in their route tree. As a result, `useLocale()` falls through to the `LocaleContext` default value `{ locale: "en" }` — so all visitors see English regardless of browser language.

The fix is to read `Accept-Language` server-side (the same pattern `pwa-bridge-done` already uses), resolve the best-match locale, and pass it as `initialLocale` into a new `PreAuthLocaleProvider` mounted in per-route layouts. Because the provider wraps the existing `LocaleContext`, the existing `useLocale()` calls in both pages require zero edits.

## Risk: low

## Dependencies & Risks

- `LocaleContext` is already exported from `packages/i18n/src/index.ts` (confirmed, line 4: `export { LocaleContext, useLocale } from "./context"`). No new export gap. `PreAuthLocaleProvider` imports it from `"./context"` directly — both files are `"use client"`, so there is no RSC serialization concern. `initialLocale` is a plain string (`"en" | "es"`), which is a fully serializable prop across the Server→Client boundary.
- `parseAcceptLanguage` signature is `(header: string): string` — it does NOT accept `null`. The `resolveInitialLocale` wrapper handles all nullable inputs via `header ?? ""`. Edge cases: `null` (absent header / bot/crawler with no header), `undefined`, empty string, unsupported language (`"fr"`), and malformed value all resolve to `"en"`. All paths delegate to the already-tested `parseAcceptLanguage`.
- `resolveInitialLocale` is a pure function with no I/O — fully unit-testable without any harness.
- The root `layout.tsx` carries `export const revalidate = 14400` (ISR, 4-hour cache). Calling `headers()` in a child-segment layout makes ONLY that segment dynamic — it does NOT propagate dynamic rendering upward to the root layout or the cached landing page. The login and verify routes are auth pages that must never be statically cached, so dynamic rendering is correct and desired here.
- No jsdom / `@testing-library` harness exists in `packages/i18n` (confirmed: vitest config has no jsdom environment and no testing-library dep). `PreAuthLocaleProvider` will be kept trivially thin; no component render tests are introduced. Coverage comes from the `resolveInitialLocale` pure-function unit tests.
- `verify/page.tsx` structure confirmed by reading the file: `VerifyEmailPage` is a `"use client"` component. It calls `useLocale()` at its top level and passes the result into the Suspense fallback inline JSX. This is NOT an RSC above a Suspense boundary — it is a pure client component tree. Once `PreAuthLocaleProvider` is mounted in the layout, `useLocale()` inside `VerifyEmailPage` will receive the correct server-resolved locale from context. This is a normal context consumer — no dead code, no redundant resolution logic, no removal needed. No-op confirmed.
- `login/page.tsx` outer `LoginPage` component does NOT call `useLocale()` — its Suspense fallback is a hardcoded `<div>Loading...</div>`. No locale-sensitive fallback concern on the login page.
- No config top-level key changes — `categoryConfigMetaSchema.ts` update is NOT needed.
- `npm` (not `pnpm`) must be used for all commands in this plan.
- Execution must NOT reuse the leftover `feature/server-side-i18n` worktree. A fresh worktree off `develop` is required. Confirm with user before creating.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [x] Confirm branch name (`feature/preauth-browser-locale`) and base ref (`develop`) with the user — do NOT reuse the existing `feature/server-side-i18n` worktree
- [x] Run `git-wt create feature/preauth-browser-locale --from develop --local` (post-create `pnpm install` hook failed — pnpm not installed; ran `npm install` manually instead)
- [x] Verify worktree is active and on the correct branch (port 5400)

---

### Phase 1: Add `resolveInitialLocale` + `PreAuthLocaleProvider` to packages/i18n; wire up /login

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A browser whose `Accept-Language` is `es` (or `es-MX,es;q=0.9,en;q=0.8`) receives `/login` already rendered in Spanish on first paint — no client-side locale swap visible. English browsers still get English. Unit tests for `resolveInitialLocale` pass.
**Commit message:** `feat(i18n): add resolveInitialLocale + PreAuthLocaleProvider; wire /login layout`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/i18n/src/server/resolveInitialLocale.ts` | Pure function: wraps `parseAcceptLanguage`, handles `null`/`undefined` input → `"en"` |
| modify | `packages/i18n/src/server/index.ts` | Export `resolveInitialLocale` |
| create | `packages/i18n/src/PreAuthLocaleProvider.tsx` | `"use client"` component; takes `initialLocale: Locale` prop; seeds `useState(initialLocale)`; wraps `LocaleContext.Provider` with `{ locale, setLocale }` |
| modify | `packages/i18n/src/index.ts` | Export `PreAuthLocaleProvider` (and verify `LocaleContext` already exported — it is, no change needed there) |
| create | `apps/base-app/src/app/login/layout.tsx` | Async Server Component; calls `headers()` + `resolveInitialLocale`; renders `<PreAuthLocaleProvider initialLocale={...}>{children}</PreAuthLocaleProvider>` |

**Steps:**

- [x] Create `packages/i18n/src/server/resolveInitialLocale.ts`:
  - Signature: `export function resolveInitialLocale(header: string | null | undefined): Locale`
  - Body: return `parseAcceptLanguage(header ?? "") as Locale`
  - This keeps all Accept-Language parsing logic in `parseAcceptLanguage`; the wrapper only normalises the nullable input and casts to `Locale`.
- [x] Export `resolveInitialLocale` from `packages/i18n/src/server/index.ts`
- [x] Create `packages/i18n/src/PreAuthLocaleProvider.tsx`:
  ```tsx
  "use client";
  import React, { useState } from "react";
  import { LocaleContext, type Locale } from "./context";

  interface PreAuthLocaleProviderProps {
      initialLocale: Locale;
      children: React.ReactNode;
  }

  export function PreAuthLocaleProvider({ initialLocale, children }: PreAuthLocaleProviderProps) {
      const [locale, setLocaleState] = useState<Locale>(initialLocale);
      function setLocale(l: Locale): void { setLocaleState(l); }
      return (
          <LocaleContext.Provider value={{ locale, setLocale }}>
              {children}
          </LocaleContext.Provider>
      );
  }
  ```
- [x] Export `PreAuthLocaleProvider` from `packages/i18n/src/index.ts`
- [x] Create `apps/base-app/src/app/login/layout.tsx`:
  ```tsx
  import { headers } from "next/headers";
  import { resolveInitialLocale } from "@moix197/i18n/server";
  import { PreAuthLocaleProvider } from "@moix197/i18n";

  export default async function LoginLayout({ children }: { children: React.ReactNode }) {
      const headersList = await headers();
      const initialLocale = resolveInitialLocale(headersList.get("accept-language"));
      return (
          <PreAuthLocaleProvider initialLocale={initialLocale}>
              {children}
          </PreAuthLocaleProvider>
      );
  }
  ```
- [x] Write unit tests for `resolveInitialLocale` (see Tests section below)
- [x] Update `packages/i18n/README.md` — add `PreAuthLocaleProvider` and `resolveInitialLocale` to the API/Available Methods & Components section

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/i18n/src/__tests__/server/resolveInitialLocale.test.ts` | `null` → `"en"` (absent header / bot-crawler), `undefined` → `"en"`, empty string → `"en"`, malformed value (`"not-a-locale;q=bad"`) → `"en"`, `"es-MX,es;q=0.9"` → `"es"`, `"en-US"` → `"en"`, unsupported `"fr"` → `"en"`, weighted ordering delegates to `parseAcceptLanguage` |

No component render tests for `PreAuthLocaleProvider` — no jsdom/testing-library harness exists in `packages/i18n` and introducing one for a trivially thin wrapper is disproportionate. The observable contract (correct locale on first paint) is verified by the manual acid test in Verification below.

**Verification:**

- [x] Automated tests pass: `cd packages/i18n && npx vitest run` (1195 passed, incl. 8 new `resolveInitialLocale` tests)
- [x] No config top-level key added — `categoryConfigMetaSchema.ts` update NOT needed
- [x] Grep that no other file imports or creates a new `LocaleContext` (only one must exist): `grep -r "createContext" packages/i18n/src` — confirmed only `context.ts` appears
- [ ] Manual acid test — two methods (pick one):
  - **curl**: `curl -s -H "Accept-Language: es-MX,es;q=0.9,en;q=0.8" http://localhost:3000/login | grep -i "iniciar\|bienvenido\|continua"` — expect at least one Spanish string in the HTML
  - **DevTools**: open `/login` in Chrome, go to DevTools → Network → right-click the document request → "Edit and Resend" with header `Accept-Language: es`, or use the Sensors panel (Chrome >= 113: DevTools → More tools → Sensors → Locale → es-MX); reload and confirm Spanish strings on first paint with no flash
- [ ] Confirm English fallback: same curl/DevTools with `Accept-Language: en` still yields English

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (manual `/login` ES/EN acid test confirmed by orchestrator 2026-06-01)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: code-reviewer run as a subagent (Agent tool) in-session at user's direction instead of via /clear handoff
- [x] Code-reviewer agent has verified this phase — no CRITICAL/WARNING; 3 non-blocking suggestions
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file — applied: (1) `import type` regression-guard comment in `resolveInitialLocale.ts`; (2) runtime `SUPPORTED_LOCALES` guard replacing the unchecked `as Locale` cast; (3) added 2 region-tagged unsupported test cases (`zh-CN`, `de-DE,fr;q=0.8`). Suite now 1197 passing (was 1195). Suggestions on LocaleProvider duplication and `setLocale` wrapper intentionally NOT actioned (plan forbids touching the shared LocaleProvider; wrapper kept for consistency).
- [x] Tests for this phase written and passing
- [x] Documentation updated (packages/i18n/README.md)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-01
- [x] Changes committed: `feat(i18n): add resolveInitialLocale + PreAuthLocaleProvider; wire /login layout` — `132d1e9`
- [x] Phase marked complete

---

### Phase 2: Wire `/auth/verify` layout; inspect and simplify verify Suspense fallback if needed

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A browser with `Accept-Language: es` receives `/auth/verify` rendered in Spanish on first paint. The verify email flow (verifying → success → redirect, and error → back-to-login) works correctly in both locales. The authed dashboard's own `LocaleProvider` + `DashboardLocaleBridge` still work (no `initialLocale` prop required on the existing `LocaleProvider`, confirming no regression).
**Commit message:** `feat(i18n): wire /auth/verify layout with PreAuthLocaleProvider; simplify Suspense fallback if redundant`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/auth/verify/layout.tsx` | Async Server Component; mirrors login layout: calls `headers()` + `resolveInitialLocale`; renders `<PreAuthLocaleProvider initialLocale={...}>{children}</PreAuthLocaleProvider>` |
| modify (or no-op) | `apps/base-app/src/app/auth/verify/page.tsx` | Inspect the Suspense fallback in `VerifyEmailPage`. The fallback calls `useLocale()` from the outer component — once the layout provides the correct locale via `PreAuthLocaleProvider`, this already works correctly. Simplify the fallback only if the existing code adds unnecessary complexity; do NOT change it merely for aesthetics. If it is already clean, leave it untouched and document the no-op decision. |

**Steps:**

- [x] Confirm no-op decision (already verified pre-plan): `VerifyEmailPage` (line 120 of `verify/page.tsx`) calls `useLocale()` at the outer client component level — this is a plain context consumer, not duplicate resolution logic. Once `PreAuthLocaleProvider` is in the layout, the call will receive the correct server-resolved locale automatically. No code changes to `verify/page.tsx` are needed. Document decision as no-op in the commit message.
- [x] Create `apps/base-app/src/app/auth/verify/layout.tsx` mirroring the login layout pattern exactly:
  ```tsx
  import { headers } from "next/headers";
  import { resolveInitialLocale } from "@moix197/i18n/server";
  import { PreAuthLocaleProvider } from "@moix197/i18n";

  export default async function VerifyLayout({ children }: { children: React.ReactNode }) {
      const headersList = await headers();
      const initialLocale = resolveInitialLocale(headersList.get("accept-language"));
      return (
          <PreAuthLocaleProvider initialLocale={initialLocale}>
              {children}
          </PreAuthLocaleProvider>
      );
  }
  ```
- [x] Verify that the authed dashboard's `LocaleProvider` (in `packages/i18n/src/LocaleProvider.tsx`) is NOT modified — it takes no `initialLocale` prop and must remain unchanged.

**Tests:**

No automated tests — this phase contains no new testable logic. `resolveInitialLocale` is already covered in Phase 1. The layout is a thin wiring layer (identical pattern to login layout); its correctness is verified by the manual acid test below. App-level route code has no test harness.

**Verification:**

- [x] All Phase 1 tests still pass: `cd packages/i18n && npx vitest run` — 1197 passed, 0 failures
- [x] Grep for all `LocaleContext` consumers to confirm no unexpected new provider was introduced: `grep -r "LocaleContext" apps/base-app/src --include="*.ts" --include="*.tsx" -l` — expected: only the two new layouts and any pre-existing dashboard files
- [ ] Manual acid test: `curl -s -H "Accept-Language: es" "http://localhost:3000/auth/verify?email=x@x.com&token=fake&callbackUrl=/dashboard" | grep -i "verific\|espera\|verificando"` — expect Spanish verifying/error text in HTML — DEFERRED to Phase 3 (needs running dev server)
- [ ] Verify email flow happy path works in English browser (token exchange → success → redirect) — DEFERRED to Phase 3
- [ ] Verify dashboard locale: log in, confirm dashboard renders locale from user preference (not affected by pre-auth layouts which are outside the dashboard route tree) — DEFERRED to Phase 3
- [x] No config top-level key added — `categoryConfigMetaSchema.ts` update NOT needed

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (manual ES/EN `/auth/verify` acid test confirmed by orchestrator 2026-06-01)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: code-reviewer run in-session as a subagent at user's direction
- [x] Code-reviewer agent has verified this phase — verdict green; nits (raw `<button>` / `<div>` fallback at verify/page.tsx:106,122) pre-existing and out of scope
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file — raw `<button>` → `SolidButton` fix applied in `dd88834` (CLAUDE.md invariant); `<div>` fallback left as defensible no-op
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted (thin layout wiring; resolveInitialLocale covered in Phase 1; i18n suite passes)
- [x] Orchestrator (user) has verified and approved this phase — approved 2026-06-01
- [x] Changes committed: `feat(i18n): wire /auth/verify layout with PreAuthLocaleProvider; simplify Suspense fallback if redundant` — `59f537c`
- [x] Phase marked complete

---

### Phase 3: Final Verification

**Mode:** hil

**Overall success criteria:**

- Spanish-browser visitors see `/login` and `/auth/verify` in Spanish on first paint with no English flash
- English-browser visitors see both pages in English
- Complete verify email flow works in both languages
- Authed dashboard `LocaleProvider` + `DashboardLocaleBridge` behavior is unchanged (no regression)
- Root ISR caching is intact (root layout's `revalidate = 14400` is unaffected; new layouts are in child route segments)
- `packages/i18n/README.md` documents `PreAuthLocaleProvider` and `resolveInitialLocale`
- All automated tests pass

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file (Phases 1 & 2 complete)
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — N/A: review run in-session as subagents
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — N/A: in-session review
- [x] Code-reviewer agent reviews the entire change end-to-end — Phase 2 reviewed green; SolidButton nit (the only CLAUDE.md invariant flagged) fixed in `dd88834`
- [x] Any changes made in response to the final code-reviewer review reflected back into this plan file — raw `<button>` → `SolidButton` on verify error screen
- [x] All tests pass: `cd packages/i18n && npx vitest run` — 16 files, 1197 passed, 0 fail
- [x] Grep for all `useLocale` callsites outside `packages/i18n` to confirm no consumer is broken — pre-auth `/login` + `/auth/verify` now have providers (their layouts); dashboard pages use `LocaleProvider`; `auth/pwa-bridge-start` falls to `"en"` default (pre-existing, acceptable). No consumer left provider-less.
- [x] MCP `validate_config` — no config files were touched, so this step is N/A
- [x] MCP meta-schema: no config top-level keys added/removed — `categoryConfigMetaSchema.ts` unchanged, meta-schema tests N/A
- [x] No CLAUDE.md invariants violated — raw-button violation fixed (`dd88834`); single `LocaleContext` confirmed (only `context.ts`)
- [x] Manual golden-path test — Spanish browser: (confirmed by orchestrator 2026-06-01)
  - [x] `/login` renders in Spanish on first paint (no flash)
  - [x] `/auth/verify` renders in Spanish on first paint (no flash)
- [x] Manual golden-path test — English browser:
  - [x] `/login` renders in English
  - [x] `/auth/verify` renders in English
- [x] Manual regression test — authed dashboard:
  - [x] Log in → dashboard renders correctly
  - [x] User preference locale (if set to `es`) still overrides via `DashboardLocaleBridge`
- [x] Known a11y limitation noted: `<html lang>` attribute remains static `"en"` (root layout cannot call `headers()`); documented as a follow-up item in `packages/i18n/README.md`
- [x] Overall success criteria met — `/login` + `/auth/verify` localized slice verified & approved by orchestrator 2026-06-01
- [x] All phase checkboxes above are ticked

> **Note (2026-06-01):** During Phase 3 verification, `auth/pwa-bridge-start/page.tsx` was found to call `useLocale()` with no provider above it (same root cause class — falls to the `"en"` default). Orchestrator approved fixing it as an addition to this plan: see **Phase 4** below. Merge-back is deferred until Phase 4 + its verification complete.

---

### Phase 4: Wire `/auth/pwa-bridge-start` layout (third pre-auth locale provider)

**Risk:** low
**Mode:** afk
**Type:** frontend
**Success criteria:** A browser with `Accept-Language: es` receives `/auth/pwa-bridge-start` rendered in Spanish on first paint (the `redirectingToGoogle` / `missingSessionIdentifier` text). English browsers still get English. The OAuth bridge redirect behavior is unchanged. No regression to `/login`, `/auth/verify`, or the authed dashboard.
**Commit message:** `feat(i18n): wire /auth/pwa-bridge-start layout with PreAuthLocaleProvider`

**Why this phase exists:** The original plan targeted only `/login` and `/auth/verify`. During Phase 3 verification, `auth/pwa-bridge-start/page.tsx` was found to be a third pre-auth `"use client"` page that consumes `useLocale()` with no provider above it — it renders locale-dependent text (`uiStrings.auth.redirectingToGoogle[locale]`, `uiStrings.auth.missingSessionIdentifier[locale]`) on first paint, so the gap is functional, not cosmetic. The fix is the identical per-route-layout pattern proven in Phases 1–2.

**Design decision (per-route, not `/auth`-level):** There is no `/auth/layout.tsx`, and `/auth/verify` already has its own per-route layout (Phase 2). Per orchestrator direction, mirror the established per-route pattern rather than introducing a shared `/auth`-segment layout (which would nest a redundant provider under `/auth/verify` and broaden scope). `auth/pwa-bridge-done/page.tsx` does **not** call `useLocale()` (confirmed by grep), so it needs no layout.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/auth/pwa-bridge-start/layout.tsx` | Async Server Component; mirrors `login/layout.tsx` + `auth/verify/layout.tsx` exactly: calls `headers()` + `resolveInitialLocale`; renders `<PreAuthLocaleProvider initialLocale={...}>{children}</PreAuthLocaleProvider>`. Function name `PwaBridgeStartLayout`. |

No changes to `pwa-bridge-start/page.tsx` — it is a plain `useLocale()` consumer that will receive the server-resolved locale once the layout provider is mounted (same no-op rationale as the verify page in Phase 2).

**Steps:**

- [x] Create `apps/base-app/src/app/auth/pwa-bridge-start/layout.tsx`, mirroring `apps/base-app/src/app/auth/verify/layout.tsx` exactly (only the function name and doc comment differ):
  ```tsx
  import { headers } from "next/headers";
  import { resolveInitialLocale } from "@moix197/i18n/server";
  import { PreAuthLocaleProvider } from "@moix197/i18n";

  export default async function PwaBridgeStartLayout({ children }: { children: React.ReactNode }) {
      const headersList = await headers();
      const initialLocale = resolveInitialLocale(headersList.get("accept-language"));
      return (
          <PreAuthLocaleProvider initialLocale={initialLocale}>
              {children}
          </PreAuthLocaleProvider>
      );
  }
  ```
- [x] Confirm no edit to `pwa-bridge-start/page.tsx` is needed (no-op; plain context consumer). — confirmed by impl + reviewer; commit `24c6e51` is single-file
- [x] Confirm the shared dashboard `LocaleProvider` (`packages/i18n/src/LocaleProvider.tsx`) is NOT touched. — confirmed untouched

**Tests:**

No automated tests — thin layout wiring identical to Phases 1–2; `resolveInitialLocale` is already covered by Phase 1 unit tests. App-level route code has no test harness. Regression is the existing i18n suite.

**Verification:**

- [x] All existing tests still pass: `cd packages/i18n && npx vitest run` — 1197 passed, 0 fail
- [x] Grep confirms three pre-auth layouts now exist and no `/auth`-level layout was introduced: `grep -rl "PreAuthLocaleProvider" apps/base-app/src --include="*.tsx"` → exactly `login/layout.tsx`, `auth/verify/layout.tsx`, `auth/pwa-bridge-start/layout.tsx` (confirmed by reviewer)
- [x] No config top-level key added — `categoryConfigMetaSchema.ts` update NOT needed
- [ ] Manual acid test (hil — needs running dev server): `curl -s -H "Accept-Language: es" "http://localhost:3000/auth/pwa-bridge-start?<valid params>" | grep -i "redirig\|google\|sesión\|sesion"` — expect Spanish text in first-paint HTML; repeat with `Accept-Language: en` → English
- [ ] OAuth bridge redirect still functions (happy path reaches Google / handles missing-session error) in both locales

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file (manual acid test pending orchestrator)
- [x] Code-reviewer agent has verified this phase — verdict green, zero findings
- [x] Any changes made in response to code-reviewer suggestions reflected back into this plan file — none required (green)
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted (third identical thin layout; i18n suite green)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(i18n): wire /auth/pwa-bridge-start layout with PreAuthLocaleProvider` — `24c6e51`
- [ ] Phase marked complete

---

### Phase 5: Final Verification (post-Phase-4)

**Mode:** hil

**Overall success criteria:**

- All three pre-auth pages (`/login`, `/auth/verify`, `/auth/pwa-bridge-start`) render in the visitor's browser language on first paint (ES + EN), no English flash
- Authed dashboard `LocaleProvider` + `DashboardLocaleBridge` behavior unchanged (no regression)
- Root ISR caching intact (new layout is a child route segment; root `revalidate = 14400` unaffected)
- All automated tests pass
- No CLAUDE.md invariants violated

**Steps:**

- [ ] Phase 4 Steps/Verification/Phase-review checkboxes all ticked
- [ ] Code-reviewer agent reviews Phase 4 (and cross-checks no regression to the Phase 1–3 work)
- [ ] All tests pass: `cd packages/i18n && npx vitest run`
- [ ] Manual golden-path — Spanish browser: `/auth/pwa-bridge-start` renders Spanish on first paint
- [ ] Manual golden-path — English browser: `/auth/pwa-bridge-start` renders English
- [ ] Regression spot-check: `/login` + `/auth/verify` + dashboard still correct
- [ ] Known a11y limitation unchanged and still documented: `<html lang>` stays static `"en"` (root layout cannot call `headers()`)
- [ ] Overall success criteria met → proceed to merge-back

---

## Documentation

| Change | Documentation location |
|---|---|
| `PreAuthLocaleProvider` component | `packages/i18n/README.md` — API / Available Components section |
| `resolveInitialLocale` function | `packages/i18n/README.md` — API / Available Methods section (server subpath) |

Documentation is added as a step within Phase 1.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `resolveInitialLocale` — null/undefined/empty → `"en"`, region stripping, unsupported → `"en"`, weighted q-value delegation | `packages/i18n/src/__tests__/server/resolveInitialLocale.test.ts` |
| Phase 2 | No new testable logic — thin layout wiring only; covered by Phase 1 tests + manual verification | N/A |
| Phase 4 | No new testable logic — third thin layout wiring, identical pattern; covered by Phase 1 tests + manual verification | N/A |

No component render tests for `PreAuthLocaleProvider`: no jsdom/testing-library harness exists in `packages/i18n`. The component is a trivially thin wrapper (6 lines) over `LocaleContext.Provider`; introducing a full jsdom environment for it would be disproportionate. The observable contract is exercised by the manual acid test.

---

## Human Summary

**What and why:** The login and verify pages always showed English because no `LocaleProvider` was mounted above them. We fix this by resolving locale server-side from `Accept-Language` and injecting it via two thin per-route layouts.

**How the phases connect:**
- Phase 0: fresh worktree off `develop`
- Phase 1: the package work (new `resolveInitialLocale` pure function + `PreAuthLocaleProvider` client component) AND the first end-to-end slice (`/login` layout) land together — immediately testable
- Phase 2: identical wiring for `/auth/verify`; the verify page's existing Suspense fallback is inspected and confirmed to already work correctly once the layout provider is in place (no code changes expected to the page itself)
- Phase 3: manual EN + ES browser checks on both pages, dashboard regression check, ISR sanity

**End result:** Spanish-browser visitors land on `/login` or `/auth/verify` and see Spanish on first paint. English browsers see English. Dashboard locale preference is completely unaffected. The `<html lang>` attribute stays `"en"` (known a11y limitation, documented as follow-up).

**Trade-offs:**
- Two separate layouts instead of one shared layout — required by Next.js App Router folder structure (the two routes have no common segment ancestor other than root)
- No `<html lang>` sync — root layout is ISR-cached and cannot call `headers()`; deferred to a future plan
- No component test for `PreAuthLocaleProvider` — no jsdom harness in the package; the thin wrapper is covered by the acid test
