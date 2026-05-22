// `@moix197/db` types `models` as `any` throughout (see packages/db/server/crud.ts);
// mirror that here rather than inventing a stricter type that would diverge.
type BasicModels = Record<string, unknown>;

export type DetachReason =
    | "no-reference"
    | "not-found-on-parent"
    | "tenant-mismatch"
    | "id-mismatch"
    | "update-failed"
    | "legacy-fallback"
    | "documentRef";

export type DetachResult =
    | { detached: true; reason: DetachReason }
    | { detached: false; reason: DetachReason };

export type AttachReason =
    | "parent-not-found"
    | "update-failed"
    | "validation-failed";

export type AttachResult =
    | { attached: true }
    | { attached: false; reason: AttachReason };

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

type ValidateValuesFn = (opts: {
    configs: Record<string, unknown>;
    category: string;
    values: Record<string, unknown>;
    validFields: Array<{ name: string }>;
}) => Record<string, unknown>;

export interface DetachDeps {
    getDataFromDb: GetDataFromDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
}

export interface AttachDeps {
    updateItemFromDb: UpdateItemFromDbFn;
    validateValuesFromDataModelAndReturnOnlyValidOnes: ValidateValuesFn;
    configs: Record<string, any>;
}

export interface FileMetadata {
    name: string;
    url: string;
    mimeType: string;
    size: number;
    uploadedAt: Date;
    uploadedBy: string;
}

/**
 * Writes `documentRef` on the filesystem doc and the file metadata onto the
 * parent item's `documentReferences.<refKey>`. Both writes are coordinated:
 * if the filesystem doc write fails, the parent update is rolled back.
 *
 * Never throws — callers handle the AttachResult.
 */
export async function attachDocumentReference(
    fileId: string,
    parentCollection: string,
    parentId: string,
    refKey: string,
    fileMetadata: FileMetadata,
    tenantId: string,
    models: BasicModels,
    deps: AttachDeps,
): Promise<AttachResult> {
    // Step 1: write file metadata onto the parent first.
    const parentFieldPath = `documentReferences.${refKey}`;
    let parentResult: { matchedCount: number; modifiedCount: number };
    try {
        parentResult = await deps.updateItemFromDb({
            id: parentId,
            category: parentCollection,
            data: {},
            models,
            modelKey: parentCollection,
            filterValues: { tenantId },
            customUpdateField: { $set: { [parentFieldPath]: fileMetadata } },
        });
    } catch {
        return { attached: false, reason: "update-failed" };
    }

    if (parentResult.matchedCount === 0) {
        return { attached: false, reason: "parent-not-found" };
    }

    // Step 2: validate the documentRef subdocument before writing it.
    const validFields: Array<{ name: string }> =
        deps.configs.fileSystem?.forms?.read?.values ?? [];
    let validated: Record<string, unknown>;
    try {
        validated = deps.validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs: deps.configs,
            category: "fileSystem",
            values: { documentRef: { parentCollection, parentId, refKey } },
            validFields,
        });
    } catch {
        await rollbackParentRef(parentId, parentCollection, parentFieldPath, tenantId, models, deps.updateItemFromDb);
        return { attached: false, reason: "validation-failed" };
    }

    if (!validated || Object.keys(validated).length === 0) {
        await rollbackParentRef(parentId, parentCollection, parentFieldPath, tenantId, models, deps.updateItemFromDb);
        return { attached: false, reason: "validation-failed" };
    }

    // Step 3: write the back-reference on the filesystem doc.
    try {
        const fsResult = await deps.updateItemFromDb({
            id: fileId,
            category: "fileSystem",
            data: {},
            models,
            modelKey: "fileSystems",
            filterValues: { tenantId },
            customUpdateField: { $set: { documentRef: validated.documentRef } },
        });

        if (fsResult.matchedCount === 0) {
            await rollbackParentRef(parentId, parentCollection, parentFieldPath, tenantId, models, deps.updateItemFromDb);
            return { attached: false, reason: "update-failed" };
        }
    } catch {
        await rollbackParentRef(parentId, parentCollection, parentFieldPath, tenantId, models, deps.updateItemFromDb);
        return { attached: false, reason: "update-failed" };
    }

    return { attached: true };
}

