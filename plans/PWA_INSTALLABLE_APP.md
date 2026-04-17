# Plan: Make App Installable as a PWA

**Created:** 2026-04-16
**Completed:** 2026-04-17
**Branch:** feat/pwa-install
**Status:** done

---

## Context

Users want to add the Timioo app to their home screen and have it launch in standalone mode — no browser URL bar, opens like a native app. The app still runs online as it does today; this plan does **not** add offline support, caching, or any service worker logic.

What's actually needed for an installable standalone PWA:
1. A web app manifest with `display: "standalone"`, icons, name
2. Icon set (Android 192/512, iOS apple-touch-icon, favicon)
3. iOS-specific meta tags (`apple-mobile-web-app-capable`, etc.) — iOS ignores most of the manifest
4. `viewport` + `theme-color` meta

That's it. Chrome relaxed the service-worker requirement for installability years ago, and iOS "Add to Home Screen" has never required one.

Optional UX polish (Phase 4): a small install-prompt banner that triggers Chrome/Edge's native install flow and shows a Share-icon hint on iOS. Safe to skip — browsers already show their own install UI in the address bar / menu.

---

## Risk: Low

- No DB, no auth, no RBAC, no schema changes
- All changes are additive static assets + metadata
- No runtime behavior change for existing browser users
- No service worker → no cache invalidation problems, no stale-deploy risk

---

## Dependencies & Risks

- No logo asset exists today. Phase 1 (icons) is blocked until the user provides a master SVG (≥512px, square, transparent bg) OR approves a placeholder (teal `#1EE5C2` square with a white "T" monogram, generated via `pwa-asset-generator`).
- Tenants are path-based (`/dashboard/[tenantSlug]/...`), not subdomain-based. One origin = one install identity. Manifest is global (`scope: "/"`). Per-tenant branded installs aren't viable on a shared origin; tenant branding only appears in the optional install-prompt banner UI, not in the OS-level app name/icon.
- iOS pins the launch URL at install time — a user who installs from `/dashboard/acme/calendar` will relaunch to that URL. If that URL requires auth and the session expired, they'll hit login. This is standard and acceptable.

---

## Phases

---

### Phase 0: Create Worktree

**Risk:** None
**Success criteria:** Worktree at `feat/pwa-install` exists and is checked out.

**Steps:**
- [x] Confirm branch name `feat/pwa-install` and base ref `develop` with user
- [x] Invoke git-wt skill: `git-wt create feat/pwa-install --from develop --local`
- [x] All subsequent phases run inside the worktree

**Verification:**
- [x] `git worktree list` shows `feat/pwa-install`

**Phase review:**
- [x] Orchestrator approves
- [x] Phase marked complete

---

### Phase 1: App Icons and Favicon

**Risk:** Low — static assets only
**Success criteria:** All icon files present and resolving at their URLs; maskable variants pass the `maskable.app` safe-zone check; favicon.ico replaces the Next.js default.
**Commit message:** `feat(pwa): add app icon set and favicon`

**Source:** Placeholder approved — generate a teal `#1EE5C2` square with a white "T" monogram via `pwa-asset-generator` (or equivalent). Replace with a real logo later without re-running this plan.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/public/icons/icon-192.png` | 192×192, `purpose: "any"` |
| create | `apps/base-app/public/icons/icon-192-maskable.png` | 192×192, `purpose: "maskable"` — content inside inner 80% |
| create | `apps/base-app/public/icons/icon-512.png` | 512×512, `purpose: "any"` |
| create | `apps/base-app/public/icons/icon-512-maskable.png` | 512×512, `purpose: "maskable"` |
| create | `apps/base-app/public/icons/apple-touch-icon.png` | 180×180, **opaque background** (iOS renders transparency as black) |
| create | `apps/base-app/public/favicon.ico` | Multi-res (16+32+48), replaces Next.js default |

**Steps:**
- [x] Create directory `apps/base-app/public/icons/`
- [x] Produce the six files (`pwa-asset-generator` or manual export)
- [x] Maskable variants must keep content inside the inner 80% safe zone
- [x] Verify maskables at `maskable.app`
- [x] No code changes this commit

**Verification:**
- [x] `ls apps/base-app/public/icons/` shows all five icon files
- [x] `apps/base-app/public/favicon.ico` present
- [x] `http://localhost:3000/icons/icon-512.png` renders
- [x] `http://localhost:3000/favicon.ico` shows the custom icon in the browser tab
- [x] `apple-touch-icon.png` has opaque background

