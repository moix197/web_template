/**
 * The standalone reader (/books/[itemId]) has no tenant in its URL, and
 * /api/getData only reads within a tenant the caller belongs to. So we ask
 * each of the caller's workspaces in turn until one returns the book.
 * The server enforces membership and tenant scoping on every request.
 */
export async function findBookInUserTenants<T = unknown>({
    tenants,
    fetchBook,
}: {
    tenants: Array<{ _id?: unknown }>;
    fetchBook: (activeTenantId: string) => Promise<T | null | undefined>;
}): Promise<T | null> {
    for (const tenant of tenants ?? []) {
        const tenantId = tenant?._id != null ? String(tenant._id) : "";
        if (!tenantId) continue;
        const book = await fetchBook(tenantId);
        if (book) return book;
    }
    return null;
}
