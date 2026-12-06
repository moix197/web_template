import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db/server";
import { toPublicMerchantAccount } from "@moix197/payments/server";

// Unauthenticated endpoint: every category here is readable by anyone, so each
// one needs a projection that drops secrets. Don't add categories without one.
const PUBLIC_SYSTEM_PROJECTIONS: Record<string, (item: any) => any> = {
    plans: (item) => item,
    merchantAccounts: toPublicMerchantAccount,
};

async function getSystemData(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get("category") ?? "";

    if (!Object.hasOwn(PUBLIC_SYSTEM_PROJECTIONS, category)) {
        throw new UserFacingError("Invalid category provided");
    }

    const systemTenantId = process.env.SYSTEM_TENANT_ID;
    if (!systemTenantId) {
        throw new Error("SYSTEM_TENANT_ID is not configured");
    }

    const dataFromDb = await getDataFromDb({
        category,
        data: { tenantId: systemTenantId },
        models: basicModels,
    });

    return {
        result: {
            message: `${category} data retrieved successfully`,
            value: (dataFromDb || []).map(PUBLIC_SYSTEM_PROJECTIONS[category]),
        },
    };
}

export const GET = apiHandler({ GET: getSystemData });
