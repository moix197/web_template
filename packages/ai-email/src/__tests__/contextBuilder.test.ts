import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Mock } from "vitest";
import type { DbReadQuery } from "@moix197/email-integrations";
import { buildContext } from "../pipeline/contextBuilder";
import type { ContextBuilderParams, ContextBuilderConfig, ContextBuilderDeps } from "../pipeline/contextBuilder";
import type { ContextCategory, ContextData } from "../types";

// ─── Shared fixtures ─────────────────────────────────────────────────────────

const TENANT_ID = "tenant_abc";
const INTEGRATION_ID = "integ_123";
const INCOMING_EMAIL_ID = "email_456";
const SENDER_EMAIL = "client@example.com";
const THREAD_ID = "thread_789";
const CONTACT_ID = "contact_1";

function makeParams(overrides: Partial<ContextBuilderParams> = {}): ContextBuilderParams {
    return {
        incomingEmailId: INCOMING_EMAIL_ID,
        tenantId: TENANT_ID,
        integrationId: INTEGRATION_ID,
        intent: "inquiry",
        industry: "workshop",
        senderEmail: SENDER_EMAIL,
        threadId: THREAD_ID,
        ...overrides,
    };
}

function makeConfig(overrides: Partial<ContextBuilderConfig> = {}): ContextBuilderConfig {
    return {
        contextCategories: {
            workshop: {
                inquiry: ["contacts", "repairs", "applied_plans"],
                booking_request: ["contacts", "repairs", "applied_plans", "tasks"],
                payment_question: ["contacts", "invoices", "plans"],
            },
            kiosk: {
                inquiry: ["contacts", "applied_plans"],
            },
        },
        maxItemsPerCategory: 5,
        maxCharsPerItem: 200,
        industryContextScopes: {
            workshop: {
                repairs: { kind: "contactRef", field: "contacts.contactId" },
                applied_plans: { kind: "scopedTo", parentCategory: "repairs" },
                tasks: { kind: "scopedTo", parentCategory: "repairs" },
            },
        },
        ...overrides,
    };
}

function makeContact(overrides: Record<string, unknown> = {}) {
    return { _id: CONTACT_ID, displayName: "Alice", email: SENDER_EMAIL, phones: [{ number: "555-1234" }], ...overrides };
}

/** Raw DB rows; thread rows are partial incomingEmails (some with a bare-string `from`). */
type DbFixture = {
    integration?: unknown[] | null;
    contact?: unknown[];
    categories?: Record<string, unknown[]>;
    thread?: unknown[];
};

/** Routes getDataFromDb calls by category so tests don't depend on call order. */
function routeDb(mock: Mock, fixture: DbFixture) {
    mock.mockImplementation(async (args: DbReadQuery) => {
        if (args.category === "emailIntegrations") return fixture.integration === undefined ? [{ _id: INTEGRATION_ID }] : fixture.integration;
        if (args.category === "contacts" && args.data?.email !== undefined) return fixture.contact ?? [];
        if (args.category === "incomingEmails") return fixture.thread ?? [];
        return fixture.categories?.[args.category] ?? [];
    });
}

function callsFor(mock: Mock, category: string): DbReadQuery[] {
    return mock.mock.calls.map(([args]) => args).filter((args: DbReadQuery) => args.category === category);
}

/** buildContext for cases that must produce a context (a skip fails the test). */
async function buildContextData(...args: Parameters<typeof buildContext>): Promise<ContextData> {
    const result = await buildContext(...args);
    if ("skipped" in result) throw new Error(`Unexpected skip: ${result.reason}`);
    return result;
}

