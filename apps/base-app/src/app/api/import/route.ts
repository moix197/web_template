import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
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
    const body = (await req.json()) as ImportRequestBody;

    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        requiredPermissions: [],
        models: basicModels,
        action: "create",
        category: "userTenants",
        data: { tenantId: body?.activeTenant?._id },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: { path: "tenantId" },
    });

    const configKey = body.configKey ?? userTenant?.tenantId?.industry;
    const config = importConfigs[configKey ?? ""];

    if (!config) {
        return {
            err: true,
            message: `No import config found for key/industry: ${configKey || "(none)"}`,
        };
    }

    if (!Array.isArray(body.records) || body.records.length === 0) {
        return { err: true, message: "records must be a non-empty array" };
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

export const POST = apiHandler({ POST: importRoute });
