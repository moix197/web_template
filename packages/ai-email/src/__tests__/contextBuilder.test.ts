import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildContext } from "../pipeline/contextBuilder";
import type { ContextBuilderParams, ContextBuilderConfig, ContextBuilderDeps } from "../pipeline/contextBuilder";

// ─── Shared fixtures ─────────────────────────────────────────────────────────

const TENANT_ID = "tenant_abc";
const INTEGRATION_ID = "integ_123";
const INCOMING_EMAIL_ID = "email_456";
const SENDER_EMAIL = "client@example.com";
const THREAD_ID = "thread_789";

function makeParams(overrides: Partial<ContextBuilderParams> = {}): ContextBuilderParams {
    return {
        incomingEmailId: INCOMING_EMAIL_ID,
        tenantId: TENANT_ID,
        integrationId: INTEGRATION_ID,
        intent: "inquiry",
        industry: "weddings",
        senderEmail: SENDER_EMAIL,
        threadId: THREAD_ID,
        ...overrides,
    };
}

function makeConfig(overrides: Partial<ContextBuilderConfig> = {}): ContextBuilderConfig {
    return {
        contextCategories: {
            weddings: {
                inquiry: ["contacts", "weddings", "applied_plans"],
                booking_request: ["contacts", "weddings", "applied_plans", "tasks"],
            },
            gyms: {
                inquiry: ["contacts", "applied_plans"],
            },
        },
        maxItemsPerCategory: 5,
        maxCharsPerItem: 200,
        ...overrides,
    };
}

function makeConnectedIntegration() {
    return [{ _id: INTEGRATION_ID, status: "connected" }];
}

