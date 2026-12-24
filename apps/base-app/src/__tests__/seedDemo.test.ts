import { describe, it, expect, vi } from "vitest";
import { Types } from "mongoose";
import { defineCategoryConfig, LifecycleStatusValues, type CategoryConfig } from "@moix197/helpers";
import { defineDemoSeed, type DemoSeed } from "@/industries/_seed/defineDemoSeed";
import {
    assertTargetAllowed,
    classifyMongoHost,
    describeTarget,
    findRegisteredIndustry,
    sanitizeError,
    sanitizeText,
    seedDemo,
    type SeedDemoDeps,
    type SeedIndustry,
    type SeedRow,
} from "../../scripts/lib/seedDemo";

// `seed:demo` core with DI mocks: guards, tenant pinning, idempotency,
// dry-run, remote-host guard and connection-string redaction. No DB.

const TENANT_ID = new Types.ObjectId("64c000000000000000000001");
const OWNER_ID = new Types.ObjectId("64c000000000000000000002");

// Mirrors the `new:industry` templates (industryTemplates.ts) for key "acme".
const acme_items = defineCategoryConfig({
    data: { name: "acme_items", singularName: { en: "Item", es: "Elemento" }, pluralName: { en: "Items", es: "Elementos" } },
    forms: {
        create: {
            values: [
                { name: "name", type: "text", validation: "text" },
                { name: "status", type: "select", validation: "text", options: LifecycleStatusValues.map((value) => ({ value, name: value })) },
                { name: "notes", type: "textarea", validation: "text", required: false },
                { name: "amount", type: "number", validation: "number", required: false },
                { name: "active", type: "checkbox", validation: "boolean", required: false },
            ],
        },
    },
});
const acme_activities = defineCategoryConfig({
    data: { name: "acme_activities", singularName: { en: "Activity", es: "Actividad" }, pluralName: { en: "Activities", es: "Actividades" } },
    forms: {
        create: {
            values: [
                { name: "itemId", type: "searchableSelect", validation: "objectId", options: "acme_items" },
                { name: "title", type: "text", validation: "text" },
                { name: "dueDate", type: "date", validation: "date", required: false },
                { name: "done", type: "checkbox", validation: "boolean", required: false },
            ],
        },
    },
});
const ACME: SeedIndustry = { key: "acme", categories: { acme_items, acme_activities } as Record<string, CategoryConfig> };

const ACME_SEED = defineDemoSeed({
    items: [
        { category: "acme_items", ref: "first", matchOn: ["name"], data: { name: "Sample item one", status: "active", notes: "Demo data", amount: 120, active: true } },
        { category: "acme_items", ref: "second", matchOn: ["name"], data: { name: "Sample item two", status: "paused", amount: 80, active: true } },
        { category: "acme_items", matchOn: ["name"], data: { name: "Sample item three", status: "inactive", amount: 0, active: false } },
        { category: "acme_activities", matchOn: ["title"], refs: { itemId: "first" }, data: { title: "Call the client", dueDate: "2026-01-15", done: false } },
        { category: "acme_activities", matchOn: ["title"], refs: { itemId: "second" }, data: { title: "Send the proposal", dueDate: "2026-01-22", done: true } },
    ],
});

function makeTenant(overrides: Record<string, unknown> = {}): SeedRow {
    return { _id: TENANT_ID, tenantId: TENANT_ID, slug: "acme-demo", industry: "acme", isSystem: false, status: "active", ...overrides };
}

function makeUserTenant(overrides: Record<string, unknown> = {}): SeedRow {
    return { _id: OWNER_ID, tenantId: TENANT_ID, role: "owner", status: "active", ...overrides };
}

interface MockOptions {
    tenant?: SeedRow | null;
    owner?: SeedRow | null;
    /** Rows already stored, per category (returned for any lookup on that category). */
    existing?: Record<string, SeedRow[]>;
    seed?: unknown;
    registered?: Record<string, SeedIndustry>;
}

