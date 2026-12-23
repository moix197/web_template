/**
 * Unit tests for `getTenantsForUser`'s aggregation pipeline shape.
 *
 * `getTenantsForUser` builds a fixed aggregation pipeline and hands it to
 * `joinDocuments`, which is the only DB-touching seam. We stub that seam with
 * `vi.fn()` (no real Mongo) and assert the pipeline the function constructs —
 * specifically that the tenant `$project` allowlist and the final reshape both
 * carry `language` and `timezone` WITHOUT dropping the previously-projected
 * tenant fields (name, slug, industry, status, createdAt).
 *
 * This pins the projection contract so a future edit cannot silently drop the
 * tenant `language`/`timezone` fields added for outbound-locale resolution.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const joinDocumentsMock = vi.fn<(collectionName: string, pipeline: unknown[]) => Promise<unknown[]>>();

vi.mock("../../utils/crud", () => ({
    findDocuments: vi.fn(),
    findSingleDocument: vi.fn(),
    insertDocument: vi.fn(),
    joinDocuments: (collectionName: string, pipeline: unknown[]) => joinDocumentsMock(collectionName, pipeline),
    updateDocument: vi.fn(),
    insertMultipleDocumentsWithTransaction: vi.fn(),
}));

import { getTenantsForUser } from "../../server/crud";

type Stage = Record<string, unknown>;

function isStage(value: unknown): value is Stage {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `op` value of every stage that has it, in pipeline order. */
function stageValues(pipeline: unknown, op: string): Stage[] {
    if (!Array.isArray(pipeline)) throw new Error("expected a pipeline array");
    return pipeline
        .filter(isStage)
        .filter((stage) => Object.prototype.hasOwnProperty.call(stage, op))
        .map((stage) => stage[op])
        .filter(isStage);
}

/** Returns the tenant-collection $project nested inside the $lookup pipeline. */
function tenantLookupProjection(pipeline: unknown[]): Stage {
    const [lookup] = stageValues(pipeline, "$lookup");
    const [innerProject] = stageValues(lookup?.pipeline, "$project");
    return innerProject!;
}

/** Returns the final top-level $project (the reshape carrying role + tenant fields). */
function finalProjection(pipeline: unknown[]): Stage {
    const projects = stageValues(pipeline, "$project");
    return projects[projects.length - 1]!;
}

describe("getTenantsForUser — projection contract", () => {
    let pipeline: unknown[];

    beforeEach(async () => {
        joinDocumentsMock.mockReset();
        joinDocumentsMock.mockResolvedValue([
            {
                _id: "tenant-1",
                name: "Studio Azul",
                slug: "studio-azul",
                industry: "weddings",
                status: "active",
                language: "es",
                timezone: "America/New_York",
                role: "owner",
            },
        ]);

        await getTenantsForUser("507f1f77bcf86cd799439011");
        pipeline = joinDocumentsMock.mock.calls[0]![1];
    });

    it("queries the usertenants collection", () => {
        expect(joinDocumentsMock).toHaveBeenCalledTimes(1);
        expect(joinDocumentsMock.mock.calls[0]![0]).toBe("usertenants");
    });

    it("tenant $lookup projection includes language and timezone", () => {
        const project = tenantLookupProjection(pipeline);
        expect(project.language).toBe(1);
        expect(project.timezone).toBe(1);
    });

    it("tenant $lookup projection still carries the other tenant fields", () => {
        const project = tenantLookupProjection(pipeline);
        expect(project).toEqual(
            expect.objectContaining({
                name: 1,
                slug: 1,
                industry: 1,
                status: 1,
                createdAt: 1,
            }),
        );
    });

    it("final reshape includes language and timezone", () => {
        const project = finalProjection(pipeline);
        expect(project.language).toBe("$tenant.language");
        expect(project.timezone).toBe("$tenant.timezone");
    });

    it("final reshape still carries the other tenant fields plus role", () => {
        const project = finalProjection(pipeline);
        expect(project).toEqual(
            expect.objectContaining({
                _id: "$tenant._id",
                name: "$tenant.name",
                slug: "$tenant.slug",
                industry: "$tenant.industry",
                status: "$tenant.status",
                role: "$role",
            }),
        );
    });

    it("returns the projected tenant shape with language and timezone", async () => {
        const result = await getTenantsForUser("507f1f77bcf86cd799439011");
        expect(result).toEqual([
            expect.objectContaining({
                _id: "tenant-1",
                language: "es",
                timezone: "America/New_York",
                status: "active",
            }),
        ]);
    });
});