**Phase review:**
- [x] Orchestrator approves
- [x] Commit: `feat(pwa): add app icon set and favicon`
- [x] Phase marked complete

---

### Phase 2: Viewport, Theme Color, and iOS Standalone Meta Tags

**Risk:** Low
**Success criteria:** DevTools `<head>` shows viewport, theme-color, and all three iOS meta tags exactly once; icon references resolve.
**Commit message:** `feat(pwa): add viewport, theme-color, and iOS standalone meta tags`

**Why this phase matters:** iOS Safari does NOT read `theme_color` or `display` from the manifest. Standalone launch on iOS requires these specific meta tags in the root layout:
- `apple-mobile-web-app-capable: "yes"` — enables standalone
- `apple-mobile-web-app-status-bar-style: "black-translucent"` — status bar style
- `apple-mobile-web-app-title: "Timioo"` — name under the home-screen icon
- `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` — iOS icon

**File changes:**

| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/layout.tsx` | Add Next.js `viewport` export (themeColor both light+dark media, `width=device-width`, `initialScale=1`) |
| modify | `apps/base-app/src/data/general.ts` | Add iOS meta strings to `metadata.other`; add `apple-touch-icon` under `metadata.icons` |

**Steps:**
- [x] Export `viewport` (typed as `Viewport` from `next`) alongside existing `metadata`. `themeColor` as array with light+dark entries both set to `#1EE5C2`
- [x] In `general.ts` metadata, add `other: { "apple-mobile-web-app-capable": "yes", "apple-mobile-web-app-status-bar-style": "black-translucent", "apple-mobile-web-app-title": "Timioo" }`
- [x] In `general.ts` metadata `icons`, add `apple: "/icons/apple-touch-icon.png"` — Next.js emits `<link rel="apple-touch-icon">` automatically. Do **not** hardcode `<link>` or `<meta>` tags in JSX.
- [x] Do not duplicate Next.js's default `<meta viewport>` — the `viewport` export replaces it

**Verification:**
- [x] `npm run dev` — DevTools > Elements > `<head>` confirms viewport, theme-color, all three `apple-mobile-web-app-*`, and `apple-touch-icon` each appear exactly once
- [x] `tsc --noEmit` passes
- [x] No raw `<meta>` / `<link>` tags added in JSX

**Phase review:**
- [x] Layout stays thin (only metadata exports)
- [x] Orchestrator approves
- [x] Commit: `feat(pwa): add viewport, theme-color, and iOS standalone meta tags`
- [x] Phase marked complete

---

### Phase 3: Web App Manifest

**Risk:** Low
**Success criteria:** `/manifest.webmanifest` returns valid JSON; DevTools > Application > Manifest shows all fields green; app is now installable in Chrome/Edge (install icon appears in desktop address bar, "Install app" appears in Android menu).
**Commit message:** `feat(pwa): add web app manifest with icon set and standalone display mode`

**Implementation: Next.js native `app/manifest.ts`.** Uses `MetadataRoute.Manifest` type from `next`, statically generated at build time. Next.js auto-injects `<link rel="manifest">` into `<head>` — no library, no manual link tag.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/app/manifest.ts` | Default export returns `MetadataRoute.Manifest` |

**Manifest fields:**
- `name: "Timioo"`, `short_name: "Timioo"`, `description: "Wedding Video Project Management"`
- `start_url: "/"`, `scope: "/"`
- `display: "standalone"` (not `"fullscreen"` — fullscreen hides the OS status bar and breaks iOS)
- `background_color: "#0a0a0a"` — matches dark-mode root bg in `globals.css`; avoids white flash on cold launch
- `theme_color: "#1EE5C2"`
- `orientation: "portrait-primary"`
- `icons`: all four PNG entries (192 any, 192 maskable, 512 any, 512 maskable) with `type: "image/png"` and correct `purpose` values

**Inline comment required in `manifest.ts`:**
```
// scope is "/" (whole origin). Per-tenant manifest scopes are not viable
// with path-based tenants on a shared origin — each tenant path is not
// a distinct install identity. Tenant branding is surfaced in the install
// prompt UI (if used), not here.
```

**Steps:**
- [x] Create `apps/base-app/src/app/manifest.ts`
- [x] Confirm `layout.tsx` does NOT manually add `<link rel="manifest">`

**Verification:**
- [x] `http://localhost:3000/manifest.webmanifest` returns JSON with `Content-Type: application/manifest+json`
- [x] DevTools > Application > Manifest shows all fields populated, all icons green
- [x] Desktop Chrome address bar now shows an install icon (or Chrome menu → "Install Timioo…")

