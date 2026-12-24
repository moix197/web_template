# base-app

The Next.js application that serves the dashboard and public landing.

## PWA / Installable App

`base-app` is installable as a standalone PWA — users can "Add to Home Screen" on iOS/Android or hit the browser's install icon on desktop Chrome/Edge and launch the app without a URL bar. **There is no service worker and no offline support** — the app always runs online.

### Overview

| Piece | Where | Purpose |
|---|---|---|
| Web app manifest | `src/app/manifest.ts` | Next.js `MetadataRoute.Manifest`; defines icons, `display: "standalone"`, `id: "/"`; name and colours come from `packages/product/brand.ts` |
| Icons | `public/product/icons/` (served at `/icons/`) | `icon-192.png`, `icon-192-maskable.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png` (180×180, opaque) |
| Favicon | `public/product/favicon.ico` (served at `/favicon.ico`) | Multi-res 16/32/48 |
| Viewport + theme-color | `src/app/layout.tsx` | Next.js `viewport` export (replaces any manual `<meta viewport>`) |
| iOS-specific meta tags | `src/app/layout.tsx` under `metadata.other` | `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title` — iOS ignores most of the manifest, so these are required for standalone launch on iPhone/iPad |
| Apple touch icon | `src/app/layout.tsx` under `metadata.icons.apple` | Next.js emits `<link rel="apple-touch-icon">` automatically — do not hardcode the tag in JSX |
| Install UX | `src/components/PwaInstallBanner.tsx` + `src/hooks/usePwaInstallPrompt.ts` | Dismissible in-app banner with per-tenant dismissal. Chrome/Edge: triggers native install prompt. iOS: renders a "tap Share → Add to Home Screen" hint. |

### Regenerating icons

The current icons are a placeholder (teal `#1EE5C2` square with a white "T" monogram). Source SVG is at `public/product/icons/source.svg`. To regenerate after swapping in a real logo:

```bash
npx pwa-asset-generator apps/base-app/public/product/icons/source.svg apps/base-app/public/product/icons/ \
  --icon-only \
  --background "#1EE5C2"
```

