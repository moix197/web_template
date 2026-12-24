import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedUserTenant, VerifiedSessionUser } from "@moix197/auth/src/types";

// Security regression (audit finding 3): reads of `merchantAccounts` sent the
// decrypted provider credentials to the browser. They are write-only now: reads
// answer "is set" flags, and an update writes only what the user typed.
// Real config, roles, guard, validation; only the DB is faked.

const TENANT = "64b000000000000000000001";
const ACCOUNT = "64b0000000000000000000d1";
const MEMBER = "64b0000000000000000000bb";
const SECRETS = ["APP_USR-secret-token", "whsec-secret", "pp-secret"];

const m = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    updateItemFromDb: vi.fn(async () => ({})),
    broadcastItemEvent: vi.fn(async () => undefined),
    runCreateLifecycle: vi.fn(),
    getUserMemberships: vi.fn(),
    requestContext: vi.fn(),
    session: {
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        abortTransaction: vi.fn(),
        endSession: vi.fn(),
    },
}));

vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    getDataFromDb: m.getDataFromDb,
    checkIfItemExistsOnDb: m.checkIfItemExistsOnDb,
    updateItemFromDb: m.updateItemFromDb,
    connectToDatabase: async () => ({ client: { startSession: () => m.session } }),
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));

vi.mock("@moix197/server-helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/server-helpers")>()),
    broadcastItemEvent: m.broadcastItemEvent,
    runCreateLifecycle: m.runCreateLifecycle,
}));
vi.mock("@moix197/helpers/src/membershipOperations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers/src/membershipOperations")>()),
    getUserMemberships: m.getUserMemberships,
}));
vi.mock("@moix197/next-server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/next-server")>()),
    getRequestContext: m.requestContext,
}));
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET?: unknown; POST?: unknown }) => handlers.GET ?? handlers.POST,
}));

import { GET as getAssignedItems } from "../app/api/getAssignedItems/route";
import { POST as bulkCreate } from "../app/api/bulkCreate/route";
import { POST as create } from "../app/api/create/route";
import { fetchCategoryData } from "../app/api/getData/fetchers";
import { updateItemForCaller } from "../app/api/update/updateItem";
import { setAuthConfig } from "@moix197/auth/config";
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";
import merchantAccount from "@/data/config/merchantAccount";

function makeAccount(overrides: Record<string, unknown> = {}) {
    return {
        _id: ACCOUNT,
        tenantId: TENANT,
        provider: "mercadopago",
        status: "connected",
        credentials: { mp_user_id: "123", mp_access_token: SECRETS[0], mp_webhook_secret: SECRETS[1] },
        ...overrides,
    };
}

function makeMember(role = "owner", industry = "workshop"): AuthenticatedUserTenant {
    return { _id: MEMBER, userId: "u1", role, tenantId: { _id: TENANT, industry, status: "active" } };
}

const userToken = { id: "64b0000000000000000000aa", role: "user" } as VerifiedSessionUser;

const read = (userTenant: AuthenticatedUserTenant) =>
    fetchCategoryData({ category: "merchantAccounts", activeTenantId: TENANT, filters: "{}", userToken, userTenant });

const update = (data: Record<string, unknown>) =>
    updateItemForCaller(
        { category: "merchantAccounts", id: ACCOUNT, data, activeTenant: { _id: TENANT } },
        userToken,
        makeMember(),
    );

function writtenData(): Record<string, unknown> {
    const [args] = m.updateItemFromDb.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
    return args.data;
}

beforeEach(() => {
    vi.clearAllMocks();
    setAuthConfig({
        checkIfItemExistsOnDb: null,
        basicModels: {},
        basicConfigs: {},
        industryRoleRegistry,
        secret: "test",
    });
    m.getDataFromDb.mockResolvedValue([makeAccount()]);
    m.checkIfItemExistsOnDb.mockResolvedValue(makeAccount());
});

describe("reading merchantAccounts", () => {
    it.each([
        ["owner", "workshop"],
        ["powerAdmin", "workshop"],
        ["owner", "system"],
        ["owner", "kiosk"],
    ])("a %s of %s gets which credentials are set, never their values", async (role, industry) => {
        const { value, allowed } = await read(makeMember(role, industry));

        expect(allowed).toBe(true);
        expect(value).toEqual([
            expect.objectContaining({
                provider: "mercadopago",
                credentials: {},
                credentialsSet: { mp_user_id: true, mp_access_token: true, mp_webhook_secret: true },
            }),
        ]);
        for (const secret of SECRETS) expect(JSON.stringify(value)).not.toContain(secret);
    });

    it("flags only what is stored, and hides a value that could not be decrypted", async () => {
        m.getDataFromDb.mockResolvedValue([
            makeAccount({ credentials: { mp_access_token: SECRETS[0], mp_user_id: "" } }),
            makeAccount({ credentials: "enc:v1:abc" }),
        ]);

        const { value } = await read(makeMember());

        expect(value[0]).toEqual(expect.objectContaining({ credentials: {}, credentialsSet: { mp_access_token: true } }));
        expect(value[1]).toEqual(expect.objectContaining({ credentials: {}, credentialsSet: {} }));
    });
});

