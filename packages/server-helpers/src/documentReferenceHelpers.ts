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

/**
 * Determines whether the filesystem doc is linked to a parent's documentReferences
 * and, if so, clears the reference.
 *
 * Phase 1: handles the no-op paths only.
 *   - No documentRef + no heuristic signal → { detached: false, reason: "no-reference" }
 *   - No documentRef + heuristic fires      → { detached: false, reason: "legacy-deferred" }
 *
 * Phase 2 will extend this to perform the actual parent-query fallback.
 * Phase 3 will prepend a fast-path that reads file.documentRef directly.
 *
 * Never throws for "nothing to detach" cases — callers proceed unconditionally.
 */
export async function detachDocumentReference(
    file: FileDoc,
    _models: BasicModels,
): Promise<DetachResult> {
    if (file.documentRef) {
        // Phase 3 will handle the fast-path (documentRef present).
        // For now fall through to the heuristic check below.
    }

    const pathParts = file.path.split("/");
    const heuristicFires =
        Boolean(file.rootName) &&
        pathParts.length >= 3 &&
        file.rootName === pathParts[2];

    if (heuristicFires) {
        // Phase 2 will perform the actual parent-query and $unset here.
        return { detached: false, reason: "legacy-deferred" };
    }

    return { detached: false, reason: "no-reference" };
}
