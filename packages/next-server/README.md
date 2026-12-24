# @moix197/next-server

Backend-only primitives for Next.js route handlers in the platform: the `apiHandler` response envelope, error sanitization helpers, and the unified middleware framework that powers cross-cutting concerns like auth, rate limiting, observability, usage limits, and audit logging.

This package is the home for server-side handler code. UI primitives (`Image`, `Link`, `next/navigation` re-exports) live in `@moix197/next-ui`.

> Do not import this package from client components. It contains server-only code (`AsyncLocalStorage`, `Request.clone()`, eventually Mongo, mailer, etc.).

## API / Available Methods & Components

### `apiHandler(handlers)`

Wraps Next.js route handlers with consistent JSON responses and error handling.

```typescript
import { apiHandler } from "@moix197/next-server";

export const POST = apiHandler({
  POST: async (req: Request) => {
    return { message: "Created", value: item };
  },
});
```

- Successful returns are wrapped in `{ err: false, ...result }`
- Thrown errors are caught, sanitized, and returned as `{ err: true, message: "..." }` with the appropriate HTTP status code (see `UserFacingError` and `resolveErrorStatus`)
- Unsupported HTTP methods return `405 Method Not Allowed`
- Raw errors are logged server-side via `console.error` for debugging

#### Returning a Response directly

If your handler returns a `Response` or `NextResponse`, `apiHandler` passes it through **unchanged** — the body, status code, and all headers (including `Set-Cookie`) are preserved. This is necessary whenever your handler needs to set custom response headers that must survive to the client.

```typescript
// Handler that sets a session cookie — headers are not stripped
const POST = apiHandler({
  POST: async (req) => {
    const sessionToken = await buildSessionJwt(req);
    const res = NextResponse.json({ ok: true });
    res.headers.set(
      "Set-Cookie",
      `authjs.session-token=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`
    );
    return res; // passed through as-is; Set-Cookie reaches the client
  },
});
```

Handlers that return a plain object continue to be wrapped in `{ err: false, ...result }` — there is no behavior change for existing routes. The precedent for this contract is in `requestId.ts`, which already uses `instanceof Response` to stamp `X-Request-Id` only when the handler builds the `Response` itself.

### `UserFacingError`

Error subclass that marks a message as safe to display to the user.

**Key variant (preferred — translatable):**

```typescript
import { UserFacingError } from "@moix197/next-server";

throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
throw new UserFacingError({ key: "errors.unexpectedError", statusCode: 500 });
throw new UserFacingError({ key: "errors.validationError", args: { field: "email" } });
```

The `key` is a dot-separated path into `uiStrings` (e.g. `"errors.itemIdRequired"`). `sanitizeDbError` translates it into the request locale at response time.

