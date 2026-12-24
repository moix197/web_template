import { describe, it, expect } from "vitest";
import * as barrel from "../../index";

// Runtime exports before the Zod schema layer, plus the one Phase 6 adds
// (`buildCategorySchema`; `InferCategoryValues` is type-only). Any other change
// to the public API must be deliberate.
const EXPECTED_RUNTIME_EXPORTS = [
    "buildCategorySchema",
    "bulkValidate",
    "checkDateIsAfterToday",
    "checkSecondDateComesAfter",
    "checkTimePassed",
    "convertStringDatesToDateObjects",
    "createMultiSelectValidator",
    "createSelectValidator",
    "isAllowedFileUrl",
    "isValueEmpty",
    "validate",
    "validateAmpleText",
    "validateApiCredential",
    "validateBoolean",
    "validateDate",
    "validateDateIsCompleted",
    "validateEmail",
    "validateEmptyString",
    "validateFileObject",
    "validateFormAndLaunchActions",
    "validateMentionsArray",
    "validateName",
    "validateNumbers",
    "validateObjectId",
    "validatePlainText",
    "validatePlainTextNumber",
    "validatePrice",
    "validateRelativeURL",
    "validateRichText",
    "validateSafeObject",
    "validateURL",
    "validateValuesFromDataModelAndReturnOnlyValidOnes",
    "validationsPerField",
];

describe("package barrel", () => {
    it("does not expose the internal validateUserStatus", () => {
        expect(Object.keys(barrel)).not.toContain("validateUserStatus");
    });

    it("exposes exactly the expected runtime exports", () => {
        expect(Object.keys(barrel).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
    });
});
