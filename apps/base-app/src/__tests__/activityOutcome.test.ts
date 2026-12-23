import { describe, it, expect } from "vitest";
import { activityOutcomeFromStatus, ActivityOutcomeValues } from "@moix197/helpers/src/types/statusTypes";
import { readCreateFormFields } from "@moix197/helpers/src/configHelpers/readFormFields";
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
