/** What the AI provider receives about the plans a wedding client bought: the real pipeline and database, a faked provider. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { openWorkspace, startDatabase, stored } from "../extrasHarness";

vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

const ask = vi.hoisted(() => vi.fn());
vi.mock("openai", () => ({ default: class { chat = { completions: { create: ask } }; } }));
vi.mock("@moix197/ai-email/src/queueAdapter", () => ({ enqueueAiBuildContext: vi.fn(), enqueueAiGenerateDraft: vi.fn(), enqueueAiValidate: vi.fn() }));
vi.mock("@moix197/ai-email/src/llmBudget", () => ({ consumeTenantLlmBudget: vi.fn(async () => true), LLM_BUDGET_EXHAUSTED_MESSAGE: "" }));

type Id = mongoose.Types.ObjectId;
let db: TestDbHandle;
let studio: Awaited<ReturnType<typeof openWorkspace>>;

beforeAll(async () => {
    db = await startDatabase();
});
afterAll(async () => {
    await teardownTestDb(db);
});
beforeEach(async () => {
    ask.mockReset().mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ response: "Hi", summary: "s", suggestedActions: [], confidence: 0.9 }) } }] });
    studio = await openWorkspace("weddings", {});
});

const contact = (tenantId: Id, displayName: string, email: string) => studio.add("contacts", { tenantId, kind: "person", displayName, email });

/** A plan of the catalog, sold on a wedding project of this client. */
async function sold(tenantId: Id, client: Id | undefined, name: string, sale: Record<string, unknown> = {}) {
    const plan = await studio.add("plans", {
        tenantId, name, code: String(new mongoose.Types.ObjectId()), price: 100, status: "active", meta: { cost: "PLAN-COST" }, limits: { margin: "PLAN-MARGIN" },
        includedSessions: [{ _id: new mongoose.Types.ObjectId(), label: `${name} day`, kind: "full", count: 2 }, { kind: "prep", count: 1 }],
        includedDeliverables: [{ deliverableId: new mongoose.Types.ObjectId(), name: `${name} film` }, { name: "Teaser" }],
        features: [{ description: "Drone", isActive: true }, { description: "SWITCHED-OFF", isActive: false }],
    });
    const project = await studio.add("projects", { tenantId, title: `${name} wedding`, client, internalNotes: "PROJECT-NOTE" });
    await studio.add("weddings", { tenantId, scope: "projects", scopeId: project._id, notes: "WEDDING-NOTE" });
    await studio.add("applied_plans", {
        tenantId, scope: "projects", scopeId: project._id, planId: plan._id, planName: name, projectTitle: "PROJECT-TITLE",
        basePrice: 100, taxSnapshot: 10, discountSnapshot: 20, totalPrice: 88, currency: "USD", status: "active",
        appliedByDisplay: { name: "STAFF", email: "staff@example.com" }, notes: "SALE-NOTE", ...sale,
    });
    return project;
}

/** Runs the draft steps for an email from this address; returns the sold plans as the provider got them. */
async function plansSentFor(from: string, tenantId: Id = studio.tenantId) {
    const { runContextBuild, runDraftGeneration } = await import("@moix197/ai-email/src/pipeline/pipelineOrchestrator");
    const { setAiEmailConfig } = await import("@moix197/ai-email/server");
    const server = await import("@moix197/db/server");
    const { basicModels } = await import("@/data/models/models");
    const { default: pipelineConfig } = await import("@/data/config/aiEmailConfig");
    setAiEmailConfig({
        enabled: true, apiKey: "none", baseUrl: "http://localhost", classificationModel: "m", draftModel: "m", confidenceThreshold: 0.6, maxBodyChars: 2000,
        classifyMaxBodyChars: 1000, maxItemsPerCategory: 5, maxCharsPerItem: 500, maxDraftRetries: 3, rateLimitMax: 10, rateLimitDuration: 60000,
    });
    const integration = await studio.add("emailintegrations", { tenantId, provider: "gmail", email: `box-${new mongoose.Types.ObjectId()}@example.com`, status: "connected" });
    const email = await studio.add("incomingemails", { tenantId, integrationId: integration._id, messageId: String(integration._id), from: { email: from, name: "" }, subject: "Our plan", bodyText: "What did we buy?" });
    const draft = await studio.add("aiemaildrafts", { tenantId, incomingEmailId: email._id, integrationId: integration._id, intent: "payment_question", status: "pending", auditLog: [] });
    const job = { type: "AI_BUILD_CONTEXT", incomingEmailId: String(email._id), tenantId: String(tenantId), integrationId: String(integration._id), draftId: String(draft._id) } as const;
    const deps = { ...server, models: basicModels, pipelineConfig } as unknown as Parameters<typeof runContextBuild>[1];
    await runContextBuild(job, deps);
    await runDraftGeneration(job, deps);

    expect(ask).toHaveBeenCalledTimes(1);
    const text: string = ask.mock.calls[0]![0].messages.map(({ content }: { content: string }) => content).join("\n");
    ask.mockClear();
    const [, block] = /\[applied_plans\]:([\s\S]*?)\n\n/.exec(text) ?? [];
    return { text, plans: block?.trim() };
}

