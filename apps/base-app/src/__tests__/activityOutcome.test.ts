import { describe, it, expect, vi } from "vitest";
import { activityOutcomeFromStatus, ActivityOutcomeValues } from "@moix197/helpers/src/types/statusTypes";
import { readCreateFormFields } from "@moix197/helpers/src/configHelpers/readFormFields";
import { writeUserActivity, type WriteUserActivityDeps, type WriteUserActivityParams } from "@moix197/observability/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import UserActivityModel from "@/data/models/UserActivity.model";
import userActivity from "@/data/config/userActivity";

// The outcome must survive the same path writeUserActivity uses: the create
// form (unknown fields are stripped) and then the model (enum).

describe("userActivity.outcome", () => {
    it.each([...ActivityOutcomeValues])("stores %s", async (outcome) => {
        const configs = { userActivity };
        const values = validateValuesFromDataModelAndReturnOnlyValidOnes({
            configs,
            category: "userActivity",
            values: { tenantId: "64b000000000000000000001", category: "contacts", action: "create", source: "server", outcome },
            validFields: readCreateFormFields(configs, "userActivity"),
            valueType: "create",
        });
        const doc = new UserActivityModel(values);
        await expect(doc.validate()).resolves.not.toThrow();
        expect(doc.outcome).toBe(outcome);
    });

    it.each([[200, "success"], [302, "success"], [400, "refused"], [429, "refused"], [500, "failed"], [503, "failed"]])(
        "HTTP %i is %s",
        (status, outcome) => expect(activityOutcomeFromStatus(status)).toBe(outcome),
    );
});

// Regression: optional values were passed as `undefined`, which the real
// validation refuses, so no ordinary write was ever recorded. The package tests
// mock the validation; here only the DB is faked.
describe("writeUserActivity with the real config and validation", () => {
    async function record(overrides: Partial<WriteUserActivityParams>): Promise<Record<string, unknown>> {
        const addItemToDb = vi.fn<WriteUserActivityDeps["addItemToDb"]>(async () => ({}));
        await writeUserActivity(
            { requestId: "req-1", tenantId: "64b000000000000000000001", category: "contacts", action: "create", ...overrides },
            {
                getDataFromDb: async () => [],
                addItemToDb,
                circuitBreaker: { execute: (write) => write() },
                validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
                models: { userActivity: UserActivityModel },
                configs: { userActivity },
            },
        );
        expect(addItemToDb).toHaveBeenCalledTimes(1);
        const [call] = addItemToDb.mock.calls;
        if (!call) throw new Error("no activity row was written");
        const { data } = call[0];
        await expect(new UserActivityModel(data).validate()).resolves.not.toThrow();
        return data;
    }

    it.each([...ActivityOutcomeValues])("records a %s server write that has no metadata", async (outcome) => {
        const data = await record({ durationMs: 12, outcome, metadata: undefined });
        expect(data).toEqual(expect.objectContaining({ category: "contacts", action: "create", source: "server", durationMs: 12, outcome }));
        expect(data).not.toHaveProperty("metadata");
    });

    it("records a client event without duration, outcome or props", async () => {
        expect(await record({ source: "client", metadata: undefined })).toEqual(expect.objectContaining({ source: "client" }));
    });

    it("keeps metadata that is set", async () => {
        expect(await record({ durationMs: 0, metadata: { errorType: "Error" } })).toEqual(
            expect.objectContaining({ durationMs: 0, metadata: { errorType: "Error" } }),
        );
    });
});
