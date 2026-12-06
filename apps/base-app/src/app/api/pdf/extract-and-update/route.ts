import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { requireUserWithRole } from "@moix197/web_auth";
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
import {
    buildTenantItemFilter,
    findTenantItem,
    getMembershipTenantId,
} from "@moix197/server-helpers";

async function extractAndUpdateRoute(req: Request): Promise<any> {
    try {
        // Parse request body
        const body = await req.json();
        const { itemId, category } = body;

        // Validate required fields
        if (!itemId || !category) {
            throw new UserFacingError("Missing required fields: itemId and category");
        }

        // STEP 1: Authenticate user with granular permissions
        const { userToken, userTenant } = await requireUserWithRole({
            req,
            allowedSystemRoles: ["owner", "user"],
            requiredPermissions: [`${category}:update`],
            models: basicModels,
            action: "update",
            category: "userTenants",
            data: { tenantId: body?.activeTenant?._id },
            secret: process.env.NEXTAUTH_SECRET!,
            populate: { path: "tenantId" },
        });

        if (!userTenant) {
            return {
                err: true,
                message: "Authentication failed",
            };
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
            return {
                err: true,
                message: "Item not found",
                statusCode: 404,
            };
        }

        // STEP 3: Get config for this category
        const tenantIndustry = userTenant.tenantId?.industry || null;
        const allConfigs = getConfigByCategory(tenantIndustry);
        const categoryConfig = allConfigs[category];

        if (!categoryConfig) {
            return {
                err: true,
                message: `Config not found for category: ${category}`,
            };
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
            return {
                err: true,
                message: "You don't have permission to update this item",
                statusCode: 403,
            };
        }

        // STEP 5: Validate extraction is enabled

        if (!categoryConfig?.pdfExtraction?.patterns) {
            return {
                err: true,
                message: "PDF extraction is not configured for this category",
            };
        }

        // STEP 5: Get PDF field name from config (NEVER trust frontend)
        const pdfFieldName = categoryConfig?.pdfExtraction?.fieldName;

        if (!pdfFieldName) {
            return {
                err: true,
                message:
                    "PDF extraction field not configured for this category",
                statusCode: 400,
            };
        }

        // Get file reference directly using configured field name
        const fileReference = getNestedValue(parentItem, pdfFieldName);

        if (!fileReference?.url) {
            return {
                err: true,
                message: `No PDF file found at field: ${pdfFieldName}`,
                statusCode: 404,
            };
        }

        // Validate it's a PDF (use fileReference directly, no DB call needed)
        if (fileReference.mimeType !== "application/pdf") {
            return {
                err: true,
                message:
                    "File is not a PDF document. Only PDF files can be extracted.",
            };
        }

        // STEP 6: Download PDF file from URL
        const fileResponse = await fetch(fileReference.url);

        if (!fileResponse.ok) {
            return {
                err: true,
                message: "Failed to download file from storage",
            };
        }

        const fileBuffer = Buffer.from(await fileResponse.arrayBuffer());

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
            const webhookTenantId = body?.activeTenant?._id || userTenant?.tenantId?._id?.toString();
            const scopeField = categoryConfig?.data?.scopeField;

            if (scopeField && parentItem?.[scopeField]) {
                await broadcastRealtimeEvent({
                    event: "category:itemUpdated",
                    category,
                    itemId,
                    patch: extractionResult.mainItem,
                    tenantId: webhookTenantId || "",
                    targetUserTenantId: parentItem[scopeField],
                });
            } else {
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category,
                    itemId,
                    tenantId: webhookTenantId || "",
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

            const webhookTenantId = body?.activeTenant?._id || userTenant?.tenantId?._id?.toString();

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
                            data: { scopeId: resolvedFilter.scopeId },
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
            err: false,
            message: `Successfully extracted and updated ${totalExtracted} field(s) from PDF`,
            data: {
                extractedFields: Object.keys(extractionResult.mainItem),
                warnings: extractionResult.errors,
            },
        };
    } catch (error) {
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
export const POST = apiHandler({ POST: extractAndUpdateRoute });
