/**
 * Converting a config to `defineCategoryConfig(...)` is type-only: the runtime
 * object must stay exactly what it was. `preConversionConfigs.json` was
 * captured from the configs before conversion (same normalizer).
 */
import { describe, expect, it } from "vitest";
import preConversion from "./fixtures/preConversionConfigs.json";
import { normalizeConfigSnapshot } from "./fixtures/normalizeConfigSnapshot";
import aiEmailDrafts from "@/data/config/aiEmailDrafts";
import tenants from "@/data/config/tenants";
import wedding_videography_tasks from "@/data/config/wedding_videography_tasks";
import fileSystem from "@/data/config/fileSystem";
import queueJobHistory from "@/data/config/queueJobHistory";
import invoices from "@/data/config/invoices";
import applied_plans from "@/data/config/applied_plans";
import applied_deliverables from "@/data/config/applied_deliverables";
import filterPresets from "@/data/config/filterPresets";
import userTenants from "@/data/config/userTenants";
import merchantAccount from "@/data/config/merchantAccount";
import interests from "@/data/config/interests";
import books from "@/data/config/books";
import plans from "@/data/config/plans";
import weddings from "@/data/config/weddings";
import discardedEmails from "@/data/config/discardedEmails";
import memberships from "@/data/config/memberships";

const converted: Record<string, unknown> = {
    aiEmailDrafts,
    tenants,
    wedding_videography_tasks,
    fileSystem,
    queueJobHistory,
    invoices,
    applied_plans,
    applied_deliverables,
    filterPresets,
    userTenants,
    merchantAccount,
    interests,
    books,
    plans,
    weddings,
    discardedEmails,
    memberships,
};

const before: Record<string, unknown> = preConversion;

describe("defineCategoryConfig conversion keeps runtime shape", () => {
    it("covers the same configs as the captured snapshot", () => {
        expect(Object.keys(converted).sort()).toEqual(Object.keys(before).sort());
    });

    it.each(Object.keys(converted))("%s is deep-equal to its pre-conversion shape", (name) => {
        expect(normalizeConfigSnapshot(converted[name])).toEqual(before[name]);
    });
});
