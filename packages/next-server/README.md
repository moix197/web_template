# @moix197/next-server

Backend-only primitives for Next.js route handlers in the platform: the `apiHandler` response envelope, error sanitization helpers, and (in upcoming phases) the unified middleware framework that powers cross-cutting concerns like auth, rate limiting, observability, usage limits, and audit logging.

This package is the home for server-side handler code. UI primitives (`Image`, `Link`, `next/navigation` re-exports) live in `@moix197/next-ui`.

> Do not import this package from client components. It contains no client code today, but the package is reserved for backend primitives and will pull in server-only deps (Mongo, mailer, ALS) as the middleware framework lands in later phases.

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

### `UserFacingError`

Error subclass that marks a message as safe to display to the user. Accepts an optional HTTP status code (defaults to `400`).

```typescript
import { UserFacingError } from "@moix197/next-server";

throw new UserFacingError("Email is required");          // 400
throw new UserFacingError("Tenant not found", 404);      // 404
throw new UserFacingError("Already a member", 409);      // 409
throw new UserFacingError("Failed to send email", 502);  // 502
```

Plain `Error` messages are NOT shown to the user — the user sees a generic fallback message.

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

### `sanitizeDbError(error)`

Maps known DB error patterns to generic user-friendly messages so internal details never leak to the client. See source for the full mapping.
