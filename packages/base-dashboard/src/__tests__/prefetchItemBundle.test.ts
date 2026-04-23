import { describe, it, expect, vi, beforeEach } from "vitest";
import { prefetchItemBundle } from "../helpers/prefetchItemBundle";
import type { BulkFetchFn } from "../hooks/useBulkFetch";

type MockBulkFetch = ReturnType<typeof vi.fn> & BulkFetchFn;

function makeBulkFetch(): MockBulkFetch {
    return vi.fn().mockResolvedValue(undefined) as unknown as MockBulkFetch;
}

function makeConfig(overrides?: { related?: any }): any {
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
        projects: {
            forms: {
                update: {
                    related,
                },
            },
        },
    };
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
            itemId: "p1",
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0];
        expect(requests).toHaveLength(3);
        expect(requests).toEqual(
            expect.arrayContaining([
                { category: "projects", filters: { _id: "p1" } },
                {
                    category: "tasks",
                    filters: { projectId: "p1" },
                },
                {
                    category: "assets",
                    filters: { projectId: "p1" },
                },
            ]),
        );
    });

    it("excludes related entries that have neither showAtMain nor showAtMainTop", () => {
        const config = makeConfig();

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            itemId: "p1",
            config,
        });

        const [requests] = bulkFetch.mock.calls[0];
        const categories = requests.map((r: any) => r.category);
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
                        status: { $ne: "archived" },
                    },
                },
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            itemId: "p1",
            config,
        });

        const [requests] = bulkFetch.mock.calls[0];
        expect(requests).toEqual(
            expect.arrayContaining([
                {
                    category: "tasks",
                    filters: {
                        projectId: "p1",
                        status: { $ne: "archived" },
                    },
                },
            ]),
        );
    });

    it("does not call bulkFetch when category is missing", () => {
        prefetchItemBundle(bulkFetch, {
            category: "",
            itemId: "p1",
            config: makeConfig(),
        });

        expect(bulkFetch).not.toHaveBeenCalled();
    });

    it("does not call bulkFetch when itemId is missing", () => {
        prefetchItemBundle(bulkFetch, {
            category: "projects",
            itemId: "",
            config: makeConfig(),
        });

        expect(bulkFetch).not.toHaveBeenCalled();
    });

    it("fires main request alone when related is absent", () => {
        const config = {
            projects: { forms: { update: {} } },
        };

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            itemId: "p1",
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0];
        expect(requests).toEqual([
            { category: "projects", filters: { _id: "p1" } },
        ]);
    });

    it("excludes related entries that have passedValue set", () => {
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
            ],
        });

        prefetchItemBundle(bulkFetch, {
            category: "projects",
            itemId: "p1",
            config,
        });

        expect(bulkFetch).toHaveBeenCalledTimes(1);
        const [requests] = bulkFetch.mock.calls[0];
        expect(requests).toHaveLength(2);
        expect(requests).toEqual(
            expect.arrayContaining([
                { category: "projects", filters: { _id: "p1" } },
                {
                    category: "tasks",
                    filters: { projectId: "p1" },
                },
            ]),
        );
        expect(requests).toEqual(
            expect.not.arrayContaining([
                expect.objectContaining({ category: "fileSystem" }),
            ]),
        );
    });

    it("swallows a malformed config and does not call bulkFetch", () => {
        const config = {
            projects: {
                get forms(): any {
                    throw new Error("boom");
                },
            },
        };

        expect(() =>
            prefetchItemBundle(bulkFetch, {
                category: "projects",
                itemId: "p1",
                config,
            }),
        ).not.toThrow();

        expect(bulkFetch).not.toHaveBeenCalled();
        expect(consoleErrorSpy).toHaveBeenCalled();
    });
});
