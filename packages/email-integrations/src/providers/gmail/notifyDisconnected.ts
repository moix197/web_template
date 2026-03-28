export interface NotifyDisconnectedDeps {
    getDataFromDb: Function;
    sendEmails: Function;
    models: any;
}

export async function notifyDisconnected(
    tenantId: string,
    email: string,
    deps: NotifyDisconnectedDeps
): Promise<void> {
    try {
        const { getDataFromDb, sendEmails, models } = deps;

        const owners = await getDataFromDb({
            category: "userTenants",
            data: { tenantId, role: "owner" },
            models,
        });

        if (!owners || owners.length === 0) {
            console.warn(`[notifyDisconnected] No owner found for tenant ${tenantId}`);
            return;
        }

        const ownerUserTenantId = owners[0]._id.toString();

        await sendEmails({
            recipients: [ownerUserTenantId],
            subject: "Gmail connection disconnected",
            body: `<p>Your Gmail account <strong>${email}</strong> has been disconnected from the platform due to an authentication error. Please reconnect it from your dashboard.</p>`,
            strategy: "sequential",
            models,
        });
    } catch (err) {
        console.error("[notifyDisconnected] Error:", err);
        // Best-effort notification — do not propagate
    }
}
