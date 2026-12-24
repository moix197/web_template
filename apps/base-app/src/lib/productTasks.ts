/** What core hands to the product's jobs and migrations. Server-only. */
import type { ProductTaskContext } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";

export function productTaskContext(): ProductTaskContext {
    // eslint-disable-next-line no-restricted-syntax -- mongoose models of different documents share no usable type
    const models = basicModels as unknown as ProductTaskContext["models"];
    return {
        models,
        model: (category) => {
            const found = Object.hasOwn(models, category) ? models[category] : undefined;
            if (!found) throw new Error(`packages/product: there is no data model "${category}"`);
            return found;
        },
    };
}