function makeContact() {
    return { _id: "contact_1", name: "Alice", email: SENDER_EMAIL, phone: "555-1234" };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("buildContext", () => {
    let mockGetDataFromDb: ReturnType<typeof vi.mocked<ContextBuilderDeps["getDataFromDb"]>>;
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
        mockGetDataFromDb.mockResolvedValueOnce([]); // emailIntegrations — empty

        const result = await buildContext(makeParams(), makeConfig(), deps);

        expect(result).toEqual({ skipped: true, reason: "integration_disconnected" });
    });

    it("returns skipped when integration query returns null", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(null as any);

        const result = await buildContext(makeParams(), makeConfig(), deps);

        expect(result).toEqual({ skipped: true, reason: "integration_disconnected" });
    });

    // ── Tenant isolation ─────────────────────────────────────────────────────

    it("includes tenantId in every getDataFromDb call for config-defined categories", async () => {
        // integration check
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        // contacts lookup
        mockGetDataFromDb.mockResolvedValueOnce([makeContact()]);
        // contacts category
        mockGetDataFromDb.mockResolvedValueOnce([makeContact()]);
        // weddings category
        mockGetDataFromDb.mockResolvedValueOnce([{ _id: "w1", title: "Smith Wedding" }]);
        // applied_plans category
        mockGetDataFromDb.mockResolvedValueOnce([{ _id: "ap1", planName: "Gold" }]);
        // thread history
        mockGetDataFromDb.mockResolvedValueOnce([]);

        await buildContext(makeParams(), makeConfig(), deps);

        const calls = mockGetDataFromDb.mock.calls;
        // Every call except the integration check must include tenantId
        const categoryAndContextCalls = calls.filter(
            ([args]) => args.category !== "emailIntegrations",
        );

        for (const [args] of categoryAndContextCalls) {
            expect(args.data).toMatchObject({ tenantId: TENANT_ID });
        }
    });

    it("does not fetch categories outside the config-defined list", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        await buildContext(makeParams({ intent: "inquiry" }), makeConfig(), deps);

        // Allowed categories: integration check + contact lookup + config-defined + thread history
        const configDefined = ["contacts", "weddings", "applied_plans"];
        const allowed = new Set(["emailIntegrations", "incomingEmails", ...configDefined]);

        const fetchedCategories = mockGetDataFromDb.mock.calls.map(([args]) => args.category);
        for (const cat of fetchedCategories) {
            expect(allowed).toContain(cat);
        }

        // Verify all config-defined categories were actually fetched
        for (const cat of configDefined) {
            expect(fetchedCategories).toContain(cat);
        }
    });

    // ── Happy path ───────────────────────────────────────────────────────────

    it("returns a valid ContextData shape on happy path", async () => {
        const contact = makeContact();
        const wedding = { _id: "w1", title: "Smith Wedding" };
        const plan = { _id: "ap1", planName: "Gold" };
        const threadEmail = {
            subject: "Follow up",
            from: { email: SENDER_EMAIL },
            snippet: "Just checking in",
            receivedAt: new Date("2026-01-01"),
        };

        mockGetDataFromDb
            .mockResolvedValueOnce(makeConnectedIntegration()) // integration
            .mockResolvedValueOnce([contact])                  // contact lookup
            .mockResolvedValueOnce([contact])                  // contacts category
            .mockResolvedValueOnce([wedding])                  // weddings category
            .mockResolvedValueOnce([plan])                     // applied_plans category
            .mockResolvedValueOnce([threadEmail]);              // thread history

        const result = await buildContext(makeParams(), makeConfig(), deps);

        expect(result).toMatchObject({
            tenantId: TENANT_ID,
            incomingEmailId: INCOMING_EMAIL_ID,
            contactInfo: contact,
            categories: [
                { category: "contacts", items: [contact] },
                { category: "weddings", items: [wedding] },
                { category: "applied_plans", items: [plan] },
            ],
        });

        const ctx = result as any;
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
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]); // no contact found
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(makeParams(), makeConfig(), deps) as any;

        expect(result.contactInfo).toBeNull();
    });

    it("queries contacts with tenantId and senderEmail", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        await buildContext(makeParams({ senderEmail: "vip@example.com" }), makeConfig(), deps);

        const contactLookupCall = mockGetDataFromDb.mock.calls.find(
            ([args]) => args.category === "contacts" && args.data?.email,
        );

        expect(contactLookupCall).toBeDefined();
        expect(contactLookupCall![0].data).toMatchObject({
            tenantId: TENANT_ID,
            email: "vip@example.com",
        });
    });

    // ── Max items per category ────────────────────────────────────────────────

    it("limits items per category to maxItemsPerCategory even if DB returns more", async () => {
        const manyItems = Array.from({ length: 10 }, (_, i) => ({ _id: `item_${i}`, name: `Item ${i}` }));

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]); // contact lookup
        mockGetDataFromDb.mockResolvedValueOnce(manyItems); // contacts category
        mockGetDataFromDb.mockResolvedValueOnce(manyItems); // weddings category
        mockGetDataFromDb.mockResolvedValueOnce(manyItems); // applied_plans category
        mockGetDataFromDb.mockResolvedValueOnce([]);         // thread history

        const result = await buildContext(makeParams(), makeConfig({ maxItemsPerCategory: 3 }), deps) as any;

        for (const cat of result.categories) {
            expect(cat.items.length).toBeLessThanOrEqual(3);
        }
    });

    // ── Max chars per item ────────────────────────────────────────────────────

    it("truncates string fields in items to maxCharsPerItem", async () => {
        const longValue = "A".repeat(600);
        const item = { _id: "x1", notes: longValue, title: "Short" };

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]); // contact lookup
        mockGetDataFromDb.mockResolvedValueOnce([item]); // contacts category
        mockGetDataFromDb.mockResolvedValueOnce([]);     // weddings category
        mockGetDataFromDb.mockResolvedValueOnce([]);     // applied_plans category
        mockGetDataFromDb.mockResolvedValueOnce([]);     // thread history

        const result = await buildContext(makeParams(), makeConfig({ maxCharsPerItem: 100 }), deps) as any;

        const contactsCategory = result.categories.find((c: any) => c.category === "contacts");
        expect(contactsCategory.items[0].notes.length).toBe(100);
        expect(contactsCategory.items[0].title).toBe("Short"); // short strings unchanged
    });

    it("does not truncate non-string fields", async () => {
        const item = { _id: "x1", count: 42, active: true, nested: { key: "val" } };

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]);
        mockGetDataFromDb.mockResolvedValueOnce([item]); // contacts category
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(makeParams(), makeConfig({ maxCharsPerItem: 5 }), deps) as any;

        const contactsCategory = result.categories.find((c: any) => c.category === "contacts");
        const fetched = contactsCategory.items[0];
        expect(fetched.count).toBe(42);
        expect(fetched.active).toBe(true);
        expect(fetched.nested).toEqual({ key: "val" });
    });

    // ── Thread history ────────────────────────────────────────────────────────

    it("assembles thread history from emails with the same threadId", async () => {
        const thread = [
            { subject: "First", from: { email: "a@b.com" }, snippet: "Hello", receivedAt: new Date("2026-01-01") },
            { subject: "Reply", from: "plain@email.com", snippet: "World", receivedAt: new Date("2026-01-02") },
        ];

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]);  // contact
        mockGetDataFromDb.mockResolvedValueOnce([]);  // contacts category
        mockGetDataFromDb.mockResolvedValueOnce([]);  // weddings category
        mockGetDataFromDb.mockResolvedValueOnce([]);  // applied_plans category
        mockGetDataFromDb.mockResolvedValueOnce(thread);

        const result = await buildContext(makeParams(), makeConfig(), deps) as any;

        expect(result.threadHistory).toHaveLength(2);
        expect(result.threadHistory[0]).toMatchObject({ subject: "First", from: "a@b.com" });
        expect(result.threadHistory[1]).toMatchObject({ subject: "Reply", from: "plain@email.com" });
    });

    it("limits thread history to last 5 messages", async () => {
        const manyThreadEmails = Array.from({ length: 8 }, (_, i) => ({
            subject: `Email ${i}`,
            from: { email: "a@b.com" },
            snippet: `Snippet ${i}`,
            receivedAt: new Date(`2026-01-0${i + 1}`),
        }));

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]);
        mockGetDataFromDb.mockResolvedValue(manyThreadEmails);

        const result = await buildContext(makeParams(), makeConfig(), deps) as any;

        expect(result.threadHistory).toHaveLength(5);
        // last 5: indices 3..7
        expect(result.threadHistory[0].subject).toBe("Email 3");
        expect(result.threadHistory[4].subject).toBe("Email 7");
    });

    it("returns empty thread history when threadId is not provided", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(makeParams({ threadId: undefined }), makeConfig(), deps) as any;

        expect(result.threadHistory).toEqual([]);

        const threadCall = mockGetDataFromDb.mock.calls.find(
            ([args]) => args.category === "incomingEmails",
        );
        expect(threadCall).toBeUndefined();
    });

    it("queries thread history with tenantId", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        await buildContext(makeParams(), makeConfig(), deps);

        const threadCall = mockGetDataFromDb.mock.calls.find(
            ([args]) => args.category === "incomingEmails",
        );
        expect(threadCall![0].data).toMatchObject({ tenantId: TENANT_ID, threadId: THREAD_ID });
    });

    it("truncates thread snippet and subject to maxCharsPerItem", async () => {
        const longSubject = "S".repeat(300);
        const longSnippet = "X".repeat(300);
        const thread = [{ subject: longSubject, from: "a@b.com", snippet: longSnippet, receivedAt: new Date() }];

        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValueOnce([]);
        mockGetDataFromDb.mockResolvedValueOnce([]);  // contacts
        mockGetDataFromDb.mockResolvedValueOnce([]);  // weddings
        mockGetDataFromDb.mockResolvedValueOnce([]);  // applied_plans
        mockGetDataFromDb.mockResolvedValueOnce(thread);

        const result = await buildContext(makeParams(), makeConfig({ maxCharsPerItem: 100 }), deps) as any;

        expect(result.threadHistory[0].subject.length).toBe(100);
        expect(result.threadHistory[0].snippet.length).toBe(100);
    });

    // ── Unknown intent / industry ─────────────────────────────────────────────

    it("returns empty categories when intent has no config mapping", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(
            makeParams({ intent: "unknown" }),
            makeConfig(),
            deps,
        ) as any;

        expect(result.categories).toEqual([]);
    });

    it("returns empty categories when industry has no config mapping", async () => {
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(
            makeParams({ industry: "no_such_industry" }),
            makeConfig(),
            deps,
        ) as any;

        expect(result.categories).toEqual([]);
    });

    // ── Snapshot timestamp ────────────────────────────────────────────────────

    it("sets snapshotGeneratedAt to current time", async () => {
        const before = new Date();
        mockGetDataFromDb.mockResolvedValueOnce(makeConnectedIntegration());
        mockGetDataFromDb.mockResolvedValue([]);

        const result = await buildContext(makeParams(), makeConfig(), deps) as any;

        const after = new Date();
        expect(result.snapshotGeneratedAt).toBeInstanceOf(Date);
        expect(result.snapshotGeneratedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(result.snapshotGeneratedAt.getTime()).toBeLessThanOrEqual(after.getTime());
    });
});
