import { describe, it, expect } from "vitest";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import queueJobHistory from "../data/config/queueJobHistory";

const validFields = queueJobHistory.forms.create.values;
const configs = { queueJobHistory };

function validateRecord(values: Record<string, unknown>) {
    return validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs,
        category: "queueJobHistory",
        values,
        validFields,
        valueType: "create",
    });
}

const base = { jobId: "42", queueName: "email", status: "completed" };

describe("queueJobHistory config validation", () => {
    it("records a realistic nested job payload containing arrays", () => {
        const jobData = {
            tenantId: "507f1f77bcf86cd799439011",
            recipients: [{ name: "A", address: { city: "X", geo: { lat: 1, lng: 2 } } }, "b@c.d"],
            options: { retry: { attempts: 3, backoff: { type: "exp", delays: [1, 2, 3] } } },
        };
        const returnValue = { sent: [{ id: 1, meta: { tags: ["a", "b"] } }], failed: [] };

        const result = validateRecord({ ...base, jobData, returnValue });

        expect(result).toEqual(expect.objectContaining({ jobData, returnValue }));
    });

    it("still rejects operator and prototype keys in job payloads", () => {
        expect(() => validateRecord({ ...base, jobData: { items: [{ $where: "1" }] } })).toThrow();
        expect(() => validateRecord({ ...base, jobData: JSON.parse('{"a":{"__proto__":{"x":1}}}') })).toThrow();
    });

    it("still enforces the size cap on job payloads", () => {
        const huge = { rows: Array.from({ length: 3000 }, (_, i) => `row-${i}`) };
        expect(() => validateRecord({ ...base, jobData: huge })).toThrow();
    });

    it("keeps the default depth limit of 3 for user-submitted object fields", async () => {
        const { default: userPreferences } = await import("../data/config/userPreferences");
        const fields = userPreferences.forms.create.values;
        const run = (preferences: unknown) =>
            validateValuesFromDataModelAndReturnOnlyValidOnes({
                configs: { userPreferences },
                category: "userPreferences",
                values: { preferences },
                validFields: fields,
                valueType: "create",
            });
        expect(() => run({ a: { b: { c: { x: 1 } } } })).not.toThrow();
        expect(() => run({ a: { b: { c: { d: { x: 1 } } } } })).toThrow();
    });
});