Modules that can end up in a client bundle (e.g. `@moix197/web_auth`'s `authMiddleware`, re-exported by its barrel) import it from the dependency-free subpath `@moix197/next-server/user-facing-error` (same class, so `instanceof` still matches): the package root pulls `node:async_hooks`.

**Legacy string variant (deprecated — English only):**

```typescript
throw new UserFacingError("Email is required");          // 400
throw new UserFacingError("Tenant not found", 404);      // 404
```

The legacy variant continues to work for the migration period. `sanitizeDbError` passes its message through unchanged (always English). New call sites must use the key variant.

Plain `Error` messages are NOT shown to the user — the user sees the translated `errors.unexpectedError` fallback.

### Public HTTP errors — `isPublicHttpError(error)`

Packages that must not import next-server at runtime (it pulls Node-only modules into client bundles) can throw an error shaped like `PublicHttpErrorLike`: `{ [PUBLIC_HTTP_ERROR_BRAND]: true, expose: true, statusCode: 400–599, message, code?, translationKey? }`. `resolveErrorStatus` returns its `statusCode`; `sanitizeDbError` returns the translated `translationKey` (else `message`) and echoes `code`, so the response is `{ err: true, message, code }`. The brand is required: third-party errors following the `http-errors` `expose` convention are treated as internal (500, generic message), so their messages never leak. `PUBLIC_HTTP_ERROR_BRAND` is `Symbol.for(PUBLIC_HTTP_ERROR_BRAND_KEY)` (`"@moix197/next-server/publicHttpError"`), a registry symbol that matches across bundles; client-reachable producers that cannot import this package use `Symbol.for` with the same key. Used by `@moix197/auth`'s `SessionRejectedError` (401, `code: "session_invalid"`) and `ForbiddenError` (403, `code: "forbidden"`, English message passed through, never signs out).

### `sanitizeDbError(error, locale)`

```typescript
import { sanitizeDbError } from "@moix197/next-server";

const result = sanitizeDbError(error, "es");
// → { err: true, message: "Se requiere el ID del elemento", statusCode: 400 }
```

Maps known DB error patterns to user-safe translated messages. The `locale` parameter is always passed explicitly (no ALS read inside this function). `apiHandler` calls `sanitizeDbError(error, getRequestLocale())` in its catch block.

| Error | `statusCode` | `errors.*` key used |
|---|---|---|
| `UserFacingError` with `.translationKey` | from error | the error's own key |
| `UserFacingError` legacy (`.message`) | from error | passthrough (not translated) |
| E11000 duplicate key | 409 | `errors.duplicateEntry` |
| Mongoose `ValidationError` | 400 | `errors.validationError` |
| Mongoose `CastError` | 400 | `errors.invalidId` |
| Connection error (ECONNREFUSED/ETIMEDOUT/topology) | 503 | `errors.connectionError` |
| Everything else | 500 | `errors.unexpectedError` |

### `refreshLocaleFromUserPreferences(userTenantId, tenantId, getDataFromDbFn, models)`

```typescript
import { refreshLocaleFromUserPreferences } from "@moix197/next-server";
import { runWithLocale } from "@moix197/i18n/server";
import { getDataFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";

// Called AFTER requireUserWithRole succeeds, inside a route handler:
const userLocale = await refreshLocaleFromUserPreferences(
    String(userTenant._id),
    String(userTenant.tenantId._id),
    getDataFromDb,
    basicModels,
);

if (userLocale) {
    return runWithLocale(userLocale, async () => {
        // rest of the route handler — any UserFacingError thrown here uses userLocale
    });
}
// else continue with the Accept-Language locale already in ALS
```

Opt-in helper. Reads the user's stored locale from `userPreferences` (`getDataFromDbFn` answers with a list; its first record is read) and **returns** it as a string (e.g. `"es"`), or `null` if no preference is found.

The helper itself has zero ALS side-effects — it only resolves and returns the value.

> **Note (superseded for app-level routes):** The code example above showing a manual `runWithLocale` wrap is the pre-wiring pattern. As of the `server-side-i18n-user-preferences-wiring` plan, `customApiHandler` in `apps/base-app` calls `refreshLocaleFromUserPreferences` automatically for every authenticated route (`ctx?.userTenantId && ctx?.tenantId` present) and applies the result via `setRequestLocale`. Per-route manual calls to `runWithLocale` are **no longer needed** for standard app routes. The manual pattern above is retained only for custom handlers that do not go through `customApiHandler`.

`apiHandler` never calls this — auth logic is always in the route handler via `requireUserWithRole`.

### Locale threading (`apiHandler`)

`apiHandler` threads locale through every request via `AsyncLocalStorage`:

1. Parses `Accept-Language` header → `parseAcceptLanguage(header)` → supported locale (`"en"` or `"es"`, default `"en"`).
2. Wraps the entire handler execution in `runWithLocale(locale, fn)`.
3. In the catch block, reads the current ALS locale via `getRequestLocale()` and passes it to `sanitizeDbError(error, locale)`.

Errors thrown by the middleware chain itself (auth, rate limit, body cap), before `apiHandler` runs, are translated with the `Accept-Language` locale.

**User-preference locale override (`customApiHandler` — `apps/base-app`):**

`customApiHandler` wraps `apiHandler` at the app boundary. For every authenticated request (`ctx?.userTenantId && ctx?.tenantId` present), it automatically calls `refreshLocaleFromUserPreferences` and — if a non-null locale is returned — calls `setRequestLocale(userLocale)` before the route handler executes. This upgrades the existing ALS store in place, so both the handler body and `apiHandler`'s catch block read the user's stored locale. Per-route manual calls are no longer required.

**Why `setRequestLocale` instead of a nested `runWithLocale`:**

A nested `runWithLocale(userLocale, () => handler(req))` creates a child ALS store. When the handler throws a `UserFacingError`, control unwinds out of the child scope before `apiHandler`'s catch reads `getRequestLocale()`. The catch then reads the outer store (Accept-Language locale) and translates the error in the wrong language.

`setRequestLocale` mutates the **outer** store directly. The store object reference is the same one `apiHandler`'s catch block will read after the throw unwinds — so the catch sees the user's locale regardless of where the throw originated. This is the "throw-survival" property.

`apiHandler` itself is **not modified** — the override is injected entirely at the app boundary (`customApiHandler.ts`) per CLAUDE.md invariant.

Route handlers that do not go through `customApiHandler` and need the user's stored locale can still use the manual pattern: call `refreshLocaleFromUserPreferences` after `requireUserWithRole` succeeds, then either `setRequestLocale(userLocale)` (if throw-survival is needed) or `runWithLocale(userLocale, async () => { ... })` (if only the callback body needs the locale).

`apiHandler` itself never calls `requireUserWithRole` and never performs any JWT decode (CLAUDE.md invariant: all auth goes through `requireUserWithRole` in the route handler).

### `resolveErrorStatus(error)`

Pure function used by `apiHandler` to map errors to HTTP status codes:

| Error Type | Status Code |
|---|---|
| `UserFacingError` | `error.statusCode` (default 400) |
| Duplicate key (E11000) | 409 |
| `ValidationError` | 400 |
| `CastError` | 400 |
| Connection/timeout | 503 |
| Everything else | 500 |

---

## Middleware Framework

A typed, composable chain that runs around every API route. Each cross-cutting concern is implemented as a `MiddlewareModule` and registered via the route's `RouteConfig`. The framework lives here; the wiring point that activates it on every route is `customApiHandler` in `apps/base-app` (see Phase 3 of the plan).

`apiHandler` itself is intentionally untouched — it remains the dumb response envelope. The chain runs inside `customApiHandler`, between the envelope and the route handler.

### Why a single primitive

Four cross-cutting concerns (rate limiting, observability, usage limits, audit logging) were each planned with incompatible paradigms. Two were about to edit the same lines in `handler.ts` without knowing about each other. Collapsing them into one composition primitive means each concern becomes "register a module" instead of forking the handler independently.

### `RequestContext`

Per-request mutable context. Populated by middleware modules in the forward pass and read by downstream modules and the route handler.

```typescript
interface RequestContext {
  requestId: string;          // UUID set by `requestId` builtin
  method: string;             // uppercase HTTP method
  req: Request;               // original Request — UNCONSUMED (bodyParse uses req.clone())
  body: unknown;              // parsed JSON body, or null for non-JSON / multipart / empty
  searchParams: URLSearchParams;
  startedAt: number;          // Date.now() at request start
  userToken?: VerifiedSessionUser;                 // populated by authMiddleware
  userTenant?: AuthenticatedUserTenant | null;     // populated by authMiddleware (tenantId populated); null on system-only routes
  tenantId?: string;          // populated by authMiddleware
  userTenantId?: string;      // populated by authMiddleware
  roles?: unknown;            // populated by authMiddleware
  state: Map<string, unknown>; // free-form, namespace keys with module name
}
```

`VerifiedSessionUser` / `AuthenticatedUserTenant` are type-only imports from `@moix197/helpers/src/types/authTypes` (re-exported by `@moix197/auth`, which depends on this package, so they live in helpers to avoid a cycle).

### `MiddlewareModule<TConfig>`

Each module declares any subset of three lifecycle hooks. Configuration is per-route and arrives via `cfg`; the module itself has no global state.

```typescript
interface MiddlewareModule<TConfig> {
  name: string;
  before?: (ctx, cfg) => Promise<void> | void;
  after?:  (ctx, result, cfg) => Promise<void> | void;
  error?:  (ctx, err, cfg) => Promise<void> | void;
}
```

**Execution order:**
1. Forward pass — `before` in registration order. A throw skips the handler and triggers the error pass on every visited module (in reverse).
2. Handler — runs only if no `before` threw.
3. Reverse `after` pass. A throw aborts subsequent `after` hooks and triggers the error pass.
4. Error pass — `error` in reverse registration order, only on visited modules. Secondary exceptions thrown by `error` propagate up to `apiHandler`'s outer try/catch.

### `RouteConfig` and `AuthConfig`

Per-route registration object. Each key activates the corresponding module and supplies its configuration.

```typescript
interface RouteConfig {
  auth?: AuthConfig;
  rateLimit?: RateLimitPolicyShape | false; // false opts the route out
  usageLimit?: unknown;
  audit?: unknown;
  observability?: ObservabilityConfig; // { category, action: "create" | "update" | "delete" | "customAction", meta? }
}

interface AuthConfig {
  action: "create" | "read" | "update" | "delete";
  systemRoles?: string[];
  tenantRoles?: string[];
  requiredPermissions?: string[];      // static — skips resolver
  permissionsFrom?: PermissionsResolver; // string shorthand or function
  tenantIdFrom?: TenantIdResolver;       // string shorthand or function
  tenantRolesFrom?: TenantRolesResolver;
  populate?: unknown;   // default: { path: "tenantId" }
  secret?: string;      // injected by caller (customApiHandler) — module never reads process.env
  models?: Record<string, unknown>; // injected by caller
}

type PermissionsResolver =
  | "body.category"
  | "query.category"
  | ((ctx: RequestContext) => string[] | Promise<string[]>);

type TenantIdResolver =
  | "body.tenantId"
  | "query.tenantId"
  | ((ctx: RequestContext) => string | undefined | Promise<string | undefined>);
```

String shorthands are convenience aliases for single-path resolution. Function resolvers are required when resolution has conditional branches (e.g. `/create`'s `category === "tenants"` empty-permissions case, or its two-path `tenantId` fallback).

Function resolvers may return synchronously or asynchronously. The async variant supports cases like `/api/getFilteredConfigs`, where the route resolves a `tenantSlug` query param to a `tenant._id` via a DB lookup before auth runs. A throw from an async resolver propagates to the chain's error pass exactly like a guard rejection.

### Context primitives

```typescript
import {
  getRequestContext,
  tryGetRequestContext,
  runWithRequestContext,
} from "@moix197/next-server";
```

- `getRequestContext()` — returns the current `RequestContext`. Throws `Error("getRequestContext() called outside request scope")` if called outside a request scope.
- `tryGetRequestContext()` — same as above but returns `undefined` instead of throwing. Use in code that may run both inside a request and outside one (cron job, lifecycle hook triggered by a non-HTTP path).
- `runWithRequestContext(ctx, fn)` — enters the ALS scope. The chain runner calls this once per request, wrapping the entire forward → handler → after pipeline.

### `runMiddlewareChain({ modules, configs, handler, req })`

Drives the chain for a single request. Builds the initial `RequestContext`, enters the ALS scope, runs the lifecycle, returns the handler result. The route handler accepts an optional `(req, ctx) => Promise<unknown>` signature so it can read the parsed context directly.

### `composeMiddleware({ dispatch, routeConfig, extraModules })`

Higher-level composer that wires the chain into a route handler. It returns a `(req: Request) => Promise<Response>` function that:

- Bypasses the chain entirely when `process.env.MIDDLEWARE_ENABLED === "false"` — single-env-var emergency rollback without redeploy.
- Bypasses the chain when `routeConfig` is omitted or has no populated keys (and under `MIDDLEWARE_ENABLED=false`) — except the body cap: those paths still hand `dispatch` a capped request (`capRequestBodyFor`), so the cap never depends on a route declaring config.
- Otherwise prepends `[requestId, bodyParse]`, appends `extraModules` (host-app-supplied configured modules — e.g. `authMiddleware` from `@moix197/web_auth`) in registration order, runs the chain around `dispatch`, and converts any chain-level throw into the standard `{ err: true, message }` envelope with `X-Request-Id` stamped on it.

`next-server` does not import concrete modules like `authMiddleware` (that would invert the package dependency). Instead, the host app passes them via `extraModules` and the runner looks each module's config up by `module.name` against `routeConfig` (e.g. `authMiddleware.name === "auth"` reads `routeConfig.auth`).

Why `dispatch` runs *inside* the chain (and not the other way around): `dispatch` is typically the result of `apiHandler(handlers)`, which always returns a `Response`. When that `Response` is the runner's handler result, `requestId.after` stamps `X-Request-Id` uniformly — no `apiHandler` modification needed.

`composeMiddleware` is consumed by `customApiHandler` in `apps/base-app`; route files do not call it directly.

**Error envelope: optional `err.headers` pass-through (Phase 2)**

When the chain's error pass produces a `UserFacingError` subclass that carries a `headers` field (either a plain `Record<string, string>` or a `Headers` instance), `composeMiddleware`'s outer catch merges those headers onto the error envelope response. This is how `RateLimitError` (from `@moix197/rate-limit`) delivers its four rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`) to the client.

**Merge order invariant:** rate-limit headers are merged *before* the `X-Request-Id` stamp — so the framework's request id is always the last writer and cannot be overwritten by a caller-supplied stray `X-Request-Id` entry in `err.headers`. This is enforced by the header-merge position in the outer catch and locked by `middleware.compose.rateLimit.test.ts`'s adversarial test case.

Non-`RateLimitError` errors — including plain `UserFacingError` and all `Error` subclasses without a `headers` field — flow through `resolveErrorStatus` unchanged. The extension is strictly additive.

For the canonical caller-side example, see `packages/rate-limit/README.md`.

### `authMiddleware` (lives in `@moix197/web_auth`)

The auth module is opt-in: it runs only when a route registers `routeConfig.auth`. It does NOT live in this package — it belongs to `@moix197/web_auth` so the auth logic stays alongside `requireUserWithRole` and the rest of the auth surface. `next-server` exposes the `AuthConfig` and `MiddlewareModule` types that the module consumes; the host app (`customApiHandler`) imports `authMiddleware` and passes it to `composeMiddleware` via `extraModules`.

**Resolver semantics (in priority order, top wins):**

| `AuthConfig` field | Effect |
|---|---|
| `requiredPermissions` (array) | Static list. Skips `permissionsFrom` entirely. |
| `permissionsFrom: "body.category"` | Builds `[`${ctx.body.category}:${action}`]`. Missing / empty / non-string category → 400 `UserFacingError` (`errors.invalidCategory`) before the guard runs. |
| `permissionsFrom: "query.category"` | Builds `[`${ctx.searchParams.get("category")}:${action}`]`. Empty / missing → 400 `UserFacingError` (`errors.invalidCategory`). |
| `permissionsFrom: (ctx) => string[]` | Function resolver. Required for conditional logic (e.g. `category === "tenants"` empty-array case). |

`tenantIdFrom` follows the same shape: string shorthands (`"body.tenantId"` / `"query.tenantId"`) for the simple case, function resolver for fallback logic (e.g. `body.activeTenant._id ?? body.data.tenantId`).

**Projection onto `ctx` after a successful guard call:**
- `ctx.userToken`, `ctx.userTenant`, `ctx.roles` — direct from `requireUserWithRole` return.
- `ctx.userTenantId` — `String(userTenant._id)`.
- `ctx.tenantId` — `String(userTenant.tenantId._id)` if populated, else falls back to the resolved request-time tenantId.
- `ctx.state.set("auth.enforced", enforced)` — informational only. Not promoted to a top-level `ctx` field until a real consumer needs it.

**Invariants (CLAUDE.md):**
- `category: "userTenants"` is always passed to `requireUserWithRole`, regardless of the route's actual category. The category being permission-checked lives in `requiredPermissions` (e.g. `"tasks:create"`).
- `populate: { path: "tenantId" }` is the default. Every permission check needs `userTenant.tenantId.industry`; without `populate`, that field is undefined and the check silently fails.

**Dependency injection (`secret` and `models`):**
The package never reads `process.env` or imports `basicModels`. The host app's `customApiHandler` merges defaults (`secret: process.env.NEXTAUTH_SECRET`, `models: basicModels`) into `AuthConfig` before passing it to the chain. Caller-supplied values win — useful for tests or special-purpose routes.

**Failure path:**
Any throw from `requireUserWithRole` (missing token, wrong role, insufficient permissions) propagates to the chain runner's error pass and surfaces as the standard `{ err: true, message }` envelope via `composeMiddleware`'s outer catch. `dispatch` (the `apiHandler`-wrapped handler) is never called when auth rejects. `X-Request-Id` is stamped on the error envelope via the `_capture` fallback path.

### Built-in modules

#### `requestId`

Generates `crypto.randomUUID()` into `ctx.requestId` in `before`. Stamps `X-Request-Id` on the response in `after` when the handler returns a `Response` (when the handler returns a plain object, the request id is still on `ctx` for log correlation but the response header is set later by `apiHandler`).

#### `bodyParse`

Pre-parses JSON bodies into `ctx.body` exactly once via `req.clone().json()`. The original `Request` stays unconsumed — un-migrated handlers calling `await req.json()` themselves continue to work.

Content-type aware: only requests with `application/json` (with optional `; charset=...`) are cloned and parsed. Everything else short-circuits to `ctx.body = null` without touching the body — so non-JSON payloads (text, form-urlencoded, multipart) reach the handler with the original request fully readable.

Null-safe by design:
- `multipart/form-data` → `ctx.body = null` (so `req.formData()` still works)
- `Content-Length: 0` → `ctx.body = null`
- non-JSON or missing content-type → `ctx.body = null` (no clone, no parse)
- malformed JSON despite an `application/json` header → `ctx.body = null` (no throw)

**Size cap (runs before auth).** Every non-multipart body, whatever its content-type, is capped: `routeConfig.bodyParse.maxBytes`, else env `API_JSON_MAX_BYTES` (positive integer), else 1 MiB (`DEFAULT_JSON_MAX_BYTES`). A declared `Content-Length` over the cap throws `BodyTooLargeError` (413 `{ err: true, message: "Request body is too large" }`) before auth or the handler run. `ctx.req` is then replaced by the same request (same class, e.g. `NextRequest`) with a capped body stream (`withCappedBody`), and the runner hands `ctx.req` to the handler: a handler calling `req.json()` / `req.text()` itself on a chunked body (no `Content-Length` needed) gets the same 413 past the cap. Multipart bodies are capped too (the content-type is client-chosen), unless the route opts in with `routeConfig.bodyParse.multipart: true`: only `/api/upload`, which verifies the session before reading and caps its own stream. On Vercel the platform already rejects request bodies over 4.5 MB before the app's limit applies, so overrides above that only matter in Docker. Capped readers (`readBoundedText`, `readBoundedFormData`, `rejectDeclaredBodyLength`) live in `src/api/boundedRequestBody.ts`.

**Sentinel collision:** `ctx.body === null` always means "no usable parsed body" — this collides with a request whose JSON payload is literally `null`. Routes that need to distinguish must read `ctx.req` directly. In practice no route accepts literal `null` as a meaningful payload.

### Edge runtime

`AsyncLocalStorage` is unavailable on the edge runtime. Routes that opt into `runtime = "edge"` cannot use this framework — they must keep inline auth and skip `routeConfig`. Confirmed at the time of writing: zero `runtime = "edge"` routes exist in `apps/base-app/src/app/api`.

### `customApiHandler` integration (apps/base-app)

`apps/base-app/src/lib/customApiHandler.ts` is the wiring point that activates this framework on every route. It accepts an optional second `routeConfig` argument:

```typescript
customApiHandler(handlers, routeConfig?)
```

Behavior:

- **No `routeConfig`** → chain is skipped entirely. Routes behave exactly as before — no ALS scope, no body pre-parse, no module hooks. This is the zero-behavior-change default that makes the package carve-out and framework rollout safe to land before any route migration.
- **`routeConfig` with at least one populated key** → chain runs. `[requestId, bodyParse]` are prepended; configured modules (`auth`, `rateLimit`, `usageLimit`, `audit`, `observability`) are appended in canonical order as they ship.
- **Handler arity** — handlers may declare either `(req)` (legacy) or `(req, ctx)` (new). Arity is detected via `fn.length`. New-style handlers receive the per-request `RequestContext`; legacy handlers are invoked unchanged. Routes with `(req, ctx)` running on the kill-switch / no-routeConfig path receive `undefined` for `ctx`.

### Deployment / Kill switch

`MIDDLEWARE_ENABLED=false` (process env) bypasses the runner entirely on every route, including `requestId` and `bodyParse`. Use as a single-env-var emergency rollback if the framework misbehaves in production — no redeploy required. Any other value (including unset, `"true"`, `"0"`, `"1"`) leaves the framework on.

### Usage example

```typescript
// apps/base-app/src/app/api/example/route.ts
import { customApiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";

export const POST = customApiHandler(
  {
    POST: async (_req, _ctx) => {
      const { userToken, userTenant, body } = getRequestContext();
      // ...business logic
      return { ok: true };
    },
  },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user"],
      permissionsFrom: (ctx) => [`${(ctx.body as any)?.category}:create`],
      tenantIdFrom: "body.tenantId",
    },
  }
);
```

## Known divergences from inline auth

One error-message difference exists between the framework and the legacy
inline `await req.json()` + `requireUserWithRole(...)` pattern. It
preserves the response envelope shape (`{ err: true, message }`) — only
the `message` text differs — and only occurs on malformed input.

- **Malformed JSON body.** `bodyParse` swallows JSON parse failures and
  sets `ctx.body = null`. Handlers that dereference `ctx.body` then
  throw `TypeError: Cannot read properties of null`. Inline
  `await req.json()` would have thrown a `SyntaxError`. Both are caught
  by `apiHandler` and returned as `{ err: true, message }`.

## When to keep inline auth (and skip `routeConfig.auth`)

`authMiddleware` is opinionated by design — it hardcodes
`category: "userTenants"` (per the CLAUDE.md invariant) and reads
auth-relevant data from `ctx.body`/`ctx.searchParams` via declarative
resolvers. Some routes can't be expressed cleanly in that shape and
should keep inline `requireUserWithRole(...)` calls with a comment
block at the top:

```ts
// Auth not migrated to middleware — <reason>.
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
```

Categories of routes that should stay inline today, with concrete
examples from `apps/base-app`:

- **Auth-bootstrap routes.** The caller has no session yet, so
  `requireUserWithRole` cannot apply. Example: `/api/auth/send-magic-link`.

- **Routes that look up membership against a non-`userTenants`
  collection.** The CLAUDE.md invariant says `category` in
  `requireUserWithRole` must always be `"userTenants"` — but the
  invite-acceptance flow is a deliberate exception: the caller is not
  yet a member of the target tenant, so the membership lookup runs
  against the `invites` collection. The shared middleware can't model
  that without breaking the invariant for everyone else.
  Example: `/api/acceptinvite`.

- **Multipart/form-data routes.** `bodyParse` correctly leaves
  `ctx.body = null` for `multipart/*` content types so handlers can call
  `req.formData()` themselves, but resolvers that need a form-data field
  (e.g. `tenantId`) would have to clone and parse the entire (potentially
  large) multipart payload. Until the framework grows a multipart-aware
  resolver — or the API moves the auth-relevant fields to query params /
  headers — keep these inline. Example: `/api/upload`.

- **Stub / no-op routes.** A route whose handler short-circuits before
  the inline auth call runs (e.g. with an early `return;` for a feature
  that's been temporarily disabled) should not be migrated, because
  adding `routeConfig.auth` would change observable behavior — auth
  would now run, where previously it did not. Migrate it after the route
  is brought back into active use, not before (or delete it if dead).

- **Edge-runtime routes.** `AsyncLocalStorage` is unavailable on the
  edge runtime, so the framework can't carry context. Such routes must
  use inline auth. (No edge routes exist in `apps/base-app` at time of
  writing.)

If you're considering keeping a route inline for a reason not listed
above, audit first whether a function resolver would work — Phase 8
demonstrated that conditional permission lists, fallback chains for
`tenantId`, and `tenantRoles` derived from request data all fit
cleanly behind function resolvers. Reach for inline auth only when
the structural mismatch (different lookup category, no session,
multipart body) is genuine.

**Partial migration is fine.** Several routes use `routeConfig.auth`
for the system-role / permission gate but keep an inline
`checkUpdatePermission` (or equivalent per-item membership check) in
the handler body. That's the expected shape: the middleware enforces
"may this user act on this category in this tenant at all," and the
route enforces "may this user act on *this specific item*." Don't
collapse the two — per-item ownership is route-specific logic and
doesn't belong in a generic auth resolver.
