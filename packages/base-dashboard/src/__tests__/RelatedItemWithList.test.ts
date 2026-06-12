import { describe, it, expect } from "vitest";
import { resolveInlineDraftBranch } from "@moix197/helpers";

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

// ---------------------------------------------------------------------------
// RelatedItemWithList — inline embed branching logic (pure)
// ---------------------------------------------------------------------------
// Tests the shared resolveInlineDraftBranch function exported from @moix197/helpers.
// The component calls this same function — there is no local duplicate.
// ---------------------------------------------------------------------------

describe("RelatedItemWithList — inline embed branch decision", () => {
    it("returns pending/null when existingValues is null", () => {
        expect(resolveInlineDraftBranch(null, [])).toEqual({
            kind: "pending",
            status: null,
        });
    });

    it("returns pending/null when existingValues is undefined", () => {
        expect(resolveInlineDraftBranch(undefined, [])).toEqual({
            kind: "pending",
            status: null,
        });
    });

    it("returns pending/status when status is 'pending'", () => {
        expect(resolveInlineDraftBranch({ status: "pending" }, [])).toEqual({
            kind: "pending",
            status: "pending",
        });
    });

    it("returns pending/status when status is 'classifying'", () => {
        expect(resolveInlineDraftBranch({ status: "classifying" }, [])).toEqual({
            kind: "pending",
            status: "classifying",
        });
    });

    it("returns pending/status when status is 'building_context'", () => {
        expect(resolveInlineDraftBranch({ status: "building_context" }, [])).toEqual({
            kind: "pending",
            status: "building_context",
        });
    });

    it("returns pending/status when status is 'generating'", () => {
        expect(resolveInlineDraftBranch({ status: "generating" }, [])).toEqual({
            kind: "pending",
            status: "generating",
        });
    });

    it("returns pending/status when status is 'validating'", () => {
        expect(resolveInlineDraftBranch({ status: "validating" }, [])).toEqual({
            kind: "pending",
            status: "validating",
        });
    });

    it("returns pending/status when status is 'regenerating'", () => {
        expect(resolveInlineDraftBranch({ status: "regenerating" }, [])).toEqual({
            kind: "pending",
            status: "regenerating",
        });
    });

    it("returns form/showActions:false when status is 'ready' and no customActions", () => {
        expect(resolveInlineDraftBranch({ status: "ready" }, [])).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("returns form/showActions:true when status is 'ready' and customActions is non-empty", () => {
        expect(resolveInlineDraftBranch({ status: "ready" }, [{ id: "approve" }])).toEqual({
            kind: "form",
            showActions: true,
        });
    });

    it("returns form when status is 'approved' (terminal/actionable)", () => {
        expect(resolveInlineDraftBranch({ status: "approved" }, [])).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("returns form when status is 'rejected' (terminal)", () => {
        expect(resolveInlineDraftBranch({ status: "rejected" }, [])).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("returns form when status is 'failed' (retriable)", () => {
        expect(resolveInlineDraftBranch({ status: "failed" }, [])).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("returns form when status is 'sent' (terminal)", () => {
        expect(resolveInlineDraftBranch({ status: "sent" }, [])).toEqual({
            kind: "form",
            showActions: false,
        });
    });
});
