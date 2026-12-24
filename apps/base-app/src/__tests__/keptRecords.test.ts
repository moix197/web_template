import { describe, it, expect } from "vitest";
import { assertDeletable } from "@/lib/keptRecords";
import { basicConfigs } from "@/data/config/configs";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { basicModels } from "@/data/models/models";

const KEPT = Object.entries(basicConfigs)
    .filter(([, config]) => readProperty(config, "preventDelete") === true)
    .map(([category]) => category);

describe("records to keep", () => {
    it("are the invoices, transactions, activity and job history", () => {
        expect(KEPT.sort()).toEqual(["invoices", "queueJobHistory", "transactions", "userActivity"]);
    });

    it.each(["invoices", "queueJobHistory", "transactions", "userActivity"])(
        "%s is refused as a category and as a model key",
        (category) => {
            expect(() => assertDeletable(category)).toThrow("can't be deleted");
            expect(() => assertDeletable("tasks", category)).toThrow("can't be deleted");
        },
    );

    it("leaves other categories alone", () => {
        expect(() => assertDeletable("tasks", undefined)).not.toThrow();
    });

    // Refused by the model itself, before any database call.
    it.each([
        ["transactions", () => basicModels.transactions.deleteMany({}).exec()],
        ["userActivity", () => basicModels.userActivity.deleteMany({}).exec()],
        ["queueJobHistory", () => basicModels.queueJobHistory.deleteMany({}).exec()],
    ])("the %s model refuses a delete", async (_category, deleteAll) => {
        await expect(deleteAll()).rejects.toMatchObject({ statusCode: 403 });
    });

    it("no config deletes them through a hook", () => {
        const text = JSON.stringify(basicConfigs);
        for (const category of KEPT) {
            expect(text).not.toMatch(new RegExp(`"type":"deleteItem"[^}]*"(category|modelKey)":"${category}"`));
        }
    });
});
