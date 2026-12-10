// GET /api/workspaceIndustries -> { industries }: the public "New workspace"
// industry select (publicIndustryOptions), computed on the server because
// ENABLED_INDUSTRIES is server-only (the client-evaluated tenants config
// lists every public industry). Any signed-in user; the same list the
// select enforcement on /api/create accepts.

import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { publicIndustryOptions } from "@/industries/industryOptions";

async function listPublicIndustries() {
    return { industries: publicIndustryOptions() };
}

export const GET = apiHandler(
    { GET: listPublicIndustries },
    { auth: { action: "read", systemRoles: ["owner", "user", "viewer"] } },
);
