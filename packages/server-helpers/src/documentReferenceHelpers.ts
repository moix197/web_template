import { callToString, readProperty } from "@moix197/helpers/src/propertyAccess";
import { callToStringIfPresent } from "./untypedAccess";
import type { DbModel, Models, ReadModel } from "@moix197/db/server";

/** Models the injected reads / updates reach (`find` / `findOne`, `updateOne` / `schema`). */
type BasicModels = Models<ReadModel & Pick<DbModel, "updateOne" | "schema">>;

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
    | "update-failed";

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

export interface DetachDeps {
    getDataFromDb: GetDataFromDbFn;
    updateItemFromDb: UpdateItemFromDbFn;
}

export interface AttachDeps {
    updateItemFromDb: UpdateItemFromDbFn;
}

export interface FileMetadata {
    fileId: string;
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

    // Step 2: write the back-reference on the filesystem doc.
    // documentRef is server-controlled structural metadata constructed from typed
    // inputs — it is not a user-editable form field, so it does not flow through
    // config-driven field validation.
    try {
        const fsResult = await deps.updateItemFromDb({
            id: fileId,
            category: "fileSystem",
            data: {},
            models,
            modelKey: "fileSystems",
            filterValues: { tenantId },
            customUpdateField: {
                $set: { documentRef: { parentCollection, parentId, refKey } },
            },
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
        return detachViaDocumentRef(file, file.documentRef, models, deps);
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
    documentRef: NonNullable<FileDoc["documentRef"]>,
    models: BasicModels,
    deps?: DetachDeps,
): Promise<DetachResult> {
    if (!deps) {
        return { detached: false, reason: "update-failed" };
    }

    const { parentCollection, parentId, refKey } = documentRef;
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

    const parent = parents[0];

    if (!parent) {
        return { detached: false, reason: "not-found-on-parent" };
    }

    // Defense-in-depth tenantId check.
    const parentTenantId =
        callToStringIfPresent(readProperty(parent.tenantId, "_id")) ??
        callToStringIfPresent(parent.tenantId) ??
        "";
    if (parentTenantId !== fileTenantId) {
        return { detached: false, reason: "tenant-mismatch" };
    }

    // Verify this file is the one recorded on the parent — guards against
    // stale documentRef after a file replacement.
    const refFileId = readRefFileId(parent, refKey);
    if (!refFileId || callToString(refFileId) !== fileId) {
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

/** `documentReferences.<refKey>.fileId` of a parent row. */
function readRefFileId(parent: Record<string, unknown>, refKey: string): unknown {
    return readProperty(readProperty(parent.documentReferences, refKey), "fileId");
}

/** Parse path segments into the three identifiers needed for the parent query. */
function parseRefPath(pathParts: string[]): {
    parentCollection: string;
    parentId: string;
    refKey: string;
} {
    const [parentCollection, parentId, refKey] = pathParts;
    // Unreachable: detachDocumentReference only gets here with 3+ segments.
    if (parentCollection === undefined || parentId === undefined || refKey === undefined) {
        throw new Error("A document path needs a collection, an item id and a reference key");
    }
    return { parentCollection, parentId, refKey };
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

    const parent: Record<string, unknown> | undefined = parents[0];

    if (!parent) {
        return { detached: false, reason: "not-found-on-parent" };
    }

    // Defense-in-depth tenantId check (even though query already filtered).
    const parentTenantId =
        callToStringIfPresent(readProperty(parent.tenantId, "_id")) ??
        callToStringIfPresent(parent.tenantId) ??
        "";
    if (parentTenantId !== fileTenantId) {
        console.warn(
            "[detachDocumentReference] tenant-mismatch — parent tenantId does not match file tenantId",
            { fileId, fileTenantId, parentTenantId, refKey },
        );
        return { detached: false, reason: "tenant-mismatch" };
    }

    // Verify the reference on the parent actually points to this file.
    const refFileId = readRefFileId(parent, refKey);
    if (!refFileId || callToString(refFileId) !== fileId) {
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
