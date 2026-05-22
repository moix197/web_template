// `@moix197/db` types `models` as `any` throughout (see packages/db/server/crud.ts);
// mirror that here rather than inventing a stricter type that would diverge.
type BasicModels = Record<string, unknown>;

export type DetachReason =
    | "no-reference"
    | "legacy-deferred"
    | "not-found-on-parent"
    | "tenant-mismatch"
    | "id-mismatch"
    | "update-failed"
    | "legacy-fallback"
    | "documentRef";

export type DetachResult =
    | { detached: true; reason: DetachReason }
    | { detached: false; reason: DetachReason };

export interface FileDoc {
    _id: { toString(): string } | string;
    tenantId: { toString(): string } | string;
    path: string;
    rootName?: string;
    documentRef?: {
        parentCollection: string;
        parentId: string;
        refKey: string;
    };
    [key: string]: unknown;
}

// DI type aliases — match the @moix197/db/server signatures that callers pass in.
type GetDataFromDbFn = (opts: {
    category: string;
    data: Record<string, unknown>;
    models: BasicModels;
    modelKey?: string;
}) => Promise<Array<Record<string, unknown>>>;

type UpdateItemFromDbFn = (opts: {
    id: string;
    category: string;
    data: Record<string, unknown>;
    models: BasicModels;
    modelKey?: string;
    filterValues?: Record<string, unknown>;
    customUpdateField?: Record<string, unknown>;
}) => Promise<{ matchedCount: number; modifiedCount: number }>;

export interface DetachDeps {
    getDataFromDb: GetDataFromDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
}

/**
 * Determines whether the filesystem doc is linked to a parent's documentReferences
 * and, if so, clears the reference.
 *
 * Phase 1: handles the no-op paths only.
 *   - No documentRef + no heuristic signal → { detached: false, reason: "no-reference" }
 *
 * Phase 2: adds the legacy-fallback branch.
 *   - No documentRef + heuristic fires → queries parent by { _id, tenantId }, verifies
 *     fileId match, then $unsets documentReferences.<refKey> on the parent doc.
 *   - Returns { detached: true, reason: "legacy-fallback" } on success.
 *   - Returns { detached: false, reason: ... } on any non-blocking failure.
 *
 * Phase 3 will prepend a fast-path that reads file.documentRef directly.
 *
 * Never throws — callers proceed unconditionally.
 */
export async function detachDocumentReference(
    file: FileDoc,
    models: BasicModels,
    deps?: DetachDeps,
): Promise<DetachResult> {
    // Phase 3: documentRef fast-path will be added here

    const pathParts = file.path.split("/");
    const heuristicFires =
        Boolean(file.rootName) &&
        pathParts.length >= 3 &&
        file.rootName === pathParts[2];

    if (!heuristicFires) {
        return { detached: false, reason: "no-reference" };
    }

    // Heuristic fired — attempt the legacy-fallback parent-query.
    if (!deps) {
        // Deps are required for the DB path; caller did not supply them.
        // This should not happen in production (route always passes deps),
        // but guard gracefully rather than throw.
        return { detached: false, reason: "update-failed" };
    }

    return attemptLegacyDetach(file, models, pathParts, deps);
}

/** Parse path segments into the three identifiers needed for the parent query. */
function parseRefPath(pathParts: string[]): {
    parentCollection: string;
    parentId: string;
    refKey: string;
} {
    return {
        parentCollection: pathParts[0],
        parentId: pathParts[1],
        refKey: pathParts[2],
    };
}

/**
 * Performs the tenant-scoped parent query, validates ownership, and issues the
 * idempotent $unset. Extracted to keep `detachDocumentReference` under ~30 lines.
 */
async function attemptLegacyDetach(
    file: FileDoc,
    models: BasicModels,
    pathParts: string[],
    deps: DetachDeps,
): Promise<DetachResult> {
    const { parentCollection, parentId, refKey } = parseRefPath(pathParts);
    const fileTenantId = file.tenantId.toString();
    const fileId = file._id.toString();

    // Tenant-scoped parent query. Wrapped in try/catch to honor the never-throw
    // contract — a transient DB error here would otherwise cascade to apiHandler
    // and abort the physical delete (the same failure mode as Bug 2).
    let parents: Array<Record<string, unknown>>;
    try {
        parents = await deps.getDataFromDb({
            category: parentCollection,
            data: { _id: parentId, tenantId: fileTenantId },
            models,
            modelKey: parentCollection,
        });
    } catch (err) {
        console.warn(
            "[detachDocumentReference] getDataFromDb threw during legacy-fallback",
            { fileId, parentId, refKey: pathParts[2], err },
        );
        return { detached: false, reason: "update-failed" };
    }

    const parent = parents[0] as Record<string, any> | undefined;

    if (!parent) {
        return { detached: false, reason: "not-found-on-parent" };
    }

    // Defense-in-depth tenantId check (even though query already filtered).
    const parentTenantId =
        parent.tenantId?._id?.toString() ?? parent.tenantId?.toString() ?? "";
    if (parentTenantId !== fileTenantId) {
        console.warn(
            "[detachDocumentReference] tenant-mismatch — parent tenantId does not match file tenantId",
            { fileId, fileTenantId, parentTenantId, refKey },
        );
        return { detached: false, reason: "tenant-mismatch" };
    }

    // Verify the reference on the parent actually points to this file.
    const refs = parent.documentReferences as Record<string, { fileId?: string }> | undefined;
    const refFileId = refs?.[refKey]?.fileId;
    if (!refFileId || refFileId.toString() !== fileId) {
        return { detached: false, reason: "not-found-on-parent" };
    }

    // Idempotent $unset — use matchedCount (not modifiedCount) to distinguish
    // "field already absent" from "parent not found".
    const unsetKey = `documentReferences.${refKey}`;
    let result: { matchedCount: number; modifiedCount: number };
    try {
        result = await deps.updateItemFromDb({
            id: parentId,
            category: parentCollection,
            data: {},
            models,
            modelKey: parentCollection,
            filterValues: { tenantId: fileTenantId },
            customUpdateField: { $unset: { [unsetKey]: "" } },
        });
    } catch (err) {
        console.warn(
            "[detachDocumentReference] updateItemFromDb threw during legacy-fallback",
            { fileId, parentId, refKey, err },
        );
        return { detached: false, reason: "update-failed" };
    }

    if (result.matchedCount === 0) {
        console.warn(
            "[detachDocumentReference] matchedCount === 0 after legacy-fallback update — parent may have been concurrently deleted",
            { fileId, parentId, refKey },
        );
        return { detached: false, reason: "update-failed" };
    }

    // matchedCount > 0: doc was found. modifiedCount 0 means field was already absent — idempotent success.
    return { detached: true, reason: "legacy-fallback" };
}