Rename the generated files to match the names in `src/app/manifest.ts`, and keep `apple-touch-icon.png` opaque (iOS renders transparency as black). Verify maskable variants at [maskable.app](https://maskable.app) — content must stay inside the inner 80% safe zone.

### Known limitation — shared origin, one install identity

Tenants are path-based (`/dashboard/[tenantSlug]/...`) on a single origin. The manifest has `scope: "/"` and the OS-level app name is always the name in `packages/product/brand.ts`, regardless of which tenant the user installed from. Per-tenant branded installs (different home-screen name/icon per tenant) would require subdomains and are out of scope.

iOS pins the launch URL at install time — a user who installs while on `/dashboard/acme/calendar` will relaunch to that URL. If the session expired, they'll hit the login screen; this is standard behavior.

### Install flow summary

- **Desktop Chrome/Edge**: Address-bar install icon → click → OS dialog. Alternatively, the in-app banner's "Install" button fires the same prompt via captured `beforeinstallprompt`.
- **Android Chrome**: "Install app" appears in the browser menu. Banner works too.
- **iOS Safari 15+ (iPhone + iPad)**: No native install API. The banner shows the iOS hint; the user must tap Share → Add to Home Screen manually. iPadOS 13+ reports as Mac by default — the hook disambiguates via `navigator.maxTouchPoints`.
- **Already installed**: Banner is suppressed via `matchMedia("(display-mode: standalone)")`.
- **Dismissed**: Banner is hidden; dismissal is persisted in `localStorage` under `pwa_install_dismissed:<tenantSlug>`, so dismissing on one tenant does not silence others. `localStorage` access is wrapped in `try/catch` to survive Safari private mode and sandboxed iframes.

## Data endpoints — reserved query params

`/api/getData` and `/api/getAssignedItems` recognize a small set of reserved tokens inside the JSON-encoded `filters` query param. These are extracted by `parseFiltersAndSort` (`@moix197/helpers`), stripped from the Mongo `filterQuery`, and applied to the read.

| Token | Meaning | Coercion |
|---|---|---|
| `_sort` / `_order` | Sort field + direction (`asc` / `desc`) | string |
| `_dateFilter` | Date-range clause merged via `$and` on the configured field | object |
| `_fieldTypes` | Per-field type hints used during filter coercion | object |
| `_limit` | Max documents returned (forwarded to `getDataFromDb` as `.limit(N)`) | `parseInt`; `NaN` / `<= 0` → ignored |
| `_offset` | Documents skipped (forwarded to `getDataFromDb` as `.skip(N)`) | `parseInt`; `NaN` / `< 0` → ignored; `0` is a valid first-page marker |

`_limit` and `_offset` never reach Mongo as filter fields; they only ride through to the DB pagination chain. `tenantId` scoping is unaffected — it is applied separately by each route. Categories that do not opt into pagination (no `itemsTable.pageSize` in their config) simply never send the tokens, and behavior is identical to today.

## Dashboard category page — URL state via `useUrlState`

Category pages (`src/app/dashboard/[tenantSlug]/[category]/page.tsx`) manage all six URL-derived params — `filters`, `_sort`, `_order`, `dateFilter`, `view`, and `_offset` — through a single `useUrlState` call from `@moix197/dashboard`. `useSearchParams()` is the single source of truth; there is no local React state mirroring URL-derived values.

```typescript
const url = useUrlState({
    filters:    { kind: "record",   reserved: [...], resetOnChange: ["_offset"], debounce: 500, localStorage: {...} },
    _sort:      { kind: "string",   default: "",      resetOnChange: ["_offset"], localStorage: {...} },
    _order:     { kind: "enum",     values: ["asc","desc"], default: "asc", resetOnChange: ["_offset"], localStorage: {...} },
    dateFilter: { kind: "enum",     values: ["all","upcoming","past"], default: "all", localStorage: {...} },
    view:       { kind: "string",   default: "all",   localStorage: {...} },
    _offset:    { kind: "int",      default: 0, min: 0 },
});
```

All URL writes flow through `url.set`, `url.setFilter`, `url.clearFilters`, or `url.applyBulk`. No `router.replace` calls live directly in the component body.

### URL state management

- **`url.values.filters`** — applied filters, passed as the `filters` prop to `DataFilter`. `DataFilter` uses a local draft buffer (`useDeferredCommit`) so typing does not update the URL. Clicking **Search** or pressing Enter commits the draft via `onApply={(f) => url.applyBulk({ filters: f })}`, which issues one atomic `router.replace` with `_offset=0` cascaded.
- **`url.values._sort` / `url.values._order`** — sort state. The `TableHover` sort callback calls `url.applyBulk({ _sort: field, _order: order })` for a single atomic `router.replace`.
- **`url.values.dateFilter`** — date-range quick-toggle. `handleDateFilterChange` calls `url.set("dateFilter", value)`.
- **`url.values.view`** — view toggle ("all" / "assigned"). `handleViewChange` calls `url.set("view", view)`.
- **`url.values._offset`** — current page offset. Prev/Next handlers call `url.set("_offset", ...)`.
- **`url.hasAnyManagedParam`** — gates default-preset auto-load. If ANY managed param is present in the URL (including `_offset`, `view`, `sort`, etc.), the preset is skipped, preventing deep-link rewrites.

### URL-driven pagination

Prev / Next controls render when the category opts in via `itemsTable.pageSize`. Pagination state lives in the URL as `_offset` — refresh, deep-linking, and browser back/forward all "just work" with no client-side cache.

Set `itemsTable.pageSize: <N>` on the category config. `N` is the number of records fetched per request (suggested starting value: `25`). Categories without `pageSize` do not render the controls and continue to load the full collection.

- **`currentOffset`** is `url.values._offset` — derived per render from `useSearchParams()` via `useUrlState`. Garbage input coerces to `0`.
- **`filtersWithSorting`** injects `_limit` / `_offset` only when `pageSize` is configured.
- **Single-page categories hide both controls.** Gated on `showPagerControls` from `@moix197/helpers`.
- **Prev** is disabled at offset `0` and uses `previousOffset(currentOffset, pageSize)` from `@moix197/helpers`.
- **Next** is disabled when response length is `< pageSize` (short page = last page; no `countDocuments` per request).
- **Reset discipline**: `resetOnChange: ["_offset"]` in the `useUrlState` spec ensures filter, sort, order, and dateFilter changes automatically reset `_offset` to `0` in the same `router.replace` call.
- **Empty-response snap-back**: when the response is empty and `currentOffset > 0`, a `useEffect` calls `url.set("_offset", previousOffset(currentOffset, pageSize))`.

### Strict Mode deep-link preservation

The original bug — `?_offset=10` being rewritten to `?_offset=0` on mount under React 18 Strict Mode — is fixed by this architecture. `useUrlState`'s localStorage hydration effect checks `hasAnyManagedParam` using `window.location.search` at mount time (not the React-rendered `searchParams`), and is idempotent across Strict Mode's double-mount cycle. No ref-based first-render guard is needed.

### localStorage persistence

Each spec entry with a `localStorage` config is read on mount (if the URL is empty) for hydration, and written back on every successful URL write. Keys are per-tenant and per-category, derived from constants at the top of the component. The old `sortingStorageKey` (a JSON `{field,order}` blob) is replaced by two separate keys: `sortFieldStorageKey` and `sortOrderStorageKey`.

### `initialLimit` is orthogonal

`itemsTable.initialLimit` is `TableHover`'s **client-side** slice (the existing "Show All" behavior on `videography_projects`, etc.). It is unrelated to URL-driven pagination — `pageSize` is server-side, `initialLimit` is client-side, and they are independent. Do not conflate them.

### Pagination pilot — enabled categories

URL-driven pagination is opt-in. The categories below are the current pilot (set via `itemsTable.pageSize`):

| Category | Mongo model | `pageSize` | Notes |
|---|---|---|---|
| `videography_projects` | `Project` (`projects`) | `10` | Carries `initialLimit: 15` alongside `pageSize: 10`. The two are orthogonal: `initialLimit` is `TableHover`'s client-side slice; `pageSize` drives the server round-trip. Both can coexist. |
| `wedding_videography_tasks` | `Task` (`tasks`) | `10` | No `initialLimit`. Pure server pagination. |

Both pilot models pass the index-check gate: every realistic dashboard query filters by `tenantId`, and both models have multiple compound indexes leading with `tenantId` (`Project`: 7 compound indexes; `Task`: 12 compound indexes plus a field-level `tenantId` index). Neither config sets an explicit `itemsTable.sort`, so `parseFiltersAndSort` returns `sortObject: {}` when `_sort` is absent — Mongo resolves that against any of the available `tenantId`-prefixed compound indexes, so paginated reads will not full-scan.

Categories outside this list continue to load the full tenant-scoped collection on every render, exactly as they did before this feature shipped. Add a new category to the pilot by setting `itemsTable.pageSize: <N>` in its config, after first confirming via `mcp__timioo__get_schema` that its Mongo model has a compound index leading with `tenantId`.

> **Adding `itemsTable.sort` to a pilot category requires re-running the index-check against the new sort field.** The current pilot reasoning relies on `parseFiltersAndSort` returning `sortObject: {}` when `_sort` is absent, which lets Mongo's planner pick any usable `tenantId`-prefixed compound index. Once a category opts in to a specific sort field, the planner is constrained to indexes that cover `{ tenantId, <sortField> }` — confirm one exists before merging.

## Config Flags

### `allowCreateInBulk`

| Property | Value |
|---|---|
| Type | `boolean` (optional) |
| Default | `undefined` (disabled) |

When set to `true` on a category config, enables bulk creation for that category:

- The "New" button on the category listing page becomes a dropdown with a "Bulk create" option
- The `/dashboard/[tenantSlug]/[category]/bulk-create` page is accessible for that category
- The `/api/bulkCreate` endpoint accepts requests for that category (rejects with an error otherwise)

Items are validated and created sequentially through the same lifecycle pipeline as single-item create (RBAC, validation, `beforeNew`/`afterNew` hooks, access mirroring, realtime broadcast). A maximum of 100 items per request is enforced.

```ts
// In any category config:
allowCreateInBulk: true,
```

---

## Industry features

Per-industry feature flags gate API routes (`featureGateMiddleware` in `src/lib/customApiHandler.ts`) and drop feature categories from `getConfigByCategory`. Route map, helpers (`getIndustryFeatures`, `industryHasFeature`, `deploymentHasFeature`, `billingMode`, `assertIndustryFeature`, `filterConfigsByFeatures`) and rules: `src/lib/industryFeatures.ts` and the root README "Industry features" section. A new `app/api` route folder needs a `ROUTE_FEATURES` entry (`featureRouteInventory.test.ts`).

---

## Env validation

`src/config/env/` is a hand-written, dependency-free env schema. `register()` in `src/instrumentation.ts` calls `runEnvCheck()` first (never during `next build`). It logs one report of names and reasons (never values).

- `ENV_CHECK=strict|warn|off`. Default `strict` when `NODE_ENV=production`, else `warn`. `strict` throws once with the full list only when an ERROR exists; `warn` only logs; `off` skips.
- Rollout rule: a rule may be an ERROR only if the variable's absence already breaks startup or sign-in today (Mongo URI, `DB_NAME`, session secret, no mail transport and no Google sign-in, malformed system ids). Everything else warns.
- `npm run env:check` (from `apps/base-app`) prints the same report and exits 1 on errors. `NODE_ENV=production` decides which issues are errors.
- Layout: `schema.ts` (`validateEnv`, `envRules`, `getEnvMode`), `ruleKit.ts` (types and helpers, re-exported by `schema.ts`), `report.ts` (`formatEnvReport`, `runEnvCheck`), `rules/` (rule sets), `flags.ts` (see below).
- The app's own rules are `envRules` in `packages/product/server.ts` (`rules/product.ts` turns them into checks that run after core's; they cannot switch one off). For a core rule: create `rules/<name>.ts` exporting rules built with `defineEnvRule`; add them to `envRules` in `schema.ts`. Use `prodError` (alias `errorIfBreaksToday`) only for conditions that already break startup or sign-in today. Never put a value in a message.
- `flags.ts`: `SYSTEM_IDS_REQUIRED` (owned by `first-boot-setup`, now `false`) and `DERIVED_SECRETS_AVAILABLE` (owned by `app-secret`, now `true`). Rules read them through `EnvContext.flags`.

