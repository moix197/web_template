# @moix197/next-ui

UI primitives for Next.js apps. Today this is a thin re-export layer for `Image`, `Link`, and the `next/navigation` runtime.

> Backend handler primitives previously lived here. They have moved to **`@moix197/next-server`** — `apiHandler`, `UserFacingError`, `sanitizeDbError`, and `resolveErrorStatus` are no longer exported from this package. New backend code must import from `@moix197/next-server`.

## API / Available Methods & Components

### `Image`

Re-exported Next.js `Image` component.

```typescript
import { Image } from "@moix197/next-ui";
```

### `Link`

Next.js `Link` limited to `href`, `className` and `tabIndex`.

```typescript
import { Link } from "@moix197/next-ui";
```

### `next/navigation` re-exports

`usePathname`, `useRouter`, `useSearchParams`, etc. are re-exported via `export * from "next/navigation"` so consumers of the platform packages have a single import entrypoint for navigation hooks.
