import type { BulkFetchFn, BulkFetchRequest } from "../hooks/useBulkFetch";

// Collapses a hover-prefetch for one item (main item + all `showAtMain` /
// `showAtMainTop` related items) into a single `bulkFetch` POST instead of
// N parallel `getAllItems` calls.
//
// Fire-and-forget: the helper is synchronous from the caller's perspective.
// It does not return a Promise and must not be awaited. The `bulkFetch`
// Promise is intentionally discarded so hover handlers — which are not
// `async` — can call it inline. `bulkFetch` itself already swallows
// per-entry errors and resolves cleanly on transport failure, so wrapping
// the call site is unnecessary.
//
// The builders are wrapped in a single try/catch so a malformed config
// (e.g. a getter that throws on `.forms`) short-circuits the entire call
// — no partial bulk request is sent.
export function prefetchItemBundle(
    bulkFetch: BulkFetchFn,
    options: { category: string; itemId: string; config: any },
): void {
    const { category, itemId, config } = options;

    if (!category || !itemId) return;

    let mainRequest: BulkFetchRequest;
    let relatedRequests: BulkFetchRequest[];
    try {
        mainRequest = buildMainRequest(category, itemId);
        relatedRequests = buildRelatedRequests(category, itemId, config);
    } catch (error) {
        console.error("prefetchItemBundle: failed to build requests", error);
        return;
    }

    void bulkFetch([mainRequest, ...relatedRequests]);
}

function buildMainRequest(
    category: string,
    itemId: string,
): BulkFetchRequest {
    return { category, filters: { _id: itemId } };
}

// Note: `aditionalDataForFetching` is a codebase typo — read it verbatim.
// Correcting it would silently break every config that uses the field.
//
// Entries with `passedValue` are skipped: their filter value is derived
// from `parentItemData` at render time, which hover context cannot
// resolve. Speculating a filter here would miss the cache on the detail
// page anyway.
function buildRelatedRequests(
    category: string,
    itemId: string,
    config: any,
): BulkFetchRequest[] {
    const related = config?.[category]?.forms?.update?.related;
    if (!Array.isArray(related)) return [];

    return related
        .filter(
            (r: any) =>
                (r?.showAtMain || r?.showAtMainTop) && !r?.passedValue,
        )
        .map((r: any) => ({
            category: r.name,
            filters: {
                [r.relatedValue]: itemId,
                ...(r.aditionalDataForFetching || {}),
            },
        }));
}