function itemsOf(context: ContextData, category: string): ContextCategory["items"] {
    const found = context.categories.find((c) => c.category === category);
    if (!found) throw new Error(`Category ${category} missing from context`);
    return found.items;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("buildContext", () => {
    let mockGetDataFromDb: Mock;
    let deps: ContextBuilderDeps;

    beforeEach(() => {
        mockGetDataFromDb = vi.fn();
        deps = { getDataFromDb: mockGetDataFromDb, models: {} };
    });

    // ── Guard ────────────────────────────────────────────────────────────────

    it("throws when tenantId is missing", async () => {
        await expect(
            buildContext(makeParams({ tenantId: "" }), makeConfig(), deps),
        ).rejects.toThrow("contextBuilder requires tenantId");

        expect(mockGetDataFromDb).not.toHaveBeenCalled();
    });

    // ── Integration disconnect ────────────────────────────────────────────────

    it("returns skipped when integration is not connected", async () => {
        routeDb(mockGetDataFromDb, { integration: [] });
        const result = await buildContext(makeParams(), makeConfig(), deps);
        expect(result).toEqual({ skipped: true, reason: "integration_disconnected" });
    });

    it("returns skipped when integration query returns null", async () => {
        routeDb(mockGetDataFromDb, { integration: null });
        const result = await buildContext(makeParams(), makeConfig(), deps);
        expect(result).toEqual({ skipped: true, reason: "integration_disconnected" });
    });

    it("checks the integration within the tenant", async () => {
        routeDb(mockGetDataFromDb, {});
        await buildContext(makeParams(), makeConfig(), deps);
        expect(callsFor(mockGetDataFromDb, "emailIntegrations")[0]!.data).toEqual({
            _id: INTEGRATION_ID,
            tenantId: TENANT_ID,
            status: "connected",
        });
    });

    // ── Tenant isolation ─────────────────────────────────────────────────────

    it("includes tenantId in every getDataFromDb call", async () => {
        routeDb(mockGetDataFromDb, {
            contact: [makeContact()],
            categories: { repairs: [{ _id: "w1" }], applied_plans: [{ _id: "ap1" }] },
        });

        await buildContext(makeParams(), makeConfig(), deps);

        for (const [args] of mockGetDataFromDb.mock.calls) {
            expect(args.data).toMatchObject({ tenantId: TENANT_ID });
        }
    });

    it("does not fetch categories outside the config-defined list (plus scope parents)", async () => {
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [{ _id: "w1" }] } });

        await buildContext(makeParams({ intent: "inquiry" }), makeConfig(), deps);

        const allowed = new Set(["emailIntegrations", "incomingEmails", "contacts", "repairs", "applied_plans"]);
        for (const [args] of mockGetDataFromDb.mock.calls) {
            expect(allowed).toContain(args.category);
        }
    });

    // ── Sender scoping (M16 regression) ───────────────────────────────────────

    it("scopes every customer category to the sender's contact, never tenant-wide", async () => {
        routeDb(mockGetDataFromDb, {
            contact: [makeContact()],
            categories: { repairs: [{ _id: "w1" }, { _id: "w2" }], applied_plans: [{ _id: "ap1" }] },
        });

        await buildContext(makeParams({ intent: "booking_request" }), makeConfig(), deps);

        const contactsCategory = callsFor(mockGetDataFromDb, "contacts").filter((a) => a.data.email === undefined);
        expect(contactsCategory[0]!.data).toEqual({ _id: CONTACT_ID, tenantId: TENANT_ID });

        for (const args of callsFor(mockGetDataFromDb, "repairs")) {
            expect(args.data).toEqual({ "contacts.contactId": CONTACT_ID, tenantId: TENANT_ID });
        }
        for (const category of ["applied_plans", "tasks"]) {
            const [args] = callsFor(mockGetDataFromDb, category);
            expect(args!.data).toEqual({ scope: "repairs", scopeId: { $in: ["w1", "w2"] }, tenantId: TENANT_ID });
        }
        // No category query is a bare { tenantId } (the old tenant-wide leak)
        for (const [args] of mockGetDataFromDb.mock.calls) {
            expect(Object.keys(args.data)).not.toEqual(["tenantId"]);
        }
    });

    it("scopes invoices by the sender contact's email and keeps catalog data tenant-wide", async () => {
        routeDb(mockGetDataFromDb, {
            contact: [makeContact()],
            categories: { invoices: [{ _id: "inv1" }], plans: [{ _id: "p1", name: "Gold" }] },
        });

        const result = await buildContextData(makeParams({ intent: "payment_question" }), makeConfig(), deps);

        expect(callsFor(mockGetDataFromDb, "invoices")[0]!.data).toEqual({ billToEmail: SENDER_EMAIL, tenantId: TENANT_ID });
        expect(callsFor(mockGetDataFromDb, "plans")[0]!.data).toEqual({ tenantId: TENANT_ID });
        expect(itemsOf(result, "plans")).toEqual([{ name: "Gold" }]);
    });

    it("falls back to no CRM context (catalog only) when the sender is unknown", async () => {
        routeDb(mockGetDataFromDb, { contact: [], categories: { plans: [{ _id: "p1", name: "Gold" }], invoices: [{ _id: "leak" }] } });

        const result = await buildContextData(makeParams({ intent: "payment_question" }), makeConfig(), deps);

        expect(result.contactInfo).toBeNull();
        const queried = mockGetDataFromDb.mock.calls.map(([a]) => a.category);
        expect(queried).not.toContain("invoices");
        expect(queried.filter((c) => c === "contacts")).toHaveLength(1); // the lookup only
        expect(result.categories).toEqual([
            { category: "contacts", items: [] },
            { category: "invoices", items: [] },
            { category: "plans", items: [{ name: "Gold" }] },
        ]);
    });

    it("skips scoped children when the sender has no parent records", async () => {
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [], applied_plans: [{ _id: "leak" }] } });

        const result = await buildContextData(makeParams(), makeConfig(), deps);

        expect(callsFor(mockGetDataFromDb, "applied_plans")).toHaveLength(0);
        expect(itemsOf(result, "applied_plans")).toEqual([]);
    });

    it("never queries a category without a scope rule (fail closed)", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { secrets: [{ _id: "s1" }] } });

        const config = makeConfig({ contextCategories: { workshop: { inquiry: ["secrets"] } } });
        const result = await buildContextData(makeParams(), config, deps);

        expect(callsFor(mockGetDataFromDb, "secrets")).toHaveLength(0);
        expect(result.categories).toEqual([{ category: "secrets", items: [] }]);
        warn.mockRestore();
    });

    it("accepts per-category scope overrides from config", async () => {
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { memberships: [{ _id: "m1" }] } });

        const config = makeConfig({
            contextCategories: { kiosk: { inquiry: ["memberships"] } },
            contextScopes: { memberships: { kind: "contactRef", field: "contactId" } },
        });
        await buildContext(makeParams({ industry: "kiosk" }), config, deps);

        expect(callsFor(mockGetDataFromDb, "memberships")[0]!.data).toEqual({ contactId: CONTACT_ID, tenantId: TENANT_ID });
    });

    it("keeps an industry's own rule out of the others", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [{ _id: "r1" }] } });
        const config = makeConfig({
            contextCategories: { workshop: { inquiry: ["repairs"] }, kiosk: { inquiry: ["repairs"] } },
            industryContextScopes: { workshop: { repairs: { kind: "contactRef", field: "customer" } } },
        });

        await buildContext(makeParams({ industry: "kiosk" }), config, deps);
        expect(callsFor(mockGetDataFromDb, "repairs")).toHaveLength(0);

        await buildContext(makeParams(), config, deps);
        expect(callsFor(mockGetDataFromDb, "repairs")[0]!.data).toEqual({ customer: CONTACT_ID, tenantId: TENANT_ID });
        warn.mockRestore();
    });

    // ── Happy path ───────────────────────────────────────────────────────────

    it("returns a valid ContextData shape on happy path", async () => {
        const contact = makeContact();
        const repair = { _id: "w1", title: "Smith Repair" };
        const plan = { _id: "ap1", planName: "Gold" };
        const threadEmail = {
            subject: "Follow up",
            from: { email: SENDER_EMAIL },
            snippet: "Just checking in",
            receivedAt: new Date("2026-01-01"),
        };
        routeDb(mockGetDataFromDb, {
            contact: [contact],
            categories: { contacts: [contact], repairs: [repair], applied_plans: [plan] },
            thread: [threadEmail],
        });

        const result = await buildContext(makeParams(), makeConfig(), deps);

        expect(result).toMatchObject({
            tenantId: TENANT_ID,
            incomingEmailId: INCOMING_EMAIL_ID,
            contactInfo: { displayName: "Alice", email: SENDER_EMAIL, phones: "555-1234" },
            categories: [
                { category: "contacts", items: [{ displayName: "Alice", email: SENDER_EMAIL, phones: "555-1234" }] },
                { category: "repairs", items: [{ title: "Smith Repair" }] },
                { category: "applied_plans", items: [{ planName: "Gold" }] },
            ],
        });

        if ("skipped" in result) throw new Error("Unexpected skip");
        const ctx = result;
        expect(ctx.snapshotGeneratedAt).toBeInstanceOf(Date);
        expect(ctx.threadHistory).toHaveLength(1);
        expect(ctx.threadHistory[0]).toMatchObject({
            subject: "Follow up",
            from: SENDER_EMAIL,
            snippet: "Just checking in",
        });
    });

    // ── Contact lookup ───────────────────────────────────────────────────────

    it("sets contactInfo to null when no contact matches sender email", async () => {
        routeDb(mockGetDataFromDb, { contact: [] });
        const result = await buildContextData(makeParams(), makeConfig(), deps);
        expect(result.contactInfo).toBeNull();
    });

    it("queries contacts with tenantId and senderEmail", async () => {
        routeDb(mockGetDataFromDb, {});
        await buildContext(makeParams({ senderEmail: "vip@example.com" }), makeConfig(), deps);

        const lookup = callsFor(mockGetDataFromDb, "contacts").find((a) => a.data.email);
        expect(lookup?.data).toMatchObject({ tenantId: TENANT_ID, email: { $regex: "^vip@example\\.com$", $options: "i" } });
    });

    it("with several contacts for the address, uses the one spelled the same, and follows no links", async () => {
        const other = makeContact({ _id: "contact_2", displayName: "Other", email: "Client@example.com" });
        routeDb(mockGetDataFromDb, { contact: [other, makeContact()], categories: { repairs: [{ _id: "w1" }], applied_plans: [{ _id: "leak" }] } });
        const result = await buildContextData(makeParams(), makeConfig(), deps);
        expect(result.contactInfo).toMatchObject({ displayName: "Alice" });
        expect(callsFor(mockGetDataFromDb, "applied_plans")).toHaveLength(0);

        routeDb(mockGetDataFromDb, { contact: [other, makeContact({ email: "CLIENT@example.com" })] });
        expect((await buildContextData(makeParams(), makeConfig(), deps)).contactInfo).toBeNull();
    });

    // ── Only the named fields ────────────────────────────────────────────────

    describe("fields and details", () => {
        const sale = { _id: "ap1", planId: "p1", name: "Gold", total: 88, notes: "secret", buyer: { name: "secret" }, tags: ["secret"] };
        const plans = [{ _id: "p1", cost: "secret", items: [{ _id: "i1", label: "Day", count: 2 }, { label: "Off", count: 1, isActive: false }] }, { _id: "p2", items: [{ label: "Other" }] }];
        const build = (details: { category: string; idField: string; fields: string[] }) => {
            routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [{ _id: "w1" }], applied_plans: [sale], plans, tasks: plans } });
            const applied_plans = { kind: "scopedTo", parentCategory: "repairs", fields: ["name", "total", "buyer", "tags", "missing"], details } as const;
            return buildContextData(makeParams(), makeConfig({ industryContextScopes: { workshop: { repairs: { kind: "contactRef", field: "customer" }, applied_plans } } }), deps);
        };

        it("sends those and what the catalog record says, never a whole group, list or id", async () => {
            const result = await build({ category: "plans", idField: "planId", fields: ["items.label", "items.count"] });
            expect(itemsOf(result, "applied_plans")).toEqual([{ items: "label: Day, count: 2", name: "Gold", total: 88 }]);
            expect(callsFor(mockGetDataFromDb, "plans")[0]!.data).toEqual({ _id: { $in: ["p1"] }, tenantId: TENANT_ID });
        });

        it("takes them from the copy the record keeps, and asks the catalog only for records without one", async () => {
            const kept = { _id: "ap2", planId: "p1", name: "Gold", total: 90, planContents: { items: [{ label: "Sold", count: 1 }], cost: "secret" } };
            const empty = { ...kept, _id: "ap3", planId: "p2", planContents: { savedAt: new Date(0) } };
            routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [{ _id: "w1" }], applied_plans: [sale, kept, empty], plans } });
            const details = { category: "plans", idField: "planId", savedIn: "planContents", fields: ["items.label", "items.count"] };
            const applied_plans = { kind: "scopedTo", parentCategory: "repairs", fields: ["name", "total"], details } as const;
            const result = await buildContextData(makeParams(), makeConfig({ industryContextScopes: { workshop: { repairs: { kind: "contactRef", field: "customer" }, applied_plans } } }), deps);
            expect(itemsOf(result, "applied_plans")).toEqual([
                { items: "label: Day, count: 2", name: "Gold", total: 88 },
                { items: "label: Sold, count: 1", name: "Gold", total: 90 },
                { name: "Gold", total: 90 },
            ]);
            expect(callsFor(mockGetDataFromDb, "plans")[0]!.data).toEqual({ _id: { $in: ["p1"] }, tenantId: TENANT_ID });
        });

        it("reads no details from a category that is not a catalog", async () => {
            const result = await build({ category: "tasks", idField: "planId", fields: ["items.label"] });
            expect(itemsOf(result, "applied_plans")).toEqual([{ name: "Gold", total: 88 }]);
            expect(callsFor(mockGetDataFromDb, "tasks")).toHaveLength(0);
        });
    });

    it("does not look up a contact when the sender email is empty", async () => {
        routeDb(mockGetDataFromDb, {});
        const result = await buildContextData(makeParams({ senderEmail: "" }), makeConfig(), deps);
        expect(callsFor(mockGetDataFromDb, "contacts")).toHaveLength(0);
        expect(result.contactInfo).toBeNull();
    });

    // ── Max items / chars ─────────────────────────────────────────────────────

    it("limits items per category to maxItemsPerCategory even if DB returns more", async () => {
        const manyItems = Array.from({ length: 10 }, (_, i) => ({ _id: `item_${i}`, name: `Item ${i}` }));
        routeDb(mockGetDataFromDb, {
            contact: [makeContact()],
            categories: { contacts: manyItems, repairs: manyItems, applied_plans: manyItems },
        });

        const result = await buildContextData(makeParams(), makeConfig({ maxItemsPerCategory: 3 }), deps);

        for (const cat of result.categories) {
            expect(cat.items.length).toBeLessThanOrEqual(3);
        }
        for (const [args] of mockGetDataFromDb.mock.calls.filter(([a]) => a.category === "repairs")) {
            expect(args.limit).toBe(3);
        }
    });

    it("truncates string fields in items to maxCharsPerItem", async () => {
        const item = { _id: "x1", description: "A".repeat(600), title: "Short" };
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [item] } });

        const result = await buildContextData(makeParams(), makeConfig({ maxCharsPerItem: 100 }), deps);

        const [repair] = itemsOf(result, "repairs");
        expect(repair!.description).toHaveLength(100);
        expect(repair!.title).toBe("Short");
    });

    it("does not truncate non-string fields", async () => {
        const item = { _id: "x1", count: 42, active: true, nested: { key: "val" } };
        routeDb(mockGetDataFromDb, { contact: [makeContact()], categories: { repairs: [item] } });

        const result = await buildContextData(makeParams(), makeConfig({ maxCharsPerItem: 5 }), deps);

        const [fetched] = itemsOf(result, "repairs");
        expect(fetched!.count).toBe(42);
        expect(fetched!.active).toBe(true);
        expect(fetched!.nested).toEqual({ key: "val" });
    });

    // ── Thread history ────────────────────────────────────────────────────────

    it("keeps only the sender's messages from this mailbox thread", async () => {
        const thread = [
            { subject: "First", from: { email: SENDER_EMAIL }, snippet: "Hello", receivedAt: new Date("2026-01-01") },
            { subject: "Other", from: { email: "someone@else.com" }, snippet: "Secret", receivedAt: new Date("2026-01-02") },
            { subject: "Reply", from: "CLIENT@example.com", snippet: "World", receivedAt: new Date("2026-01-03") },
        ];
        routeDb(mockGetDataFromDb, { thread });

        const result = await buildContextData(makeParams(), makeConfig(), deps);

        expect(result.threadHistory).toHaveLength(2);
        expect(result.threadHistory[0]).toMatchObject({ subject: "First", from: SENDER_EMAIL });
        expect(result.threadHistory[1]).toMatchObject({ subject: "Reply", from: "CLIENT@example.com" });
    });

    it("limits thread history to last 5 messages", async () => {
        const thread = Array.from({ length: 8 }, (_, i) => ({
            subject: `Email ${i}`,
            from: { email: SENDER_EMAIL },
            snippet: `Snippet ${i}`,
            receivedAt: new Date(`2026-01-0${i + 1}`),
        }));
        routeDb(mockGetDataFromDb, { thread });

        const result = await buildContextData(makeParams(), makeConfig(), deps);

        expect(result.threadHistory).toHaveLength(5);
        expect(result.threadHistory[0]!.subject).toBe("Email 3");
        expect(result.threadHistory[4]!.subject).toBe("Email 7");
    });

    it("returns empty thread history when threadId is not provided", async () => {
        routeDb(mockGetDataFromDb, {});
        const result = await buildContextData(makeParams({ threadId: undefined }), makeConfig(), deps);
        expect(result.threadHistory).toEqual([]);
        expect(callsFor(mockGetDataFromDb, "incomingEmails")).toHaveLength(0);
    });

    it("queries thread history with tenantId and integrationId", async () => {
        routeDb(mockGetDataFromDb, {});
        await buildContext(makeParams(), makeConfig(), deps);
        expect(callsFor(mockGetDataFromDb, "incomingEmails")[0]!.data).toEqual({
            tenantId: TENANT_ID,
            integrationId: INTEGRATION_ID,
            threadId: THREAD_ID,
        });
    });

    it("truncates thread snippet and subject to maxCharsPerItem", async () => {
        const thread = [{ subject: "S".repeat(300), from: SENDER_EMAIL, snippet: "X".repeat(300), receivedAt: new Date() }];
        routeDb(mockGetDataFromDb, { thread });

        const result = await buildContextData(makeParams(), makeConfig({ maxCharsPerItem: 100 }), deps);

        expect(result.threadHistory[0]!.subject.length).toBe(100);
        expect(result.threadHistory[0]!.snippet.length).toBe(100);
    });

    // ── Unknown intent / industry ─────────────────────────────────────────────

    it("returns empty categories when intent has no config mapping", async () => {
        routeDb(mockGetDataFromDb, {});
        const result = await buildContextData(makeParams({ intent: "unknown" }), makeConfig(), deps);
        expect(result.categories).toEqual([]);
    });

    it("returns empty categories when industry has no config mapping", async () => {
        routeDb(mockGetDataFromDb, {});
        const result = await buildContextData(makeParams({ industry: "no_such_industry" }), makeConfig(), deps);
        expect(result.categories).toEqual([]);
    });

    // ── Snapshot timestamp ────────────────────────────────────────────────────

    it("sets snapshotGeneratedAt to current time", async () => {
        const before = new Date();
        routeDb(mockGetDataFromDb, {});

        const result = await buildContextData(makeParams(), makeConfig(), deps);

        const after = new Date();
        expect(result.snapshotGeneratedAt).toBeInstanceOf(Date);
        expect(result.snapshotGeneratedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(result.snapshotGeneratedAt.getTime()).toBeLessThanOrEqual(after.getTime());
    });
});
