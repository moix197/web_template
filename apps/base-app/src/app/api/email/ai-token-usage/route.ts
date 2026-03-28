import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import { Types } from "mongoose";
import AiEmailDraft from "@/data/models/AiEmailDraft.model";

type GroupBy = "intent" | "model" | "day";

function buildGroupId(groupBy: GroupBy): Record<string, any> {
    if (groupBy === "model") return { $ifNull: ["$llmModel", "unknown"] };
    if (groupBy === "day") return { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } };
    return { $ifNull: ["$intent", "unknown"] };
}

async function getAiTokenUsage(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const tenantIdFromUrl = searchParams.get("tenantId");
    const startDateParam = searchParams.get("startDate");
    const endDateParam = searchParams.get("endDate");
    const groupBy = (searchParams.get("groupBy") ?? "intent") as GroupBy;

    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        requiredPermissions: ["aiEmailDrafts:read"],
        models: basicModels,
        action: "read",
        category: "userTenants",
        data: { ...(tenantIdFromUrl ? { tenantId: tenantIdFromUrl } : {}) },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: { path: "tenantId" },
    });

    const tenantId = userTenant.tenantId._id.toString();

    const matchStage: Record<string, any> = {
        tenantId: new Types.ObjectId(tenantId),
    };
    if (startDateParam) matchStage.createdAt = { ...matchStage.createdAt, $gte: new Date(startDateParam) };
    if (endDateParam) matchStage.createdAt = { ...matchStage.createdAt, $lte: new Date(endDateParam) };

    const pipeline = [
        { $match: matchStage },
        {
            $group: {
                _id: buildGroupId(groupBy),
                totalTokens: { $sum: { $ifNull: ["$llmTokensUsed", 0] } },
                classificationTokens: { $sum: { $ifNull: ["$llmClassificationTokens", 0] } },
                draftTokens: { $sum: { $ifNull: ["$llmDraftTokens", 0] } },
                count: { $sum: 1 },
            },
        },
        { $sort: { totalTokens: -1 as const } },
    ];

    const results = await AiEmailDraft.aggregate(pipeline);

    return {
        groupBy,
        tenantId,
        // UTC day grouping — timezone-aware grouping is deferred
        rows: results.map((r: any) => ({
            group: r._id,
            totalTokens: r.totalTokens,
            classificationTokens: r.classificationTokens,
            draftTokens: r.draftTokens,
            count: r.count,
        })),
    };
}

export const GET = apiHandler({ GET: getAiTokenUsage });
