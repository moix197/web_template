import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, updateItemFromDb, addItemToDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import {
    extractTextFromPdf,
    applyExtractionPatterns,
    isValidPdfBuffer,
} from "@moix197/pdf_handler";
import type { ExtractionPattern } from "@moix197/pdf_handler";
import { getNestedValue, broadcastRealtimeEvent, callToString, idToString, readProperty } from "@moix197/helpers";
import type { CategoryConfig, CategoryDataDef, DataRecord } from "@moix197/helpers";
import { runConfigActions } from "@moix197/helpers/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { getConfigByCategory } from "@/data/config/configs";
import { getMaxUploadBytes, readStoredFile } from "@moix197/file_explorer";
import { loadReferencedPdf } from "@/lib/loadReferencedPdf";
import type { StoredFileRecord } from "@/lib/loadReferencedPdf";
import {
    buildReadableItemFilter,
    getMembershipTenantId,
    updateItemFromHook,
    buildTenantPinnedRead,
} from "@moix197/server-helpers";
import type { HookWriteModels } from "@moix197/server-helpers";
import type { HookBroadcastArgs, HookWrite } from "@moix197/server-helpers/src/hookEngineTypes";

/** The slice of a category config this route reads. */
type PdfRouteCategoryConfig = Pick<CategoryConfig, "pdfExtraction" | "afterPdfExtraction"> & {
    readonly data?: Pick<CategoryDataDef, "scopeField"> & Readonly<Record<string, unknown>>;
};

function readModelKey(cfg: PdfRouteCategoryConfig | undefined): string | undefined {
    const model = cfg?.data?.model;
    return typeof model === "string" ? model : undefined;
}

interface ExtractAndUpdateRequestBody {
    itemId?: unknown;
    /** A non-blank string: `permissionsFrom: "body.category"` refuses anything else. */
    category: string;
}

// Same exemptions as /api/update: membership and tenant rows stay manageable while paused.
const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

