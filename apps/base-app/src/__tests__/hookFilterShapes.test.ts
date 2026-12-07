/**
 * Hook `updateItem` / `deleteItem` filters in every config must be plain field
 * references or scalar literals: resolveHookFilter rejects operators and arrays,
 * so such a hook would always throw (the old subscriptions afterNew did).
 */
import { describe, it, expect } from "vitest";
import { basicConfigs } from "@/data/config/configs";
import subscriptions from "@/data/config/subscriptions";

type Hook = { type?: string; filter?: Record<string, unknown> };
type HookedConfig = {
    beforeNew?: Hook[];
    afterNew?: Hook[];
    afterDelete?: Hook[];
    afterPdfExtraction?: Hook[];
    forms?: { update?: { beforeUpdate?: Hook[]; afterUpdate?: Hook[] } };
};

function hookLists(config: unknown): Hook[] {
    const cfg = config as HookedConfig | undefined;
    return [
        ...(cfg?.beforeNew ?? []),
        ...(cfg?.afterNew ?? []),
        ...(cfg?.afterDelete ?? []),
        ...(cfg?.afterPdfExtraction ?? []),
        ...(cfg?.forms?.update?.beforeUpdate ?? []),
        ...(cfg?.forms?.update?.afterUpdate ?? []),
    ];
}

const isScalar = (v: unknown) => ["string", "number", "boolean"].includes(typeof v);

describe("config hook filters", () => {
    it("never use operator or array values", () => {
        const bad: string[] = [];
        for (const [name, cfg] of Object.entries(basicConfigs as Record<string, unknown>)) {
            for (const hook of hookLists(cfg)) {
                for (const [key, value] of Object.entries(hook.filter ?? {})) {
                    if (!isScalar(value)) bad.push(`${name}.${hook.type}.filter.${key}`);
                }
            }
        }
        expect(bad).toEqual([]);
    });

    it("subscriptions has no afterNew (owned by @moix197/payments)", () => {
        expect((subscriptions as HookedConfig).afterNew).toBeUndefined();
    });
});
