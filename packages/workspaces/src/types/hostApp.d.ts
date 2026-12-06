// Contract this package expects from the host app: "@/*" resolves to the app's
// src folder at build time (Next.js), so declare the modules used from it.
declare module "@/RealtimeDashboardBrige" {
    import type { ComponentType } from "react";

    const RealtimeDashboardBridge: ComponentType<{
        tenantId?: string | null;
    }>;
    export default RealtimeDashboardBridge;
}
