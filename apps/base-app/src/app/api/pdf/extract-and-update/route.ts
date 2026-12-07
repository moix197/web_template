import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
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
import { getNestedValue, broadcastRealtimeEvent } from "@moix197/helpers";
import { runConfigActions } from "@moix197/helpers/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { getConfigByCategory } from "@/data/config/configs";
import { getMaxUploadBytes, readStoredFile } from "@moix197/file_explorer";
import { loadReferencedPdf } from "@/lib/loadReferencedPdf";
import {
    buildTenantItemFilter,
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers";

interface ExtractAndUpdateRequestBody {
    itemId: string;
    category: string;
    activeTenant?: { _id?: string };
}

async function extractAndUpdateRoute(): Promise<any> {
    try {
        const ctx = getRequestContext();
        const body = ctx.body as ExtractAndUpdateRequestBody;
        const { itemId, category } = body;
        const userToken = ctx.userToken as any;
        const { userTenant } = ctx;

        // Validate required fields
        if (!itemId || !category) {
            throw new UserFacingError({ key: "errors.pdfMissingRequiredFields", statusCode: 400 });
        }

        // STEP 2: Get item directly using provided category
        const tenantId = getMembershipTenantId(userTenant);
        const parentItem = await findTenantItem({
            category,
            id: itemId,
            tenantId,
            userId: userToken?.id,
            models: basicModels,
            getDataFromDb,
        });

        if (!parentItem) {
            throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
        }

        // STEP 3: Get config for this category
        const tenantIndustry = userTenant.tenantId?.industry || null;
        const allConfigs = getConfigByCategory(tenantIndustry);
        const categoryConfig = allConfigs[category];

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
            getDataFromDb,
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
        const extractionPatterns: ExtractionPattern[] =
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
                filterValues: buildTenantItemFilter({
                    category,
                    id: itemId,
                    tenantId,
                    userId: userToken?.id,
                }),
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
                    targetUserTenantId: parentItem[scopeField],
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
                _id: parentItem._id?.toString() || parentItem._id,
                ...extractionResult.mainItem,
                extractedData: extractionResult,
            };


            // Broadcast callback for hook-created/updated items
            const broadcastCallback = async (args: {
                category: string;
                itemId: string;
                item: any;
                tenantId: string;
            }) => {
                const hookCategoryConfig = allConfigs[args.category];
                const scopeField = hookCategoryConfig?.data?.scopeField;

                if (scopeField && args.item?.[scopeField]) {
                    await broadcastRealtimeEvent({
                        event: "category:itemUpdated",
                        category: args.category,
                        itemId: args.itemId,
                        patch: args.item,
                        tenantId: args.tenantId,
                        targetUserTenantId: args.item[scopeField],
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
            const operationCallback = async (args: any) => {
                if (args.isUpdate) {
                    // For update operations, use updateItemFromDb
                    const { category, data, models, filter } = args;
                    const modelKey = args.modelKey || category;

                    // WORKAROUND: If filter is empty, manually resolve it
                    // The config has filter: { scopeId: "_id" } which should be resolved by runConfigActions
                    // but it's coming through empty, so we resolve it manually

                    let resolvedFilter = filter;

                    if (
                        Object.keys(filter).length === 0 &&
                        category === "weddings"
                    ) {
                        resolvedFilter = { scopeId: valuesToPass._id };

                        console.log(
                            "Manually resolved filter:",
                            resolvedFilter
                        );
                    }

                    // Check if we have a direct _id or need to find by other fields
                    let targetId = resolvedFilter._id;

                    // If no direct _id but we have scopeId filter, find the wedding
                    if (!targetId && resolvedFilter.scopeId) {
                        const foundItem = await checkIfItemExistsOnDb({
                            category,
                            data: { scopeId: resolvedFilter.scopeId, tenantId },
                            models,
                            modelKey,
                        });

                        if (foundItem) {
                            targetId = foundItem._id;
                        } else {
                            console.error(
                                `No ${category} found with scopeId:`,
                                resolvedFilter.scopeId
                            );
                            throw new Error(
                                `No ${category} found with scopeId: ${resolvedFilter.scopeId}`
                            );
                        }
                    }

                    if (!targetId) {
                        console.error("No target ID found for update");
                        throw new Error(
                            "No target ID found for update operation"
                        );
                    }

                    return await updateItemFromDb({
                        id: targetId.toString(),
                        category,
                        data,
                        models,
                        modelKey,
                        filterValues: buildTenantItemFilter({
                            category,
                            id: targetId.toString(),
                            tenantId,
                            userId: userToken?.id,
                        }),
                    });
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
                getCb: checkIfItemExistsOnDb as any,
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
            tenantIdFrom: (ctx) =>
                (ctx.body as ExtractAndUpdateRequestBody | null)?.activeTenant?._id,
        },
        rateLimit: {
            strategy: "fixed-window",
            limit: 5,
            windowMs: 60_000,
            keyBy: ["userTenantId"],
        },
    },
);