function makeDeps(options: MockOptions = {}) {
    const tenant = options.tenant === undefined ? makeTenant() : options.tenant;
    const owner = options.owner === undefined ? makeUserTenant() : options.owner;
    const lines: string[] = [];
    let nextId = 1;
    const getDataFromDb = vi.fn(async ({ category, data }: { category: string; data: Record<string, unknown> }) => {
        if (category === "tenants") return tenant ? [tenant] : [];
        if (category === "userTenants") return owner ? [owner] : [];
        const rows = options.existing?.[category] ?? [];
        return rows.filter((row) => Object.entries(data).every(([field, value]) => String(row[field]) === String(value)));
    });
    const addItemToDb = vi.fn(async ({ data }: { category: string; data: Record<string, unknown> }) => ({
        _id: new Types.ObjectId(`64d0000000000000000000${String(nextId++).padStart(2, "0")}`),
        ...data,
    }));
    const loadSeed = vi.fn(async () => ({ default: options.seed ?? ACME_SEED }));
    const registered = options.registered ?? { acme: ACME };
    const deps: SeedDemoDeps = {
        getDataFromDb,
        addItemToDb,
        loadSeed,
        getIndustry: (key) => registered[key],
        log: (line) => lines.push(line),
    };
    return { deps, getDataFromDb, addItemToDb, loadSeed, lines };
}

const run = (deps: SeedDemoDeps, overrides: { industry?: string; tenantSlug?: string; dryRun?: boolean } = {}) =>
    seedDemo({ industry: "acme", tenantSlug: "acme-demo", dryRun: false, deps, ...overrides });

describe("seedDemo: happy path", () => {
    it("creates 3 items + 2 activities in an empty workspace, all pinned to its tenantId", async () => {
        const { deps, addItemToDb, lines } = makeDeps();
        await expect(run(deps)).resolves.toEqual({ created: 5, skipped: 0, dryRun: false });
        expect(addItemToDb).toHaveBeenCalledTimes(5);
        for (const [{ data }] of addItemToDb.mock.calls) expect(String(data.tenantId)).toBe(String(TENANT_ID));
        expect(lines).toContain("Done: created 5, skipped 0.");
    });

    it("points activities at the ids created for their refs", async () => {
        const { deps, addItemToDb } = makeDeps();
        await run(deps);
        const results = await Promise.all(addItemToDb.mock.results.map((result) => result.value as Promise<SeedRow>));
        const [first, second] = results;
        const activities = addItemToDb.mock.calls.filter(([props]) => props.category === "acme_activities").map(([props]) => props.data);
        expect(String(activities[0]!.itemId)).toBe(String(first!._id));
        expect(String(activities[1]!.itemId)).toBe(String(second!._id));
    });

    it("looks rows up by { tenantId, ...matchOn } only (no other seed field)", async () => {
        const { deps, getDataFromDb } = makeDeps();
        await run(deps);
        const lookups = getDataFromDb.mock.calls.map(([props]) => props).filter((props) => props.category.startsWith("acme_"));
        expect(lookups[0]!.data).toEqual({ name: "Sample item one", tenantId: TENANT_ID });
        expect(lookups[3]!.data).toEqual({ title: "Call the client", tenantId: TENANT_ID });
    });

    it("re-run creates nothing: created 0, skipped 5", async () => {
        const existing = {
            acme_items: ACME_SEED.items.slice(0, 3).map((item, i) => ({ _id: new Types.ObjectId(), tenantId: TENANT_ID, ...item.data, seqId: i })),
            acme_activities: ACME_SEED.items.slice(3).map((item) => ({ _id: new Types.ObjectId(), tenantId: TENANT_ID, ...item.data })),
        };
        const { deps, addItemToDb, lines } = makeDeps({ existing });
        await expect(run(deps)).resolves.toEqual({ created: 0, skipped: 5, dryRun: false });
        expect(addItemToDb).not.toHaveBeenCalled();
        expect(lines).toContain("Done: created 0, skipped 5.");
    });

    it("rows of another tenant with the same natural key do not count as existing", async () => {
        const foreign = new Types.ObjectId();
        const existing = { acme_items: [{ _id: new Types.ObjectId(), tenantId: foreign, name: "Sample item one" }] };
        const { deps, addItemToDb } = makeDeps({ existing });
        await expect(run(deps)).resolves.toMatchObject({ created: 5, skipped: 0 });
        expect(addItemToDb).toHaveBeenCalledTimes(5);
    });

    it("--dry-run writes nothing and prints counts only", async () => {
        const { deps, addItemToDb, lines } = makeDeps();
        await expect(run(deps, { dryRun: true })).resolves.toEqual({ created: 5, skipped: 0, dryRun: true });
        expect(addItemToDb).not.toHaveBeenCalled();
        expect(lines).toEqual(["Dry run: would create 5, skip 0."]);
    });
});