const sentence = (name: string, status = "active") =>
    `Item 1: {"includedSessions":"label: ${name} day, kind: full, count: 2; kind: prep, count: 1","includedDeliverables":"${name} film; Teaser","features":"Drone","planName":"${name}","status":"${status}","totalPrice":88,"currency":"USD"}`;
const NONE = "(no records)";

it("sends the plan's name, contents, price and status, and nothing else about the sale", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    const project = await sold(studio.tenantId, ana._id, "Gold");

    const { text, plans } = await plansSentFor("ana@example.com");

    expect(plans).toBe(sentence("Gold"));
    expect(text).not.toMatch(/PLAN-COST|PLAN-MARGIN|SWITCHED-OFF|PROJECT-|WEDDING-NOTE|SALE-NOTE|STAFF|staff@/);
    const [sale] = await stored("applied_plans");
    for (const id of [project._id, sale!._id, sale!.planId]) expect(text).not.toContain(String(id));
    const [saved] = await stored("aiemaildrafts");
    expect(JSON.stringify(saved!.contextSnapshot)).not.toMatch(/SALE-NOTE|PLAN-COST|STAFF/);
});

it("tells a cancelled plan from an active one", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    await sold(studio.tenantId, ana._id, "Gold", { status: "cancelled" });
    expect((await plansSentFor("ana@example.com")).plans).toBe(sentence("Gold", "cancelled"));
});

it("two clients of one workspace each get their own", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    const bea = await contact(studio.tenantId, "Bea", "bea@example.com");
    await sold(studio.tenantId, ana._id, "Gold");
    await sold(studio.tenantId, bea._id, "Silver");

    const forAna = await plansSentFor("ana@example.com");
    const forBea = await plansSentFor("bea@example.com");

    expect(forAna.plans).toBe(sentence("Gold"));
    expect(forAna.text).not.toMatch(/Silver|Bea/);
    expect(forBea.plans).toBe(sentence("Silver"));
    expect(forBea.text).not.toMatch(/Gold|Ana/);
});

it("the same client in two workspaces: each sees what was bought there", async () => {
    const here = await contact(studio.tenantId, "Ana", "ana@example.com");
    const there = await contact(studio.rivalId, "Ana", "ana@example.com");
    await sold(studio.tenantId, here._id, "Gold");
    await sold(studio.rivalId, there._id, "Silver");
    // A damaged link into the other workspace is not followed
    await sold(studio.rivalId, here._id, "Bronze");

    const atHome = await plansSentFor("ana@example.com");
    const atRival = await plansSentFor("ana@example.com", studio.rivalId);

    expect(atHome.plans).toBe(sentence("Gold"));
    expect(atHome.text).not.toMatch(/Silver|Bronze/);
    expect(atRival.plans).toBe(sentence("Silver"));
    expect(atRival.text).not.toMatch(/Gold|Bronze/);
});

it.each(["Ana@Example.com", "ANA@EXAMPLE.COM"])("capitals do not matter: %s", async (from) => {
    const ana = await contact(studio.tenantId, "Ana", "aNa@example.com");
    await sold(studio.tenantId, ana._id, "Gold");
    expect((await plansSentFor(from)).plans).toBe(sentence("Gold"));
});

it("sends no plan to a stranger, a vendor, or an address that only looks alike", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    const vendor = await contact(studio.tenantId, "Flowers", "flowers@example.com");
    const project = await sold(studio.tenantId, ana._id, "Gold");
    await sold(studio.tenantId, undefined, "Orphan");
    await mongoose.connection.collection("weddings").updateOne({ scopeId: project._id }, { $set: { contacts: [{ contactId: vendor._id, role: "vendor" }] } });

    for (const from of ["stranger@example.com", "flowers@example.com", "ana@exampleXcom", "xana@example.com", ".*", ""]) {
        const { text, plans } = await plansSentFor(from);
        expect(plans ?? NONE, from).toBe(NONE);
        expect(text, from).not.toMatch(/Gold|Orphan/);
    }
});

it("sends no plan when two contacts share the address", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    await contact(studio.tenantId, "Ana's mother", "Ana@example.com");
    await sold(studio.tenantId, ana._id, "Gold");
    const { text } = await plansSentFor("ana@example.com");
    expect(text).not.toContain("Gold");
});

it("keeps the limits: five plans, 500 characters for each text", async () => {
    const ana = await contact(studio.tenantId, "Ana", "ana@example.com");
    for (let i = 0; i < 7; i += 1) await sold(studio.tenantId, ana._id, "G".repeat(600));
    const { plans } = await plansSentFor("ana@example.com");
    expect(plans?.match(/Item \d/g)).toHaveLength(5);
    expect(Math.max(...[...plans!.matchAll(/G+/g)].map(([run]) => run.length))).toBe(500);
});
