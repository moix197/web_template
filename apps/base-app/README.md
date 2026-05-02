# base-app

The Next.js application that serves the Timioo dashboard and public landing.

## PWA / Installable App

`base-app` is installable as a standalone PWA — users can "Add to Home Screen" on iOS/Android or hit the browser's install icon on desktop Chrome/Edge and launch the app without a URL bar. **There is no service worker and no offline support** — the app always runs online.

### Overview

| Piece | Where | Purpose |
|---|---|---|
| Web app manifest | `src/app/manifest.ts` | Next.js `MetadataRoute.Manifest`; defines name, icons, `display: "standalone"`, theme/background colors, `id: "/"` |
| Icons | `public/icons/` | `icon-192.png`, `icon-192-maskable.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png` (180×180, opaque) |
| Favicon | `public/favicon.ico` | Multi-res 16/32/48 |
| Viewport + theme-color | `src/app/layout.tsx` | Next.js `viewport` export (replaces any manual `<meta viewport>`) |
| iOS-specific meta tags | `src/data/general.ts` under `metaData.other` | `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title` — iOS ignores most of the manifest, so these are required for standalone launch on iPhone/iPad |
| Apple touch icon | `src/data/general.ts` under `metaData.icons.apple` | Next.js emits `<link rel="apple-touch-icon">` automatically — do not hardcode the tag in JSX |
| Install UX | `src/components/PwaInstallBanner.tsx` + `src/hooks/usePwaInstallPrompt.ts` | Dismissible in-app banner with per-tenant dismissal. Chrome/Edge: triggers native install prompt. iOS: renders a "tap Share → Add to Home Screen" hint. |

### Regenerating icons

The current icons are a placeholder (teal `#1EE5C2` square with a white "T" monogram). Source SVG is at `public/icons/source.svg`. To regenerate after swapping in a real logo:

```bash
npx pwa-asset-generator apps/base-app/public/icons/source.svg apps/base-app/public/icons/ \
  --icon-only \
  --background "#1EE5C2"
```

Rename the generated files to match the names in `src/app/manifest.ts`, and keep `apple-touch-icon.png` opaque (iOS renders transparency as black). Verify maskable variants at [maskable.app](https://maskable.app) — content must stay inside the inner 80% safe zone.

### Known limitation — shared origin, one install identity

Tenants are path-based (`/dashboard/[tenantSlug]/...`) on a single origin. The manifest has `scope: "/"` and the OS-level app name is always "Timioo" regardless of which tenant the user installed from. Per-tenant branded installs (different home-screen name/icon per tenant) would require subdomains and are out of scope.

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
