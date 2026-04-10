import type { Model } from "mongoose";

/**
 * Asserts that the given mongoose model has a compound index covering the
 * provided fields in the given order. Throws a descriptive error when the
 * index is missing.
 *
 * Platform invariant (see `CLAUDE.md`): every Mongo model must have a
 * compound index on `tenantId` + its primary query field. Integration tests
 * for new models should call this helper to prove the index exists —
 * otherwise a missing index only surfaces as a production slow-query
 * months later.
 *
 * The check uses `indexInformation` and compares the ordered key list, so
 * the order of `fields` matters: `["tenantId", "status"]` is NOT the same
 * index as `["status", "tenantId"]` for query planning.
 *
 * @param model  The mongoose model to inspect.
 * @param fields Ordered list of field names the compound index must cover.
 *
 * @example
 *   await verifyCompoundIndex(TenantModel, ["tenantId", "slug"]);
 */
export async function verifyCompoundIndex(
    model: Model<unknown>,
    fields: string[],
): Promise<void> {
    if (fields.length < 2) {
        throw new Error(
            `verifyCompoundIndex requires at least 2 fields; got ${fields.length}. ` +
                `Use a single-field index check for single-column indexes.`,
        );
    }

    // `indexInformation` returns a map of index name -> array of [field, direction] tuples.
    const info = (await model.collection.indexInformation()) as Record<
        string,
        Array<[string, number | string]>
    >;

    const target = fields.join(",");

    const matching = Object.entries(info).find(([, keyList]) => {
        if (!Array.isArray(keyList) || keyList.length !== fields.length) {
            return false;
        }
        const actual = keyList.map(([field]) => field).join(",");
        return actual === target;
    });

    if (!matching) {
        const existing = Object.entries(info)
            .map(
                ([name, keyList]) =>
                    `  ${name}: [${(Array.isArray(keyList) ? keyList : [])
                        .map(([f]) => f)
                        .join(", ")}]`,
            )
            .join("\n");
        throw new Error(
            `Expected compound index on [${fields.join(", ")}] for model ` +
                `"${model.modelName}" but none was found.\nExisting indexes:\n${existing}`,
        );
    }
}
