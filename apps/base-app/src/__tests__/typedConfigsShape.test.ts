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
import addons from "@/data/config/addons";
import aiContexts from "@/data/config/aiContexts";
import applied_addons from "@/data/config/applied_addons";
import applied_expenses from "@/data/config/applied_expenses";
import checkoutSessions from "@/data/config/checkoutSessions";
import comments from "@/data/config/comments";
import contacts from "@/data/config/contacts";
import deliverables from "@/data/config/deliverables";
import emailIntegrations from "@/data/config/emailIntegrations";
import expensesModels from "@/data/config/expensesModels";
import incomingEmails from "@/data/config/incomingEmails";
import notifications from "@/data/config/notifications";
import payments from "@/data/config/payments";
import relationships from "@/data/config/relationships";
import shoot_sessions from "@/data/config/shoot_sessions";
import subscriptions from "@/data/config/subscriptions";
import tasks from "@/data/config/tasks";
import transactions from "@/data/config/transactions";
import userActivity from "@/data/config/userActivity";
import userPreferences from "@/data/config/userPreferences";
import users from "@/data/config/users";
import videography_projects from "@/data/config/videography_projects";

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
    addons,
    aiContexts,
    applied_addons,
    applied_expenses,
    checkoutSessions,
    comments,
    contacts,
    deliverables,
    emailIntegrations,
    expensesModels,
    incomingEmails,
    notifications,
    payments,
    relationships,
    shoot_sessions,
    subscriptions,
    tasks,
    transactions,
    userActivity,
    userPreferences,
    users,
    videography_projects,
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
