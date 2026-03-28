import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db/server";

async function getSystemData(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const { category } = paramsObject;

    const validSystemCategories = [
        "plans",
        "paymentMethods",
        "merchantAccounts",
    ];

    if (!validSystemCategories.includes(category)) {
        throw new UserFacingError("Invalid category provided");
    }

    const dataFromDb = await getDataFromDb({
        category,
        data: { tenantId: process.env.SYSTEM_TENANT_ID },
        models: basicModels,
    });

    return {
        result: {
            message: `${paramsObject.category} data retrieved successfully`,
            value: dataFromDb || [],
        },
    };
}

export const GET = apiHandler({ GET: getSystemData });