async function extractAndUpdateRoute() {
    // Outside the try below (it turns errors into a 200 `{ err }`): a paused
    // tenant is read-only and gets the same error as the other write routes.
    const gate = getRequestContext();
    assertWorkspaceWritable(gate.userTenant, (gate.body as ExtractAndUpdateRequestBody | null)?.category, SKIPPED_CATEGORIES);
    try {
        const ctx = getRequestContext();
        const body = ctx.body as ExtractAndUpdateRequestBody;
        const { itemId: requestedItemId, category } = body;
        const userToken = ctx.userToken;

        // Validate required fields
        if (!requestedItemId || !category) {
            throw new UserFacingError({ key: "errors.pdfMissingRequiredFields", statusCode: 400 });
        }
        // `category` is set, so auth required `<category>:update`: membership resolved.
        const userTenant = requireRouteUserTenant(ctx);

        // STEP 2: Get the item, pinned to the caller's tenant, data scope and
        // read visibility (an item the caller can't read looks missing).
        const tenantId = getMembershipTenantId(userTenant);
        const tenantIndustry = userTenant.tenantId?.industry || null;
        const allConfigs: Readonly<Partial<Record<string, PdfRouteCategoryConfig>>> =
            getConfigByCategory(tenantIndustry);
        const categoryConfig = allConfigs[category];
        const itemFilter = await buildReadableItemFilter({
            category,
            id: requestedItemId,
            cfgForCat: categoryConfig,
            userTenant,
            userToken,
            models: basicModels,
        });
        // The requested id, now checked to be an ObjectId string.
        const itemId = itemFilter._id;
        const [parentItem] = await getDataFromDb<DataRecord>({
            category,
            data: { ...itemFilter },
            models: basicModels,
            modelKey: readModelKey(categoryConfig),
            limit: 1,
        });

        if (!parentItem) {
            throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
        }

        // STEP 3: Config for this category

        if (!categoryConfig) {
            throw new UserFacingError({ key: "errors.pdfConfigNotFound", args: { category }, statusCode: 400 });
        }

        // STEP 4: Check user has permission to update this item
        const hasAccess = await checkUpdatePermission({
            userId: userTenant._id.toString(),
            category,
            itemId,
            tenantId,
            models: basicModels,
            item: parentItem,
            userRole: userTenant.role,
            industry: userTenant.tenantId.industry,
        });

        if (!hasAccess) {
            throw new UserFacingError({ key: "errors.pdfUpdatePermissionDenied", statusCode: 403 });
        }

        // STEP 5: Validate extraction is enabled

        if (!categoryConfig?.pdfExtraction?.patterns) {
            throw new UserFacingError({ key: "errors.pdfExtractionNotConfigured", statusCode: 400 });
        }

        // STEP 5: Get PDF field name from config (NEVER trust frontend)
        const pdfFieldName = categoryConfig?.pdfExtraction?.fieldName;

        if (!pdfFieldName) {
            throw new UserFacingError({ key: "errors.pdfFieldNotConfigured", statusCode: 400 });
        }

        // Get file reference directly using configured field name
        const fileReference = getNestedValue(parentItem, pdfFieldName);

        // STEP 6: Load the PDF from storage by its tenant-scoped fileSystem record.
        // The reference's `url` is user-settable, so it is never fetched.
        const loaded = await loadReferencedPdf(fileReference, { tenantId, itemId }, {
            getDataFromDb: getDataFromDb<StoredFileRecord>,
            readStoredFile,
            models: basicModels,
            maxBytes: getMaxUploadBytes(),
        });

        if (!loaded.ok && loaded.reason === "not-found") {
            throw new UserFacingError({ key: "errors.pdfFileNotFound", args: { fieldName: pdfFieldName }, statusCode: 404 });
        }
        if (!loaded.ok && loaded.reason === "not-pdf") {
            throw new UserFacingError({ key: "errors.pdfInvalidMimeType", statusCode: 400 });
        }
        if (!loaded.ok) {
            throw new UserFacingError({ key: "errors.pdfDownloadFailed", statusCode: 413 });
        }

        const fileBuffer = loaded.buffer;

        // Validate PDF magic bytes
        if (!isValidPdfBuffer(fileBuffer)) {
            return {
                err: true,
                message: "Invalid PDF file format",
            };
        }

        // STEP 8: Extract text from PDF
        let pdfText: string;
        try {
            pdfText = await extractTextFromPdf(fileBuffer);
        } catch (error) {
            return {
                err: true,
                message: `Failed to extract text from PDF: ${
                    error instanceof Error ? error.message : "Unknown error"
                }`,
            };
        }

        // STEP 9: Apply extraction patterns
        const extractionPatterns: readonly ExtractionPattern[] =
            categoryConfig.pdfExtraction.patterns;

        const extractionResult = applyExtractionPatterns(
            pdfText,
            extractionPatterns,
            {
                includeRawText: false,
                throwOnRequiredMissing: false,
                maxTextLength: 1_000_000, // 1MB max
            }
        );

        // STEP 10: Update main item with extracted data
        if (Object.keys(extractionResult.mainItem).length !== 0) {
            await updateItemFromDb({
                id: itemId,
                category,
                data: extractionResult.mainItem,
                models: basicModels,
                modelKey: readModelKey(categoryConfig),
                filterValues: { ...itemFilter },
            });

            // Broadcast main item update
            const scopeField = categoryConfig?.data?.scopeField;

            if (scopeField && parentItem?.[scopeField]) {
                await broadcastRealtimeEvent({
                    event: "category:itemUpdated",
                    category,
                    itemId,
                    patch: extractionResult.mainItem,
                    tenantId,
                    targetUserTenantId: idToString(parentItem[scopeField]),
                });
            } else {
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category,
                    itemId,
                    tenantId,
                });
            }
        }

        // STEP 11: Run afterPdfExtraction hooks if they exist
        if (categoryConfig.afterPdfExtraction) {
            // Prepare values object with proper _id
            const valuesToPass = {
                ...parentItem,
                _id: (parentItem._id == null ? undefined : callToString(parentItem._id)) || parentItem._id,
                ...extractionResult.mainItem,
                extractedData: extractionResult,
            };


            // Broadcast callback for hook-created/updated items
            const broadcastCallback = async (args: HookBroadcastArgs) => {
                const hookCategoryConfig = allConfigs[args.category];
                const scopeField = hookCategoryConfig?.data?.scopeField;
                const scopeValue = scopeField ? readProperty(args.item, scopeField) : undefined;

                if (scopeField && scopeValue) {
                    await broadcastRealtimeEvent({
                        event: "category:itemUpdated",
                        category: args.category,
                        itemId: args.itemId,
                        patch: args.item,
                        tenantId: args.tenantId,
                        targetUserTenantId: idToString(scopeValue),
                    });
                } else {
                    await secureBroadcast({
                        event: "category:itemUpdated",
                        category: args.category,
                        itemId: args.itemId,
                        tenantId: args.tenantId,
                    });
                }
            };

            // Operation callback for executing database operations in hooks
            const operationCallback: HookWrite<HookWriteModels> = async (args) => {
                if (args.isUpdate) {
                    // Hook's full filter, pinned to the caller's tenant.
                    return await updateItemFromHook(args, tenantId);
                } else {
                    // For insert operations, use addItemToDb
                    return await addItemToDb(args);
                }
            };

            await runConfigActions({
                config: categoryConfig.afterPdfExtraction,
                values: valuesToPass,
                user: {
                    ...userToken,
                    userTenant: { ...userTenant },
                },
                cb: operationCallback,
                getCb: buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant)),
                models: basicModels,
                broadcastCb: broadcastCallback,
            });
        }

        // STEP 12: Return success
        const totalExtracted = extractionResult.extractedValues.filter(
            (v) => v.matched
        ).length;

        return {
            message: serverT("success.pdfExtractionComplete", { count: totalExtracted }),
            data: {
                extractedFields: Object.keys(extractionResult.mainItem),
                warnings: extractionResult.errors,
            },
        };
    } catch (error) {
        // Rethrow UserFacingError so apiHandler's catch translates it correctly.
        // Inner validation sites now throw UserFacingError; without this rethrow
        // they would land here and return error.message (empty for key-variant
        // UserFacingError). Pipeline errors (extractTextFromPdf, runConfigActions,
        // broadcasts) are still caught and returned as before.
        if (error instanceof UserFacingError) throw error;
        console.error("PDF extraction and update error:", error);
        return {
            err: true,
            message:
                error instanceof Error
                    ? error.message
                    : "An unexpected error occurred during PDF extraction",
        };
    }
}

// Export POST handler
export const POST = apiHandler(
    { POST: extractAndUpdateRoute },
    {
        auth: {
            action: "update",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: activeTenantIdFromBody,
        },
        rateLimit: {
            strategy: "fixed-window",
            prefix: "pdf-extract-and-update",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["userTenantId"],
        },
    },
);
