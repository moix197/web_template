import { getByPath } from "@moix197/helpers";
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
//
// Accepts the full list-row `item` object (not just `_id`) so that
// `passedValue`-dependent related entries can be resolved at hover time
// via `getByPath(item, r.passedValue)`. The list-row document is
// structurally identical to the `parentItemData` the detail page will
// compute filters against, so resolved values produce matching cache
// keys. See `buildRelatedRequests` for the projection-coupling caveat.
export function prefetchItemBundle(
    bulkFetch: BulkFetchFn,
    options: { category: string; item: any; config: any },
): void {
    const { category, item, config } = options;

    if (!category || !item?._id) return;

    let mainRequest: BulkFetchRequest;
    let relatedRequests: BulkFetchRequest[];
    try {
        mainRequest = buildMainRequest(category, item._id);
        relatedRequests = buildRelatedRequests(category, item, config);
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
// `passedValue` entries are resolved against the list-row `item` via
// `getByPath`. The list row and the detail page's `parentItemData` are
// the same document, so the resolved value matches the filter the detail
// page will build in `useRelatedItemsData` — cache keys align.
//
// **Projection-coupling caveat:** this assumes list queries return every
// field any `passedValue` references. Today that's true in this codebase
// (list reads return full documents). If a category ever adds a list
// projection that drops a `passedValue`-referenced field, `getByPath`
// returns `undefined` and we SKIP the entry rather than fall back to
// `item._id`. Falling back would produce a cache key that doesn't match
// what the detail page computes from the full doc, wasting the request.
// Missing a prefetch is strictly cheaper than a stored-but-never-read
// cache entry.
function buildRelatedRequests(
    category: string,
    item: any,
    config: any,
): BulkFetchRequest[] {
    const related = config?.[category]?.forms?.update?.related;
    if (!Array.isArray(related)) return [];

    const requests: BulkFetchRequest[] = [];
    for (const r of related) {
        if (!r?.showAtMain && !r?.showAtMainTop) continue;

        let filterValue: any;
        if (r.passedValue) {
            filterValue = getByPath(item, r.passedValue);
            if (filterValue == null || filterValue === "") continue;
        } else {
            filterValue = item._id;
        }

        // Same parent context the detail page sends (useRelatedItemsData), so
        // parent-scoped grants (e.g. tasks -> comments) resolve on prefetch.
        requests.push({
            category: r.name,
            filters: {
                [r.relatedValue]: filterValue,
                ...(r.aditionalDataForFetching || {}),
            },
            parentCategory: category,
            parentItemId: String(item._id),
        });
    }
    return requests;
}
