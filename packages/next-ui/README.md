# @moix197/next-ui

Shared Next.js utilities: API handler, error sanitization, and re-exported components.

## API / Available Methods & Components

### `apiHandler(handlers)`

Wraps Next.js route handlers with consistent JSON responses and error handling.

```typescript
import { apiHandler } from "@moix197/next-ui";

export const POST = apiHandler({
  POST: async (req: Request) => {
    // return data — automatically wrapped in { err: false, ...result }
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
import { UserFacingError } from "@moix197/next-ui";

// 400 (default) — bad request / validation
throw new UserFacingError("Email is required");

// 404 — resource not found
throw new UserFacingError("Tenant not found", 404);

// 409 — conflict with existing state
throw new UserFacingError("Already a member", 409);

// 502 — upstream service failure
throw new UserFacingError("Failed to send email", 502);

// Plain Error messages are NOT shown — the user sees a generic fallback instead
throw new Error("some internal detail"); // → "An error occurred, please try again later"
```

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

### Error Sanitization

`apiHandler` sanitizes all thrown errors before sending them to the frontend. Three tiers:

1. **`UserFacingError`** — message passes through as-is (explicitly opted-in)
2. **Known DB error patterns** — mapped to generic user-friendly messages:
   - Duplicate key (E11000) → "A record with this value already exists"
   - ValidationError → "Validation failed: field is required, field is invalid"
   - CastError → "Invalid value provided"
   - Connection/timeout → "Service temporarily unavailable, please try again later"
3. **Everything else** (plain `Error`, third-party errors) → "An error occurred, please try again later"

### `Image`

Re-exported Next.js `Image` component.

### `Link`

Re-exported Next.js `Link` component.
