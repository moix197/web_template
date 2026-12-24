import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { getRequestContext } from "@moix197/next-server";
import { Types } from "mongoose";
import AiEmailDraft from "@/data/models/AiEmailDraft.model";

type GroupBy = "intent" | "model" | "day";

/** `$match` stage: tenant plus an optional `createdAt` range. */
interface TokenUsageMatch {
    tenantId: Types.ObjectId;
    createdAt?: { $gte?: Date; $lte?: Date };
}

/** One `$group` output row of the pipeline below. */
interface TokenUsageGroupRow {
    _id: string;
    totalTokens: number;
    classificationTokens: number;
    draftTokens: number;
    count: number;
}

interface TokenUsageResponse {
    groupBy: GroupBy;
    tenantId: string;
    rows: Array<Omit<TokenUsageGroupRow, "_id"> & { group: string }>;
}

function buildGroupId(groupBy: GroupBy): Record<string, unknown> {
    if (groupBy === "model") return { $ifNull: ["$llmModel", "unknown"] };
    if (groupBy === "day") return { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } };
    return { $ifNull: ["$intent", "unknown"] };
}

async function getAiTokenUsage(): Promise<TokenUsageResponse> {
    const ctx = getRequestContext();
    const { searchParams } = ctx;
    const userTenant = requireRouteUserTenant(ctx);
    const startDateParam = searchParams.get("startDate");
    const endDateParam = searchParams.get("endDate");
    // Unchecked query value: any other one groups by intent and is echoed back.
    const groupBy = (searchParams.get("groupBy") ?? "intent") as GroupBy;

    const tenantId = userTenant.tenantId._id.toString();

    const matchStage: TokenUsageMatch = {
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

    const results = await AiEmailDraft.aggregate<TokenUsageGroupRow>(pipeline);

    return {
        groupBy,
        tenantId,
        // UTC day grouping — timezone-aware grouping is deferred
        rows: results.map((r) => ({
            group: r._id,
            totalTokens: r.totalTokens,
            classificationTokens: r.classificationTokens,
            draftTokens: r.draftTokens,
            count: r.count,
        })),
    };
}

export const GET = apiHandler(
    { GET: getAiTokenUsage },
    {
        auth: {
            action: "read",
            systemRoles: ["owner"],
            requiredPermissions: ["aiEmailDrafts:read"],
            tenantIdFrom: "query.tenantId",
        },
    },
);
