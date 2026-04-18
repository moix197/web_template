import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { fetchCategoryData, resolveAuth } from "./fetchers";

async function getDataRoute(req: Request): Promise<any> {
    const { searchParams } = new URL(req.url);
    const paramsObject = Object.fromEntries(searchParams.entries());
    const {
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
    } = paramsObject;

    if (!category) {
        return {
            result: {
                message: "Category is required",
                value: [],
                allowed: false,
            },
        };
    }

    const { userToken, userTenant } = await resolveAuth(req, paramsObject);

    const { value, allowed, message } = await fetchCategoryData({
        category,
        data,
        activeTenantId,
        filters,
        parentItemId,
        parentCategory,
        userToken,
        userTenant,
    });

    return { result: { message, value, allowed } };
}

export const GET = apiHandler({ GET: getDataRoute });
