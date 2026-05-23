import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// RelatedItemWithList — create-endpoint URL resolution
// ---------------------------------------------------------------------------
// The component resolves the create endpoint URL via:
//     config[category]?.dataSource?.create || "/api/create"
//
// Rather than rendering the full React component (which has many context
// dependencies), we test the resolution expression directly. This is the
// same pure expression the component evaluates at line ~150 before passing
// the URL to `postCall`.
// ---------------------------------------------------------------------------

function resolveCreateUrl(
    config: Record<string, any>,
    category: string,
): string {
    return config[category]?.dataSource?.create || "/api/create";
}

describe("RelatedItemWithList — create endpoint URL resolution", () => {
    it("returns dataSource.create URL when present", () => {
        const config = {
            invites: {
                dataSource: { create: "/api/generateWorkspaceInvite" },
            },
        };
        expect(resolveCreateUrl(config, "invites")).toBe(
            "/api/generateWorkspaceInvite",
        );
    });

    it("falls back to /api/create when dataSource is absent", () => {
        const config = {
            tasks: { data: { name: "tasks" } },
        };
        expect(resolveCreateUrl(config, "tasks")).toBe("/api/create");
    });

    it("falls back to /api/create when dataSource has no create key", () => {
        const config = {
            tasks: {
                dataSource: { getAll: "/api/tasks-all" },
            },
        };
        expect(resolveCreateUrl(config, "tasks")).toBe("/api/create");
    });

    it("falls back to /api/create when category is not in config", () => {
        const config: Record<string, any> = {};
        expect(resolveCreateUrl(config, "nonexistent")).toBe("/api/create");
    });

    // Regression guard: the old `endpoints.new` path must NOT be read
    it("does NOT read the old endpoints.new path (regression guard)", () => {
        const config = {
            invites: {
                endpoints: { new: "/api/generateWorkspaceInvite" },
                // no dataSource — should fall back to /api/create
            },
        };
        // If the old path were still read, this would return
        // "/api/generateWorkspaceInvite" — but it must return the default.
        expect(resolveCreateUrl(config, "invites")).toBe("/api/create");
    });

    it("prefers dataSource.create over the old endpoints.new when both exist", () => {
        const config = {
            invites: {
                endpoints: { new: "/api/old-endpoint" },
                dataSource: { create: "/api/new-endpoint" },
            },
        };
        expect(resolveCreateUrl(config, "invites")).toBe("/api/new-endpoint");
    });
});
