import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { executeImport } from "@moix197/data-importer/server";
import type { ImportConfig, ImportRecord } from "@moix197/data-importer";
import { weddingVideographyImportConfig } from "@/data/importConfigs/weddingVideography";
import { contactsImportConfig } from "@/data/importConfigs/contacts";
import { plansImportConfig } from "@/data/importConfigs/plans";
import { addonsImportConfig } from "@/data/importConfigs/addons";

const importConfigs: Record<string, ImportConfig> = {
    wedding_videography: weddingVideographyImportConfig,
    contacts: contactsImportConfig,
    plans: plansImportConfig,
    addons: addonsImportConfig,
};

interface ImportRequestBody {
    records: ImportRecord[];
    activeTenant: { _id: string };
    continueOnError?: boolean;
    dryRun?: boolean;
    configKey?: string;
}

async function importRoute(req: Request) {
    const ctx = getRequestContext();
    const body = ctx.body as ImportRequestBody;
    const { userTenant } = ctx;

    const configKey = body.configKey ?? userTenant?.tenantId?.industry;
    const config = importConfigs[configKey ?? ""];

    if (!config) {
        throw new UserFacingError({ key: "errors.importConfigNotFound", args: { key: configKey || "(none)" }, statusCode: 400 });
    }

    if (!Array.isArray(body.records) || body.records.length === 0) {
        throw new UserFacingError({ key: "errors.importRecordsRequired", statusCode: 400 });
    }

    // Forward the caller's auth headers so each internal fetch is authenticated
    const authHeaders: Record<string, string> = {};
    const authorization = req.headers.get("authorization");
    const cookie = req.headers.get("cookie");
    if (authorization) authHeaders["authorization"] = authorization;
    if (cookie) authHeaders["cookie"] = cookie;

    const baseUrl = process.env.NEXTAUTH_URL ?? "http://localhost:3000";

    const result = await executeImport(body.records, config, {
        baseUrl,
        authHeaders,
        tenantId: body.activeTenant._id,
        continueOnError: body.continueOnError ?? false,
        dryRun: body.dryRun ?? false,
    });

    return { err: false, message: "Import complete", value: result };
}

export const POST = apiHandler(
    { POST: importRoute },
    {
        auth: {
            action: "create",
            systemRoles: ["owner"],
            requiredPermissions: [],
            tenantIdFrom: (ctx) =>
                (ctx.body as ImportRequestBody | null)?.activeTenant?._id,
        },
        rateLimit: {
            strategy: "token-bucket",
            limit: 3,
            windowMs: 0,
            burst: 3,
            rate: 1,
            keyBy: ["userTenantId"],
        },
    },
);
