import { describe, it, expect } from "vitest";
import { resolveInlineDraftBranch } from "@moix197/helpers";
import type { ClientCategoryConfig } from "@moix197/helpers";
import { shouldSuppressWhenNested } from "../components/tabs/relatedItemVisibility";
import type {
    DashboardRelatedSection,
    RelatedPosition,
} from "../types/sections.types";
import { makeClientConfig } from "./testConfigs";

// ---------------------------------------------------------------------------
// hideWhenNestedRelated suppression predicate
// ---------------------------------------------------------------------------
// The predicate used in MainWithTabs for ALL three render surfaces
// (showAtMainTop, showAtMain, regular).
//
// parentHasOwnTab is true  → item has its own tab (not nested inline)
// parentHasOwnTab is false/undefined → item is embedded inline (nested)
//
// Suppression should fire ONLY when the flag is set AND we are nested inline.
// ---------------------------------------------------------------------------

describe("hideWhenNestedRelated suppression predicate", () => {
    it("suppresses when hideWhenNestedRelated is true and parentHasOwnTab is false (nested inline)", () => {
        expect(
            shouldSuppressWhenNested({ hideWhenNestedRelated: true }, false),
        ).toBe(true);
    });

    it("suppresses when hideWhenNestedRelated is true and parentHasOwnTab is undefined (no tab context)", () => {
        expect(
            shouldSuppressWhenNested({ hideWhenNestedRelated: true }, undefined),
        ).toBe(true);
    });

    it("does NOT suppress when hideWhenNestedRelated is true but parentHasOwnTab is true (has own tab)", () => {
        expect(
            shouldSuppressWhenNested({ hideWhenNestedRelated: true }, true),
        ).toBe(false);
    });

    it("does NOT suppress when hideWhenNestedRelated is false even if nested (parentHasOwnTab false)", () => {
        expect(
            shouldSuppressWhenNested({ hideWhenNestedRelated: false }, false),
        ).toBe(false);
    });

    it("does NOT suppress when hideWhenNestedRelated is absent (regular item, nested)", () => {
        expect(shouldSuppressWhenNested({}, false)).toBe(false);
    });

    it("does NOT suppress when hideWhenNestedRelated is absent and parentHasOwnTab is true", () => {
        expect(shouldSuppressWhenNested({}, true)).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// getRelatedItemsAndOrderByPosition bucketing
// ---------------------------------------------------------------------------
// Pure bucketing logic extracted from RelatedItemWithList for direct testing.
// Items without a surface flag land in `regular`.
// ---------------------------------------------------------------------------

type RelatedBuckets = Record<RelatedPosition, DashboardRelatedSection[]>;

function getRelatedItemsAndOrderByPosition(
    items: readonly DashboardRelatedSection[],
): RelatedBuckets {
    const result: RelatedBuckets = { showAtMainTop: [], showAtMain: [], regular: [] };

    items.forEach((item) => {
        result[
            item?.showAtMainTop
                ? "showAtMainTop"
                : item?.showAtMain
                  ? "showAtMain"
                  : "regular"
        ].push(item);
    });

    return result;
}

describe("getRelatedItemsAndOrderByPosition — bucketing", () => {
    it("places items with showAtMainTop:true in showAtMainTop bucket", () => {
        const items = [{ name: "a", showAtMainTop: true }];
        const result = getRelatedItemsAndOrderByPosition(items);
        expect(result.showAtMainTop).toEqual([{ name: "a", showAtMainTop: true }]);
        expect(result.showAtMain).toHaveLength(0);
        expect(result.regular).toHaveLength(0);
    });

    it("places items with showAtMain:true in showAtMain bucket", () => {
        const items = [{ name: "b", showAtMain: true }];
        const result = getRelatedItemsAndOrderByPosition(items);
        expect(result.showAtMain).toEqual([{ name: "b", showAtMain: true }]);
        expect(result.showAtMainTop).toHaveLength(0);
        expect(result.regular).toHaveLength(0);
    });

    it("places items with no surface flag in regular bucket", () => {
        const items = [{ name: "incomingEmails" }];
        const result = getRelatedItemsAndOrderByPosition(items);
        expect(result.regular).toEqual([{ name: "incomingEmails" }]);
        expect(result.showAtMainTop).toHaveLength(0);
        expect(result.showAtMain).toHaveLength(0);
    });

    it("buckets mixed items correctly", () => {
        const a = { name: "a", showAtMainTop: true };
        const b = { name: "b", showAtMain: true };
        const c = { name: "c" }; // regular back-link
        const result = getRelatedItemsAndOrderByPosition([a, b, c]);
        expect(result.showAtMainTop).toEqual([a]);
        expect(result.showAtMain).toEqual([b]);
        expect(result.regular).toEqual([c]);
    });

    it("items with hideWhenNestedRelated are still bucketed normally (suppression is render-time)", () => {
        const item = { name: "c", hideWhenNestedRelated: true };
        const result = getRelatedItemsAndOrderByPosition([item]);
        // Must land in regular — suppression happens at render time, not here
        expect(result.regular).toEqual([item]);
        expect(result.showAtMainTop).toHaveLength(0);
        expect(result.showAtMain).toHaveLength(0);
    });

    it("returns empty buckets for empty input", () => {
        const result = getRelatedItemsAndOrderByPosition([]);
        expect(result).toEqual({ showAtMainTop: [], showAtMain: [], regular: [] });
    });
});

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

// Config as the resolution expression reads it, plus the legacy `endpoints.new`
// shape the regression guards below feed it (no longer part of the config types).
type CreateUrlConfig = Readonly<
    Partial<
        Record<
            string,
            ClientCategoryConfig & { readonly endpoints?: { readonly new?: string } }
        >
    >
>;

function resolveCreateUrl(config: CreateUrlConfig, category: string): string {
    return config[category]?.dataSource?.create || "/api/create";
}

describe("RelatedItemWithList — create endpoint URL resolution", () => {
    it("returns dataSource.create URL when present", () => {
        const config = {
            invites: makeClientConfig("invites", {
                dataSource: { create: "/api/generateWorkspaceInvite" },
            }),
        };
        expect(resolveCreateUrl(config, "invites")).toBe(
            "/api/generateWorkspaceInvite",
        );
    });

    it("falls back to /api/create when dataSource is absent", () => {
        const config = {
            tasks: makeClientConfig("tasks"),
        };
        expect(resolveCreateUrl(config, "tasks")).toBe("/api/create");
    });

    it("falls back to /api/create when dataSource has no create key", () => {
        const config = {
            tasks: makeClientConfig("tasks", {
                dataSource: { getAll: "/api/tasks-all" },
            }),
        };
        expect(resolveCreateUrl(config, "tasks")).toBe("/api/create");
    });

    it("falls back to /api/create when category is not in config", () => {
        const config: CreateUrlConfig = {};
        expect(resolveCreateUrl(config, "nonexistent")).toBe("/api/create");
    });

    // Regression guard: the old `endpoints.new` path must NOT be read
    it("does NOT read the old endpoints.new path (regression guard)", () => {
        const config = {
            invites: {
                ...makeClientConfig("invites"),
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
                ...makeClientConfig("invites", {
                    dataSource: { create: "/api/new-endpoint" },
                }),
                endpoints: { new: "/api/old-endpoint" },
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

// ---------------------------------------------------------------------------
// RelatedItemWithList — no floating action row (Phase 6)
// ---------------------------------------------------------------------------
// After Phase 6, the inline embed no longer renders a floating
// CustomActionButtons row. The component now calls
// resolveInlineDraftBranch(existingValues, []) — passing an empty actions
// array unconditionally — so the form branch always reports showActions:false
// regardless of how many actions a config declares. Header actions render
// inside the form section header (GeneralTab headerActions slot) instead.
//
// We model the component's call here: actions are ALWAYS [] for the inline
// embed. The pending pipeline branches must still resolve correctly.
// ---------------------------------------------------------------------------

describe("RelatedItemWithList — inline embed never renders floating actions (Phase 6)", () => {
    // The exact argument the component now passes for the inline embed.
    const inlineActions: unknown[] = [];

    it("form branch always reports showActions:false for a 'ready' draft (no floating row)", () => {
        expect(resolveInlineDraftBranch({ status: "ready" }, inlineActions)).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("form branch reports showActions:false for 'approved' (no floating row)", () => {
        expect(resolveInlineDraftBranch({ status: "approved" }, inlineActions)).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("form branch reports showActions:false for 'rejected' and 'failed' (no floating row)", () => {
        expect(resolveInlineDraftBranch({ status: "rejected" }, inlineActions)).toEqual({
            kind: "form",
            showActions: false,
        });
        expect(resolveInlineDraftBranch({ status: "failed" }, inlineActions)).toEqual({
            kind: "form",
            showActions: false,
        });
    });

    it("pending pipeline branch still renders for a processing draft", () => {
        expect(resolveInlineDraftBranch({ status: "generating" }, inlineActions)).toEqual({
            kind: "pending",
            status: "generating",
        });
    });

    it("pending/empty branch still renders when no draft record exists", () => {
        expect(resolveInlineDraftBranch(null, inlineActions)).toEqual({
            kind: "pending",
            status: null,
        });
    });
});
