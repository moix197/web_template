import { getByPathStrict, readProperty } from "@moix197/helpers";
import type { RelatedSectionDef } from "@moix197/helpers";
import type { BulkFetchFn, BulkFetchRequest } from "../hooks/useBulkFetch";

/** The fields of a `forms.update.related` entry the prefetch reads. */
type PrefetchRelatedEntry = Pick<
    RelatedSectionDef,
    | "name"
    | "relatedValue"
    | "passedValue"
    | "showAtMain"
    | "showAtMainTop"
    | "aditionalDataForFetching"
>;

/**
 * The slice of a category config the prefetch reads. Callers hand it any
 * config map: the client config, the dashboard's `DashboardConfigMap`, or
 * base-ui's quick-menu config (whose `update` declares only `values`, not
 * read here; listed so that config is not rejected as sharing no field).
 */
type PrefetchCategoryConfig = {
    readonly forms?: {
        readonly update?: {
            readonly related?: readonly PrefetchRelatedEntry[];
            readonly values?: unknown;
        };
    };
};

/** Category name -> the config slice the prefetch reads. */
type PrefetchConfigMap = Readonly<
    Record<string, PrefetchCategoryConfig | undefined>
>;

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
    options: {
        category: string;
        /** The list row (server JSON); its `_id` and `passedValue` paths are read. */
        item: unknown;
        config: PrefetchConfigMap | null | undefined;
    },
): void {
    const { category, item, config } = options;

    const itemId = readProperty(item, "_id");
    if (!category || !itemId) return;

    let mainRequest: BulkFetchRequest;
    let relatedRequests: BulkFetchRequest[];
    try {
        mainRequest = buildMainRequest(category, itemId);
        relatedRequests = buildRelatedRequests(category, item, itemId, config);
    } catch (error) {
        console.error("prefetchItemBundle: failed to build requests", error);
        return;
    }

    void bulkFetch([mainRequest, ...relatedRequests]);
}

function buildMainRequest(
    category: string,
    itemId: unknown,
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
    item: unknown,
    itemId: unknown,
    config: PrefetchConfigMap | null | undefined,
): BulkFetchRequest[] {
    const related = config?.[category]?.forms?.update?.related;
    if (!Array.isArray(related)) return [];
    // Array.isArray narrows to any[]; restore the declared element type.
    const relatedEntries: readonly PrefetchRelatedEntry[] = related;

    const requests: BulkFetchRequest[] = [];
    for (const r of relatedEntries) {
        if (!r?.showAtMain && !r?.showAtMainTop) continue;

        let filterValue: unknown;
        if (r.passedValue) {
            filterValue = getByPathStrict(item, r.passedValue);
            if (filterValue == null || filterValue === "") continue;
        } else {
            filterValue = itemId;
        }

        // Same parent context the detail page sends (useRelatedItemsData), so
        // parent-scoped grants (e.g. tasks -> comments) resolve on prefetch.
        requests.push({
            category: r.name,
            filters: {
                // `String(undefined)` mirrors the key a missing `relatedValue` produces.
                [String(r.relatedValue)]: filterValue,
                ...(r.aditionalDataForFetching || {}),
            },
            parentCategory: category,
            parentItemId: String(itemId),
        });
    }
    return requests;
}
