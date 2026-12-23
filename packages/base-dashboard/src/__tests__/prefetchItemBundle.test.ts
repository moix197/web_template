import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { prefetchItemBundle } from "../helpers/prefetchItemBundle";
import type { BulkFetchFn } from "../hooks/useBulkFetch";
import type {
    DashboardConfigMap,
    DashboardRelatedSection,
} from "../types/sections.types";
import { makeDashboardConfig } from "./testConfigs";

// The source types `aditionalDataForFetching` as Record<string, string>; these
// tests verify that Mongo-style operator values are spread through untouched.
const NOT_ARCHIVED = { $ne: "archived" } as never;

type MockBulkFetch = Mock<BulkFetchFn>;

function makeBulkFetch(): MockBulkFetch {
    return vi.fn<BulkFetchFn>().mockResolvedValue(undefined);
}

function makeConfig(overrides?: {
    related?: readonly DashboardRelatedSection[];
}): DashboardConfigMap {
    const related = overrides?.related ?? [
        {
            name: "tasks",
            relatedValue: "projectId",
            showAtMain: true,
        },
        {
            name: "assets",
            relatedValue: "projectId",
            showAtMainTop: true,
        },
        {
            name: "hiddenRelated",
            relatedValue: "projectId",
        },
    ];
    return {
        projects: makeDashboardConfig("projects", {
            forms: { update: { related } },
        }),
    };
}

// Related requests carry the hovered item as their parent scope.
function scoped<T extends object>(request: T) {
    return { ...request, parentCategory: "projects", parentItemId: "p1" };
}

