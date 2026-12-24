import { Suspense } from "react";
import { headers } from "next/headers";
import { REQUEST_PATH_HEADER } from "@moix197/auth/src/requestPath";
import { DashboardFrameSkeleton } from "@/components/dashboard/DashboardFrameSkeleton";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { preloadDashboard, singleWorkspacePath } from "@/lib/dashboardPreload";

// The page carries the signed-in user's data: never prerendered or cached.
export const dynamic = "force-dynamic";

/**
 * Moves on to `path` as soon as the browser reads this HTML. `redirect()` can't:
 * part of the page is already sent, so it would wait for a 1 s refresh. If the
 * script doesn't run, `DashboardContext` still opens the workspace itself.
 */
function OpenPathNow({ path }: Readonly<{ path: string }>) {
    // JSON leaves "<" as it is; escaped, no value can close the script tag.
    const target = JSON.stringify(path).replace(/</g, "\\u003c");
    return <script dangerouslySetInnerHTML={{ __html: `location.replace(${target})` }} />;
}

async function SeededDashboard({ children }: Readonly<{ children: React.ReactNode }>) {
    const requestHeaders = await headers();
    const seed = await preloadDashboard(requestHeaders);
    const onlyWorkspace = singleWorkspacePath(requestHeaders.get(REQUEST_PATH_HEADER), seed);
    return (
        <>
            {onlyWorkspace && <OpenPathNow path={onlyWorkspace} />}
            <DashboardShell seed={seed}>{children}</DashboardShell>
        </>
    );
}

export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
        <Suspense fallback={<DashboardFrameSkeleton />}>
            <SeededDashboard>{children}</SeededDashboard>
        </Suspense>
    );
}