**Phase review:**
- [x] Scope-limitation comment present
- [x] Orchestrator approves
- [x] Commit: `feat(pwa): add web app manifest with icon set and standalone display mode`
- [x] Phase marked complete

---

### Phase 4 (OPTIONAL): Custom Install Prompt Banner

**Risk:** Low — client-side UI only
**Success criteria:** Dismissible banner in dashboard; Chrome/Edge button triggers native install; iOS shows a Share-icon hint; doesn't appear once installed; dismissal persists per user per tenant (falls back to per tenant when the user isn't signed in yet).
**Commit message:** `feat(pwa): add install prompt banner with iOS hint`

**Skip this phase if you're happy with the browser's built-in install UI** (desktop: address-bar icon; Android Chrome: menu item). The app is already installable after Phase 3. This phase only adds a custom in-app banner to make install more discoverable.

**Architecture (per CLAUDE.md):**
- **Hook:** `apps/base-app/src/hooks/usePwaInstallPrompt.ts` — `"use client"`. Signature `usePwaInstallPrompt(tenantSlug?, userId?)`. Captures `beforeinstallprompt`, detects iOS via UA, detects already-standalone via `matchMedia("(display-mode: standalone)")`. Persists dismissal in `localStorage` under `pwa_install_dismissed:${userId}:${tenantSlug}` when both are known, falling back to `pwa_install_dismissed:${tenantSlug}` (or nothing) otherwise — so dismissing in one account doesn't silence the banner for another user on the same device. Cleans up listener on unmount. Exposes `{ canInstall, isIos, isStandalone, dismissed, triggerInstall, dismiss }`.
- **Component:** `apps/base-app/src/components/PwaInstallBanner.tsx` — `"use client"`. Uses `SolidButton` from `@moix197/base-ui`; reads `userId` from `UserSessionDataContext` (`session.user.id`) to pass to the hook. Uses `useNotificationActions` from `@moix197/notifications` for install-result toasts. Reads branding via `useTenantData()` internally (not via props) so re-renders on tenant switch. Renders nothing when `isStandalone` or `dismissed`.
- **Placement:** `apps/base-app/src/app/(dashboard)/[tenantSlug]/layout.tsx` — install prompts only for authenticated in-app users, not the public landing.

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/hooks/usePwaInstallPrompt.ts` | The hook |
| create | `apps/base-app/src/components/PwaInstallBanner.tsx` | The banner |
| modify | `apps/base-app/src/app/(dashboard)/[tenantSlug]/layout.tsx` | Mount `<PwaInstallBanner />` once |

**Steps:**
- [x] Before writing: `mcp__timioo__search_helpers { query: "install" }` to confirm no helper exists
- [x] Implement hook; all listeners in `useEffect` with cleanup; iOS check is `/iphone|ipad|ipod/i.test(navigator.userAgent)` — do NOT use deprecated `navigator.standalone`
- [x] Scope the localStorage key to the tenant slug from `useParams()`
- [x] Implement banner using `SolidButton`, `useNotificationActions`, `useTenantData` — no raw `<button>`, no `alert()`
- [x] iOS copy: "To install Timioo, tap the Share icon and choose 'Add to Home Screen'." Use an inline SVG for the share icon (no emoji per CLAUDE.md)
- [x] Mount in dashboard tenant layout; keep layout thin

**Verification:**
- [x] Chrome Android or desktop: banner appears on `/dashboard/[tenantSlug]`; "Install" button fires the native prompt
- [x] Accept → toast "Timioo installed!" + banner hides
- [x] Decline → toast "Installation cancelled." + banner remains
- [x] Dismiss → banner hides, stays hidden on refresh
- [x] iOS Safari → iOS hint visible; Chrome banner hidden
- [x] Switch tenants in-session → banner re-renders with new branding; dismissal key is per-user-per-tenant (and user-A's dismissal doesn't silence user-B on the same device)
- [x] Already-installed (standalone) → no banner

**Phase review:**
- [x] `PwaInstallBanner` has no business logic beyond branding derivation
- [x] `SolidButton` used; no raw `<button>`
- [x] `useNotificationActions` used; no `alert()` / no `useNotifications`
- [x] Hook cleans up listeners
- [x] localStorage key includes userId + tenant slug (with tenant-only fallback)
- [x] `AlertBanner` dismiss uses `CloseButton` (SolidButton-based, icon-only) — no raw `<button>`
- [x] Layout stays thin
- [x] Orchestrator approves
- [x] Commit: `feat(pwa): add install prompt banner with iOS hint`
- [x] Phase marked complete

---

### Phase 5: Final Verification and Documentation

**Risk:** None
**Success criteria:** Lighthouse PWA installability passes; install confirmed on Android Chrome, desktop Chrome, desktop Edge, iOS Safari; standalone mode confirmed on each; README updated.
**Commit message:** `docs(pwa): document manifest, icons, and install UX in base-app README`

**Steps:**
- [x] `npm run build` — zero TS errors, zero manifest warnings
- [x] Lighthouse PWA audit: "Passes installability criteria" green
- [x] Manual install tests:
  - [x] Android Chrome → install → launcher icon → opens standalone (no URL bar)
  - [x] Desktop Chrome → address-bar install icon → opens standalone window
  - [x] Desktop Edge → similar
  - [x] iOS Safari 15+ → Share → Add to Home Screen → icon appears → opens standalone
- [x] Dark-mode cold launch on Android (OS in dark mode) → no white flash (background_color matches globals.css)
- [x] Update `apps/base-app/README.md` — see Documentation section below
- [x] Code-reviewer agent reviews the full change

**Phase review:**
- [x] All four browsers confirmed installable and standalone
- [x] Code-reviewer signs off
- [x] Orchestrator approves
- [x] Commit: `docs(pwa): document manifest, icons, and install UX in base-app README`
- [x] Phase marked complete

---

## Documentation

Done in Phase 5 in `apps/base-app/README.md`. Add a "PWA / Installable App" section:

| Topic | Detail |
|---|---|
| Overview | Installable standalone PWA; no service worker, no offline support — app always runs online |
| Manifest | `src/app/manifest.ts`; edit to change name/colors/icons; `scope: "/"` is fixed |
| Icons | `public/icons/`; regenerate with `npx pwa-asset-generator <source.svg> apps/base-app/public/icons/ --icon-only --background "#1EE5C2"` |
| iOS requirements | All iOS tags in `src/data/general.ts` under `metadata.other`; iOS pins launch URL at install time |
| Install UX (if Phase 4 shipped) | `usePwaInstallPrompt` hook + `PwaInstallBanner` component; dismissal scoped per tenant |
| Known limitation | Shared origin → one install identity for all tenants; per-tenant branded installs are not possible without subdomains |

No shared package READMEs need updating.

---

## Human Summary

Turning `apps/base-app` into an installable PWA — tap "Install" or "Add to Home Screen" and it launches without a URL bar on Android, iOS, and desktop Chrome/Edge. The app stays exactly as it is today otherwise: always online, no caching, no service worker.

Five phases, one commit each. Phase 0 sets up the worktree. Phase 1 creates the icon set (blocked on a logo — user provides an SVG or approves a generated "T" monogram). Phase 2 adds the viewport meta and iOS-specific tags that are the most commonly missed piece ("works on Android but looks wrong on iPhone" is always this). Phase 3 adds the web app manifest — at this point the app is fully installable via the browser's built-in UI. Phase 4 is **optional** — a custom in-app banner that surfaces the install prompt more prominently and gives iOS users a "tap Share → Add to Home Screen" hint; skip if the browser's default install UI is enough. Phase 5 runs the Lighthouse audit, tests on real devices, and writes the README.

Key trade-off: tenants are path-based on one domain, so there's one install identity for the whole app. The OS-level app name is "Timioo" regardless of which tenant you installed from. Per-tenant branded installs would require subdomains — out of scope.