describe("prefetchItemBundle", () => {
    let bulkFetch: MockBulkFetch;
    let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        bulkFetch = makeBulkFetch();
        consoleErrorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
    });

    it("fires a single bulkFetch with main + showAtMain/showAtMainTop related requests", () => {
        const config = makeConfig();

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1" },
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toHaveLength(3);
        expect(requests).toEqual(
            expect.arrayContaining([
                { category: "projects", filters: { _id: "p1" } },
                scoped({
                    category: "tasks",
                    filters: { projectId: "p1" },
                }),
                scoped({
                    category: "assets",
                    filters: { projectId: "p1" },
                }),
            ]),
        );
    });

    it("sends the hovered item as parent scope for parent-scoped related lists (tasks -> comments)", () => {
        prefetchItemBundle(bulkFetch, {
            category: "tasks",
            item: { _id: "64b7f0c2a1b2c3d4e5f60740" },
            config: {
                tasks: makeDashboardConfig("tasks", {
                    forms: {
                        update: {
                            related: [
                                { name: "comments", relatedValue: "scopeId", passedValue: "_id", showAtMain: true },
                            ],
                        },
                    },
                }),
            },
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toContainEqual({
            category: "comments",
            filters: { scopeId: "64b7f0c2a1b2c3d4e5f60740" },
            parentCategory: "tasks",
            parentItemId: "64b7f0c2a1b2c3d4e5f60740",
        });
    });

    it("excludes related entries that have neither showAtMain nor showAtMainTop", () => {
        const config = makeConfig();

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1" },
            config,
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        const categories = requests.map((r) => r.category);
        expect(categories).not.toContain("hiddenRelated");
    });

    it("merges aditionalDataForFetching (typo preserved) into related filters", () => {
        const config = makeConfig({
            related: [
                {
                    name: "tasks",
                    relatedValue: "projectId",
                    showAtMain: true,
                    aditionalDataForFetching: {
                        status: NOT_ARCHIVED,
                    },
                },
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1" },
            config,
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toEqual(
            expect.arrayContaining([
                scoped({
                    category: "tasks",
                    filters: {
                        projectId: "p1",
                        status: { $ne: "archived" },
                    },
                }),
            ]),
        );
    });

    it("does not call bulkFetch when category is missing", () => {
        prefetchItemBundle(bulkFetch, {
            category: "",
            item: { _id: "p1" },
            config: makeConfig(),
        });

        expect(bulkFetch).not.toHaveBeenCalled();
    });

    it("does not call bulkFetch when item._id is missing", () => {
        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "" },
            config: makeConfig(),
        });

        expect(bulkFetch).not.toHaveBeenCalled();
    });

    it("does not call bulkFetch when item itself is missing", () => {
        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: null,
            config: makeConfig(),
        });

        expect(bulkFetch).not.toHaveBeenCalled();
    });

    it("fires main request alone when related is absent", () => {
        const config: DashboardConfigMap = {
            projects: makeDashboardConfig("projects", { forms: { update: {} } }),
        };

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1" },
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toEqual([
            { category: "projects", filters: { _id: "p1" } },
        ]);
    });

    it("resolves passedValue via getByPath against the list-row item", () => {
        const config = makeConfig({
            related: [
                {
                    name: "tasks",
                    relatedValue: "projectId",
                    showAtMain: true,
                },
                {
                    name: "fileSystem",
                    relatedValue: "parentId",
                    showAtMain: true,
                    passedValue: "_id",
                },
                {
                    name: "ownerTasks",
                    relatedValue: "assigneeId",
                    showAtMain: true,
                    passedValue: "owner.userId",
                },
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1", owner: { userId: "u42" } },
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toHaveLength(4);
        expect(requests).toEqual(
            expect.arrayContaining([
                { category: "projects", filters: { _id: "p1" } },
                scoped({ category: "tasks", filters: { projectId: "p1" } }),
                scoped({ category: "fileSystem", filters: { parentId: "p1" } }),
                scoped({
                    category: "ownerTasks",
                    filters: { assigneeId: "u42" },
                }),
            ]),
        );
    });

    it("skips passedValue entries whose field is missing on the item (no fallback to _id)", () => {
        const config = makeConfig({
            related: [
                {
                    name: "tasks",
                    relatedValue: "projectId",
                    showAtMain: true,
                },
                {
                    name: "ownerTasks",
                    relatedValue: "assigneeId",
                    showAtMain: true,
                    passedValue: "owner.userId",
                },
            ],
        });

        // The list-row projection omits `owner` — a projection-coupling
        // simulation. The helper must skip `ownerTasks` rather than fall
        // back to `item._id`, which would produce a filter the detail
        // page never reads.
        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1" },
            config,
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toHaveLength(2);
        expect(requests).toEqual(
            expect.arrayContaining([
                { category: "projects", filters: { _id: "p1" } },
                scoped({ category: "tasks", filters: { projectId: "p1" } }),
            ]),
        );
        expect(requests).toEqual(
            expect.not.arrayContaining([
                expect.objectContaining({ category: "ownerTasks" }),
            ]),
        );
    });

    it("skips passedValue entries whose resolved value is an empty string", () => {
        const config = makeConfig({
            related: [
                {
                    name: "ownerTasks",
                    relatedValue: "assigneeId",
                    showAtMain: true,
                    passedValue: "ownerId",
                },
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1", ownerId: "" },
            config,
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toHaveLength(1);
        expect(requests).toEqual([
            { category: "projects", filters: { _id: "p1" } },
        ]);
    });

    it("merges aditionalDataForFetching with a resolved passedValue filter", () => {
        const config = makeConfig({
            related: [
                {
                    name: "ownerTasks",
                    relatedValue: "assigneeId",
                    showAtMain: true,
                    passedValue: "ownerId",
                    aditionalDataForFetching: {
                        status: NOT_ARCHIVED,
                    },
                },
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            item: { _id: "p1", ownerId: "u42" },
            config,
        });

        const [requests] = bulkFetch.mock.calls[0]!;
        expect(requests).toEqual(
            expect.arrayContaining([
                scoped({
                    category: "ownerTasks",
                    filters: {
                        assigneeId: "u42",
                        status: { $ne: "archived" },
                    },
                }),
            ]),
        );
    });

    it("swallows a malformed config and does not call bulkFetch", () => {
        const throwingProject = makeDashboardConfig("projects");
        Object.defineProperty(throwingProject, "forms", {
            get(): never {
                throw new Error("boom");
            },
        });
        const config: DashboardConfigMap = { projects: throwingProject };

        expect(() =>
            prefetchItemBundle(bulkFetch, {
                category: "projects",
                item: { _id: "p1" },
                config,
            }),
        ).not.toThrow();

        expect(bulkFetch).not.toHaveBeenCalled();
        expect(consoleErrorSpy).toHaveBeenCalled();
    });
});
