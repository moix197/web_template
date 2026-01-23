export type TenantState =
    | { status: "idle" }
    | { status: "resolving" }
    | { status: "resolved"; tenantSlug: string }
    | { status: "global" }
    | { status: "new_user" }
    | { status: "error"; message: string };