---

## API / Available Methods & Components

### Hooks

- `usePwaInstallPrompt(tenantSlug?: string)` — `src/hooks/usePwaInstallPrompt.ts`. Returns:
  - `canInstall: boolean` — true when a captured `beforeinstallprompt` is available (Chrome/Edge/Android)
  - `isIos: boolean` — UA-based detection, with iPadOS-as-Mac fallback via `navigator.maxTouchPoints`
  - `isStandalone: boolean` — true when running in standalone display mode
  - `dismissed: boolean` — true when the user has dismissed the banner for the current `tenantSlug`
  - `triggerInstall(): Promise<"accepted" | "dismissed" | "unavailable">` — fires the captured native prompt; always clears the captured event afterwards
  - `dismiss(): void` — persists dismissal under `pwa_install_dismissed:<tenantSlug>` and hides the banner

### Components

- `PwaInstallBanner` — `src/components/PwaInstallBanner.tsx`. Client component. Renders nothing when the app is already standalone, already dismissed, or when there is neither an install prompt to fire nor an iOS user to hint. Reads `tenantSlug` from `useParams()` so dismissal is scoped per tenant. Uses `AlertBanner` + `SolidButton` from `@moix197/base-ui` and `useNotificationActions` from `@moix197/notifications` for install-result toasts.

Mount once per tenant context (currently in `src/app/dashboard/[tenantSlug]/layout.tsx`). Do not mount on the public landing.