describe("seedDemo: refusals write nothing", () => {
    it("refuses a workspace of another industry (kiosk workspace, acme seed)", async () => {
        const { deps, addItemToDb } = makeDeps({ tenant: makeTenant({ industry: "kiosk" }) });
        await expect(run(deps)).rejects.toThrow(/belongs to industry "kiosk"/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses a missing workspace", async () => {
        const { deps, addItemToDb } = makeDeps({ tenant: null });
        await expect(run(deps)).rejects.toThrow(/was not found/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses the system workspace", async () => {
        const { deps, addItemToDb } = makeDeps({ tenant: makeTenant({ isSystem: true }) });
        await expect(run(deps)).rejects.toThrow(/system workspace/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses an inactive workspace", async () => {
        const { deps, addItemToDb } = makeDeps({ tenant: makeTenant({ status: "paused" }) });
        await expect(run(deps)).rejects.toThrow(/not active/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses a workspace without an active owner membership, querying it with tenantId", async () => {
        const { deps, addItemToDb, getDataFromDb } = makeDeps({ owner: null });
        await expect(run(deps)).rejects.toThrow(/no active owner/);
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "userTenants", data: { tenantId: TENANT_ID, role: "owner", status: "active" } }),
        );
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses an invalid slug before any read", async () => {
        const { deps, getDataFromDb } = makeDeps();
        await expect(run(deps, { tenantSlug: '{"$ne":null}' })).rejects.toThrow(/Invalid workspace slug/);
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("refuses a seed item carrying a tenantId: 0 reads, 0 writes", async () => {
        const seed = { items: [ACME_SEED.items[0], { ...ACME_SEED.items[1], data: { ...ACME_SEED.items[1].data, tenantId: String(new Types.ObjectId()) } }] };
        const { deps, addItemToDb, getDataFromDb } = makeDeps({ seed });
        await expect(run(deps)).rejects.toThrow(/Seed item #1: must not set tenantId/);
        expect(getDataFromDb).not.toHaveBeenCalled();
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses a seed item targeting a category outside the industry", async () => {
        const seed: DemoSeed = { items: [{ category: "contacts", matchOn: ["name"], data: { name: "x" } }] };
        const { deps, addItemToDb } = makeDeps({ seed });
        await expect(run(deps)).rejects.toThrow(/not a category of industry "acme"/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses a ref to a later or unknown item", async () => {
        const seed: DemoSeed = { items: [{ category: "acme_activities", matchOn: ["title"], refs: { itemId: "later" }, data: { title: "t" } }] };
        const { deps, addItemToDb } = makeDeps({ seed });
        await expect(run(deps)).rejects.toThrow(/must name an earlier item/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("a validation failure names the item index (not its data) and writes nothing", async () => {
        const seed = { items: [ACME_SEED.items[0], { ...ACME_SEED.items[1], data: { ...ACME_SEED.items[1].data, amount: "lots-secret" } }] };
        const { deps, addItemToDb } = makeDeps({ seed });
        const error = await run(deps).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toMatch(/Seed item #1 \(acme_items\) failed validation/);
        expect((error as Error).message).not.toContain("lots-secret");
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("refuses a matchOn field that is not a create field (it would widen the lookup)", async () => {
        const seed: DemoSeed = { items: [{ category: "acme_items", matchOn: ["nickname"], data: { name: "x", nickname: "y" } }] };
        const { deps, addItemToDb } = makeDeps({ seed });
        await expect(run(deps)).rejects.toThrow(/matchOn field "nickname"/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it.each(["../x", "Acme", "acme/../kiosk", ""])("refuses key %j before importing any seed", async (industry) => {
        const { deps, loadSeed, getDataFromDb } = makeDeps();
        await expect(run(deps, { industry })).rejects.toThrow(/Invalid industry key/);
        expect(loadSeed).not.toHaveBeenCalled();
        expect(getDataFromDb).not.toHaveBeenCalled();
    });

    it("refuses an unregistered key before importing any seed", async () => {
        const { deps, loadSeed } = makeDeps();
        await expect(run(deps, { industry: "unknownco" })).rejects.toThrow(/not registered/);
        expect(loadSeed).not.toHaveBeenCalled();
    });

    it.each(["constructor"])("refuses inherited Object.prototype key %j as unregistered before importing any seed", async (industry) => {
        const { deps, loadSeed } = makeDeps();
        const byKey: Partial<Record<string, SeedIndustry>> = { acme: ACME };
        deps.getIndustry = (key) => findRegisteredIndustry(byKey, key);
        await expect(run(deps, { industry })).rejects.toThrow(/not registered/);
        expect(loadSeed).not.toHaveBeenCalled();
    });

    it("findRegisteredIndustry returns own entries only", () => {
        const byKey: Partial<Record<string, SeedIndustry>> = { acme: ACME };
        expect(findRegisteredIndustry(byKey, "acme")).toBe(ACME);
        expect(findRegisteredIndustry(byKey, "constructor")).toBeUndefined();
        expect(findRegisteredIndustry(byKey, "__proto__")).toBeUndefined();
    });

    it("refuses a malformed seed module", async () => {
        const { deps, addItemToDb } = makeDeps({ seed: { nope: true } });
        await expect(run(deps)).rejects.toThrow(/must default-export defineDemoSeed/);
        expect(addItemToDb).not.toHaveBeenCalled();
    });
});

describe("target guard", () => {
    it.each([
        ["mongodb://localhost:27017/app", "local"],
        ["mongodb://127.0.0.1/app", "local"],
        ["mongodb://user:pw@host.docker.internal:27017/app?authSource=admin", "local"],
        ["mongodb://mongo:27017,localhost:27018/app?replicaSet=rs0", "local"],
        ["mongodb+srv://u:p@cluster0.abcd.mongodb.net/db", "remote"],
        ["mongodb://localhost.evil.com/app", "remote"],
        ["mongodb://u:p@localhost@evil.com/app", "remote"],
        ["mongodb://localhost,db.example.com/app", "remote"],
        ["not a uri", "remote"],
        ["", "remote"],
    ] as const)("%s → %s", (uri, expected) => {
        expect(classifyMongoHost(uri)).toBe(expected);
    });

    it("a remote host needs --yes; a local host proceeds without it", () => {
        expect(() => assertTargetAllowed(classifyMongoHost("mongodb+srv://cluster0.abcd.mongodb.net/db"), false)).toThrow(/--yes/);
        expect(() => assertTargetAllowed("remote", true)).not.toThrow();
        expect(() => assertTargetAllowed(classifyMongoHost("mongodb://localhost:27017/app"), false)).not.toThrow();
    });

    it("describeTarget prints class, db, workspace and industry only", () => {
        expect(describeTarget({ hostClass: "remote", dbName: "pocs", tenantSlug: "acme-demo", industry: "acme" })).toBe(
            'Target: remote database "pocs", workspace "acme-demo", industry "acme"',
        );
    });
});

describe("connection string redaction", () => {
    const URI = "mongodb+srv://u:p@h/db";

    it("a driver error containing the URI loses both the URI and its credentials", () => {
        const text = sanitizeError(new Error(`querySrv ENOTFOUND for ${URI} (user u:p)`), URI);
        expect(text).not.toContain(URI);
        expect(text).not.toContain("u:p");
        expect(text).toContain("<redacted>");
    });

    it("strips any other mongodb URI and a long password on its own", () => {
        const uri = "mongodb://admin:S3cretPass@db.internal:27017/app";
        const text = sanitizeText(`failed: mongodb://other:pw@x/y; auth S3cretPass rejected`, uri);
        expect(text).not.toMatch(/other:pw|S3cretPass/);
    });

    it("handles non-Error throws and an unset URI", () => {
        expect(sanitizeError("boom mongodb://a:b@c/d", undefined)).toBe("boom mongodb://<redacted>");
    });
});