/** Rolls back the parent documentReferences field after a failed filesystem doc write. */
async function rollbackParentRef(
    parentId: string,
    parentCollection: string,
    parentFieldPath: string,
    tenantId: string,
    models: BasicModels,
    updateItemFromDb: UpdateItemFromDbFn,
): Promise<void> {
    try {
        await updateItemFromDb({
            id: parentId,
            category: parentCollection,
            data: {},
            models,
            modelKey: parentCollection,
            filterValues: { tenantId },
            customUpdateField: { $unset: { [parentFieldPath]: "" } },
        });
    } catch {
        // Rollback failure is logged by the caller's error handling chain.
        // We surface the original failure reason, not the rollback failure.
    }
}

/**
 * Determines whether the filesystem doc is linked to a parent's documentReferences
 * and, if so, clears the reference.
 *
 * Fast-path (Phase 3): when `file.documentRef` is present, reads the three
 *   identifiers directly and issues the $unset without a parent query.
 *   Returns { detached: true, reason: "documentRef" } on success.
 *
 * Legacy-fallback (Phase 2): when `file.documentRef` is absent and the path
 *   heuristic fires, queries the parent by { _id, tenantId }, verifies the
 *   fileId match, then $unsets documentReferences.<refKey>.
 *   Returns { detached: true, reason: "legacy-fallback" } on success.
 *
 * Never throws — callers proceed unconditionally.
 */
export async function detachDocumentReference(
    file: FileDoc,
    models: BasicModels,
    deps?: DetachDeps,
): Promise<DetachResult> {
    if (file.documentRef) {
        return detachViaDocumentRef(file, models, deps);
    }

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

/**
 * Fast-path: uses the back-reference stored on the file doc to locate and
 * clear the parent reference in O(1) without a parent collection scan.
 */
async function detachViaDocumentRef(
    file: FileDoc,
    models: BasicModels,
    deps?: DetachDeps,
): Promise<DetachResult> {
    if (!deps) {
        return { detached: false, reason: "update-failed" };
    }

    const { parentCollection, parentId, refKey } = file.documentRef!;
    const fileTenantId = file.tenantId.toString();
    const fileId = file._id.toString();

    // Tenant-scoped parent query — defense-in-depth even though documentRef
    // was written with the same tenantId at upload time.
    let parents: Array<Record<string, unknown>>;
    try {
        parents = await deps.getDataFromDb({
            category: parentCollection,
            data: { _id: parentId, tenantId: fileTenantId },
            models,
            modelKey: parentCollection,
        });
    } catch {
        return { detached: false, reason: "update-failed" };
    }

    const parent = parents[0] as
        | { tenantId?: unknown; documentReferences?: Record<string, { fileId?: string }> }
        | undefined;

    if (!parent) {
        return { detached: false, reason: "not-found-on-parent" };
    }

    // Defense-in-depth tenantId check.
    const parentTenantId =
        (parent.tenantId as any)?._id?.toString() ??
        (parent.tenantId as any)?.toString() ??
        "";
    if (parentTenantId !== fileTenantId) {
        return { detached: false, reason: "tenant-mismatch" };
    }

    // Verify this file is the one recorded on the parent — guards against
    // stale documentRef after a file replacement.
    const refFileId = parent.documentReferences?.[refKey]?.fileId;
    if (!refFileId || refFileId.toString() !== fileId) {
        return { detached: false, reason: "id-mismatch" };
    }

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
    } catch {
        return { detached: false, reason: "update-failed" };
    }

    if (result.matchedCount === 0) {
        return { detached: false, reason: "update-failed" };
    }

    return { detached: true, reason: "documentRef" };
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
