// /dashboard/settings: an address for emails and public pages that don't know a
// workspace. Leads to the person's own settings, in the workspace they used last.
// The proxy asks for a sign-in first; the page behind it checks access itself.

import { NextResponse } from "next/server";
import { auth } from "@/lib/appAuth";
import { findSettingsPath } from "@/lib/settingsPath";
import { getSiteUrl } from "@/lib/siteUrl";
import { ensureSystemBootstrap } from "@/lib/systemBootstrap";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
    await ensureSystemBootstrap();
    const session = await auth();
    const path = await findSettingsPath(session?.user?.id);
    return NextResponse.redirect(new URL(path, getSiteUrl() ?? req.url), { headers: { "Cache-Control": "no-store" } });
}
