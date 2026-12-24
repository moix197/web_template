/**
 * Converting a config to `defineCategoryConfig(...)` is type-only: the runtime
 * object must stay exactly what it was. `preConversionConfigs.json` was
 * captured from the configs before conversion (same normalizer). The wedding
 * categories: `product/typedConfigsShape.test.ts`.
 */
import { describe, expect, it } from "vitest";
import preConversion from "./fixtures/preConversionConfigs.json";
import { normalizeConfigSnapshot } from "./fixtures/normalizeConfigSnapshot";
import { industriesWithFeature, industriesWithoutFeature } from "@/industries/featureKeys";
import { industryRegistry } from "@/industries/registry";
import aiEmailDrafts from "@/data/config/aiEmailDrafts";
import tenants from "@/data/config/tenants";
import fileSystem from "@/data/config/fileSystem";
import queueJobHistory from "@/data/config/queueJobHistory";
import invoices from "@/data/config/invoices";
import applied_plans from "@/data/config/applied_plans";
import filterPresets from "@/data/config/filterPresets";
import userTenants from "@/data/config/userTenants";
import merchantAccount from "@/data/config/merchantAccount";
import books from "@/data/config/books";
import plans from "@/data/config/plans";
import discardedEmails from "@/data/config/discardedEmails";
import memberships from "@/data/config/memberships";
import addons from "@/data/config/addons";
import aiContexts from "@/data/config/aiContexts";
import applied_addons from "@/data/config/applied_addons";
import applied_expenses from "@/data/config/applied_expenses";
import checkoutSessions from "@/data/config/checkoutSessions";
import comments from "@/data/config/comments";
import contacts from "@/data/config/contacts";
import emailIntegrations from "@/data/config/emailIntegrations";
import expensesModels from "@/data/config/expensesModels";
import incomingEmails from "@/data/config/incomingEmails";
import notifications from "@/data/config/notifications";
import payments from "@/data/config/payments";
import relationships from "@/data/config/relationships";
import subscriptions from "@/data/config/subscriptions";
import tasks from "@/data/config/tasks";
import transactions from "@/data/config/transactions";
import userActivity from "@/data/config/userActivity";
import userPreferences from "@/data/config/userPreferences";
import users from "@/data/config/users";

const converted: Record<string, unknown> = {
    aiEmailDrafts,
    tenants,
    fileSystem,
    queueJobHistory,
    invoices,
    applied_plans,
    filterPresets,
    userTenants,
    merchantAccount,
    books,
    plans,
    discardedEmails,
    memberships,
    addons,
    aiContexts,
    applied_addons,
    applied_expenses,
    checkoutSessions,
    comments,
    contacts,
    emailIntegrations,
    expensesModels,
    incomingEmails,
    notifications,
    payments,
    relationships,
    subscriptions,
    tasks,
    transactions,
    userActivity,
    userPreferences,
    users,
};

const before: Record<string, unknown> = preConversion;

const publicIndustries = industryRegistry.list.filter((entry) => entry.visibility === "public");

/** The captured shape names the industries of that day; here they are the ones registered now. */
function withRegisteredIndustries(shape: unknown): unknown {
    if (Array.isArray(shape)) return shape.map(withRegisteredIndustries);
    if (typeof shape !== "object" || shape === null) return shape;
    const copy: Record<string, unknown> = Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, withRegisteredIndustries(value)]));
    if (copy.name === "industry" && "options" in copy) {
        copy.options = publicIndustries.map(({ key, label }) => ({ value: key, name: label }));
        copy.defaultValue = publicIndustries[0]?.key;
    }
    if (copy.path === "industry" && Array.isArray(copy.in)) copy.in = copy.in.length > 0 ? industriesWithFeature("billing") : industriesWithoutFeature("billing");
    return copy;
}

describe("defineCategoryConfig conversion keeps runtime shape", () => {
    it("covers the same configs as the captured snapshot", () => {
        expect(Object.keys(converted).sort()).toEqual(Object.keys(before).sort());
    });

    it.each(Object.keys(converted))("%s is deep-equal to its pre-conversion shape", (name) => {
        expect(normalizeConfigSnapshot(converted[name])).toEqual(withRegisteredIndustries(before[name]));
    });
});
