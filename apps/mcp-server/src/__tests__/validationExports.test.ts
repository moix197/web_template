import { describe, it, expect } from "vitest";
import { extractExports, extractFunctionSignature, getProject } from "../loaders/packageExtractor.js";
import { PACKAGE_REGISTRY } from "../loaders/packageRegistry.js";

// Regression: the extractor follows the barrel one level only and skips
// `export type {}`, so imported re-exports silently drop out of the index.
function validationExports() {
    const entry = PACKAGE_REGISTRY.find((e) => e.name === "@moix197/validation");
    if (!entry) throw new Error("@moix197/validation is not registered");
    return extractExports(entry.barrelPath, getProject());
}

// Cold start (first-use module transforms / ts-morph project build) is CPU-bound and slows several-fold under a parallel full-suite run; assertions are unchanged, only the 5s default is too tight.
describe("@moix197/validation export index", { timeout: 30_000 }, () => {
    it("indexes validateSafeObject, OptionsResolver, buildCategorySchema and InferCategoryValues", () => {
        const names = validationExports().map((e) => e.name);
        expect(names).toEqual(
            expect.arrayContaining([
                "validateSafeObject",
                "OptionsResolver",
                "buildCategorySchema",
                "InferCategoryValues",
            ]),
        );
    });

    it("extracts a function signature for validateSafeObject and buildCategorySchema", () => {
        const byName = new Map(validationExports().map((e) => [e.name, e]));
        for (const name of ["validateSafeObject", "buildCategorySchema"]) {
            const exported = byName.get(name);
            expect(exported, name).toBeDefined();
            if (exported) expect(extractFunctionSignature(exported)?.params.length, name).toBeGreaterThan(0);
        }
    });
});
