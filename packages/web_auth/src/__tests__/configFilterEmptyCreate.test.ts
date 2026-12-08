/**
 * A config with `forms.create: []` (invoices) has no create-form fields:
 * `[].values` is `Array.prototype.values`, which must never be filtered or
 * returned as a field list.
 */
import { describe, it, expect } from "vitest";
import { setAuthConfig } from "../../config";
import { filterConfigsForUser, type FilterableCategoryConfig } from "../server/configFilter";

const registry = {
    test: {
        restricted: {
            key: "restricted",
            permissions: ["plans:read", "plans:create"],
            fieldPermissions: { plans: { create: ["name"] } },
        },
    },
};

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: registry,
    secret: "",
});

const plansConfig: FilterableCategoryConfig = {
    forms: {
        create: [],
        update: { values: [{ name: "name" }, { name: "price" }] },
    },
};

describe("filterConfigsForUser with forms.create: []", () => {
    it("yields no create fields for a role with a restricted create whitelist, without throwing", () => {
        const filter = () => filterConfigsForUser({ plans: plansConfig }, "restricted", "test", registry);

        expect(filter).not.toThrow();
        const result = filter().plans as FilterableCategoryConfig;
        expect(result.forms).toBeDefined();
        expect(result.forms?.new).toBeUndefined();
    });
});