describe("other ways out", () => {
    it("getAssignedItems hides them too", async () => {
        m.getUserMemberships.mockResolvedValue([{ scopeId: ACCOUNT }]);
        m.requestContext.mockReturnValue({
            userToken,
            userTenant: makeMember(),
            searchParams: new URLSearchParams({ category: "merchantAccounts", activeTenantId: TENANT }),
        });

        const body = JSON.stringify(await (getAssignedItems as unknown as () => Promise<unknown>)());

        expect(body).toContain('"mp_access_token":true');
        for (const secret of SECRETS) expect(body).not.toContain(secret);
    });

    it("an update hands neither the stored nor the typed credentials to the realtime event", async () => {
        m.updateItemFromDb.mockResolvedValue(makeAccount());

        await update({ credentials: { mp_access_token: "typed-token" }, supportedCurrencies: ["ARS"] });

        expect(m.broadcastItemEvent).toHaveBeenCalledTimes(1);
        const event = JSON.stringify(m.broadcastItemEvent.mock.calls);
        for (const secret of [...SECRETS, "typed-token"]) expect(event).not.toContain(secret);
    });
});

describe("creating", () => {
    // The create form has no credential field today; a hook or a later form field may set one.
    const callCreate = async (route: unknown, body: Record<string, unknown>) => {
        m.runCreateLifecycle.mockResolvedValue(makeAccount());
        m.requestContext.mockReturnValue({
            body: { category: "merchantAccounts", activeTenant: { _id: TENANT }, ...body },
            userToken,
            userTenant: makeMember(),
            state: new Map(),
        });
        return JSON.stringify(await (route as () => Promise<unknown>)());
    };
    const data = { provider: "mercadopago", supportedCurrencies: ["ARS"], defaultCurrency: "ARS" };

    it("/api/create answers and broadcasts the flags, never the values", async () => {
        const answer = await callCreate(create, { data });

        expect(answer).toContain('"mp_access_token":true');
        expect(m.broadcastItemEvent).toHaveBeenCalledTimes(1);
        const out = answer + JSON.stringify(m.broadcastItemEvent.mock.calls);
        for (const secret of SECRETS) expect(out).not.toContain(secret);
    });

    it("/api/bulkCreate does not broadcast the values", async () => {
        const config = merchantAccount as { allowCreateInBulk?: boolean };
        config.allowCreateInBulk = true;
        const answer = await callCreate(bulkCreate, { items: [data] }).finally(() => delete config.allowCreateInBulk);

        expect(m.broadcastItemEvent).toHaveBeenCalledTimes(1);
        const out = answer + JSON.stringify(m.broadcastItemEvent.mock.calls);
        for (const secret of SECRETS) expect(out).not.toContain(secret);
    });
});

describe("updating merchantAccounts", () => {
    it("writes only the credential the user typed", async () => {
        await update({ credentials: { mp_access_token: " new-token ", mp_webhook_secret: "", mp_user_id: undefined } });

        const data = writtenData();
        expect(data).toEqual(expect.objectContaining({ "credentials.mp_access_token": "new-token" }));
        expect(Object.keys(data).filter((key) => key.startsWith("credentials"))).toEqual(["credentials.mp_access_token"]);
    });

    it.each([
        ["the empty object the form was given", {}],
        ["blank values", { mp_access_token: "", mp_webhook_secret: "  " }],
        ["the flags", { credentialsSet: { mp_access_token: true } }],
        ["unknown keys and operators", { evil: "x", $set: "x", mp_access_token: { $ne: null } }],
    ])("keeps the stored credentials when it receives %s", async (_label, credentials) => {
        await update({ credentials, supportedCurrencies: ["ARS"] });

        expect(Object.keys(writtenData()).filter((key) => key.startsWith("credentials"))).toEqual([]);
        expect(writtenData()).toEqual(expect.objectContaining({ supportedCurrencies: ["ARS"] }));
    });

    it("rejects a typed credential with invalid characters without writing", async () => {
        await expect(update({ credentials: { mp_access_token: "tok\u0000en" } })).rejects.toThrow(/mp_access_token/);
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});
