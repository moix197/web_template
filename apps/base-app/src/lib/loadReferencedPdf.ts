// Loads the PDF an item's file field points at, by the fileSystem record id and
// tenant, never by the user-settable `url` (which would be an SSRF vector). The
// file must live in the item's own folder: the reference's `fileId` is user-settable,
// so without this a member could extract another item's file.
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { findTenantItem } from "@moix197/server-helpers/src/routeHelpers";

export interface LoadReferencedPdfDeps {
    getDataFromDb: (args: any) => Promise<any>;
    readStoredFile: (filePath: string, maxBytes: number) => Promise<Buffer>;
    models: any;
    maxBytes: number;
}

export type LoadReferencedPdfResult =
    | { ok: true; buffer: Buffer }
    | { ok: false; reason: "not-found" | "not-pdf" | "too-large" };

/** The (already authorized) item whose file field is read. */
export interface PdfOwner {
    tenantId: string;
    itemId: string;
}

/**
 * True when the stored file sits in the owner item's upload folder. Uploads build
 * `<tenantId>/<folderCategory>/<itemId>/...` server-side; the folder category is the
 * form's `rootName` (e.g. "projects"), which can differ from the config key, so only
 * the tenant and item id segments are compared.
 */
export function isFileInItemFolder(file: { path?: unknown }, owner: PdfOwner): boolean {
    if (typeof file.path !== "string") return false;
    const [tenantSegment, , itemSegment, ...rest] = file.path.split("/");
    return tenantSegment === owner.tenantId && itemSegment === owner.itemId && rest.length > 0;
}

/** Tenant-scoped fileSystem record for `fileReference.fileId` inside the owner item's folder, or null. */
export async function findReferencedFile(
    fileReference: any,
    owner: PdfOwner,
    deps: Pick<LoadReferencedPdfDeps, "getDataFromDb" | "models">,
): Promise<any | null> {
    const fileId = fileReference?.fileId;
    if (!isObjectIdString(fileId)) return null;
    const file = await findTenantItem({
        category: "fileSystem",
        modelKey: "fileSystems",
        id: fileId,
        tenantId: owner.tenantId,
        models: deps.models,
        getDataFromDb: deps.getDataFromDb,
    });
    if (!file || file.isDirectory) return null;
    return isFileInItemFolder(file, owner) ? file : null;
}

/** Reads the referenced PDF from storage, checking the stored record's type and size first. */
export async function loadReferencedPdf(
    fileReference: any,
    owner: PdfOwner,
    deps: LoadReferencedPdfDeps,
): Promise<LoadReferencedPdfResult> {
    const file = await findReferencedFile(fileReference, owner, deps);
    if (!file) return { ok: false, reason: "not-found" };
    if (file.mimeType !== "application/pdf") return { ok: false, reason: "not-pdf" };
    if (typeof file.size === "number" && file.size > deps.maxBytes) {
        return { ok: false, reason: "too-large" };
    }
    const buffer = await deps.readStoredFile(file.path, deps.maxBytes);
    return { ok: true, buffer };
}
