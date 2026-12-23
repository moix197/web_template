/**
 * Core system bootstrap (DI mocks, no DB): owner rules, fail-closed paths,
 * legacy/auto mode selection and the time budget.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { resetResolvedSystemIds, getSystemTenantId } from "@moix197/db/server";
import {
    BOOTSTRAP_TIMEOUT_MS,
    runSystemBootstrap,
    type BootstrapModel,
    type SystemBootstrapDeps,
} from "@/lib/systemBootstrap";
import type { UserAccountRecord } from "@/lib/userAccountResolver";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const USER_A = "bbbbbbbbbbbbbbbbbbbbbbbb";
const USER_B = "cccccccccccccccccccccccc";
const PLAN_ID = "dddddddddddddddddddddddd";

type Env = SystemBootstrapDeps["env"];

function makeModel() {
    return {
        findOne: vi.fn<(filter: Record<string, unknown>) => Promise<unknown>>(async () => null),
        init: vi.fn<() => Promise<unknown>>(async () => undefined),
    };
}

function makeUser(overrides: Partial<UserAccountRecord> = {}): UserAccountRecord {
    return { _id: USER_A, account: "a@x.com", role: "user", name: "a", ...overrides };
}

function makeDeps(env: Env = { SYSTEM_OWNER_EMAIL: "a@x.com", DB_NAME: "testdb" }) {
    const models = {
        Tenant: makeModel(),
        User: makeModel(),
        UserTenant: makeModel(),
        Plan: makeModel(),
        Counter: makeModel(),
    };
    const userAccountDeps = {
        findUsers: vi.fn<(filter: Record<string, unknown>, limit: number) => Promise<UserAccountRecord[]>>(async () => []),
        createUser: vi.fn(async (values: Record<string, unknown>): Promise<UserAccountRecord> => ({ _id: USER_A, ...values })),
        setUserAccount: vi.fn(async () => undefined),
        logError: vi.fn(),
    };
    return {
        models,
        findOrCreate: vi.fn(
            async (_model: BootstrapModel, _query: Record<string, unknown>, values: Record<string, unknown>): Promise<unknown> => ({
                _id: values.code ? PLAN_ID : TENANT_ID,
                ...values,
            }),
        ),
        userAccountDeps,
        setUserRole: vi.fn(async () => undefined),
        runMigrations: vi.fn<(tenantId: string) => Promise<void>>(async () => undefined),
        env,
        logWarn: vi.fn(),
    } satisfies SystemBootstrapDeps;
}

function withSystemTenant(deps: ReturnType<typeof makeDeps>) {
    deps.models.Tenant.findOne.mockResolvedValue({ _id: TENANT_ID, isSystem: true });
}

function expectNoUserOrMembershipWrites(deps: ReturnType<typeof makeDeps>) {
    expect(deps.setUserRole).not.toHaveBeenCalled();
    expect(deps.userAccountDeps.createUser).not.toHaveBeenCalled();
    expect(deps.userAccountDeps.setUserAccount).not.toHaveBeenCalled();
    const writtenModels = deps.findOrCreate.mock.calls.map(([model]) => model);
    expect(writtenModels).not.toContain(deps.models.UserTenant);
    expect(writtenModels).not.toContain(deps.models.Tenant);
}

beforeEach(() => {
    resetResolvedSystemIds();
    vi.stubEnv("SYSTEM_TENANT_ID", "");
    vi.stubEnv("SYSTEM_DEFAULT_PLAN_ID", "");
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    resetResolvedSystemIds();
});

describe("runSystemBootstrap: owner rules", () => {
    it("row 4: a banned SYSTEM_OWNER_EMAIL row is never promoted and gets no membership", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        deps.userAccountDeps.findUsers.mockResolvedValue([makeUser({ role: "banned" })]);

        await expect(runSystemBootstrap(deps)).rejects.toThrow(
            "[Bootstrap] SYSTEM_OWNER_EMAIL belongs to a banned user; unban it or change SYSTEM_OWNER_EMAIL",
        );
        expectNoUserOrMembershipWrites(deps);
        expect(deps.findOrCreate).not.toHaveBeenCalled();
    });

    it("row 5: an existing owner membership is never re-elevated; env change only warns once", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        deps.models.UserTenant.findOne.mockResolvedValue({ userId: USER_B, tenantId: TENANT_ID, role: "owner" });
        deps.models.User.findOne.mockResolvedValue({ _id: USER_B, account: "b@x.com" });

        await runSystemBootstrap(deps);

        expectNoUserOrMembershipWrites(deps);
        expect(deps.userAccountDeps.findUsers).not.toHaveBeenCalled();
        expect(deps.logWarn).toHaveBeenCalledTimes(1);
    });

    it("an existing owner whose email matches the env does not warn", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        deps.models.UserTenant.findOne.mockResolvedValue({ userId: USER_A, role: "owner" });
        deps.models.User.findOne.mockResolvedValue({ _id: USER_A, account: "a@x.com" });

        await runSystemBootstrap(deps);

        expect(deps.logWarn).not.toHaveBeenCalled();
        expectNoUserOrMembershipWrites(deps);
    });

    it("blank SYSTEM_OWNER_EMAIL with an existing owner is skipped silently", async () => {
        const deps = makeDeps({ DB_NAME: "testdb", SYSTEM_OWNER_EMAIL: "  " });
        withSystemTenant(deps);
        deps.models.UserTenant.findOne.mockResolvedValue({ userId: USER_B, role: "owner" });

        await runSystemBootstrap(deps);

        expect(deps.logWarn).not.toHaveBeenCalled();
        expectNoUserOrMembershipWrites(deps);
    });

    it("blank SYSTEM_OWNER_EMAIL with a system tenant but no owner throws the required message", async () => {
        const deps = makeDeps({ DB_NAME: "testdb" });
        withSystemTenant(deps);

        await expect(runSystemBootstrap(deps)).rejects.toThrow(
            "[Bootstrap] SYSTEM_OWNER_EMAIL is required to create the system tenant on a fresh database",
        );
        expectNoUserOrMembershipWrites(deps);
    });

    it("row 6: fresh DB without SYSTEM_OWNER_EMAIL throws before any write", async () => {
        const deps = makeDeps({ DB_NAME: "testdb" });

        await expect(runSystemBootstrap(deps)).rejects.toThrow(
            "[Bootstrap] SYSTEM_OWNER_EMAIL is required to create the system tenant on a fresh database",
        );
        expect(deps.findOrCreate).not.toHaveBeenCalled();
        expectNoUserOrMembershipWrites(deps);
        expect(getSystemTenantId()).toBeUndefined();
    });

    it("ambiguous SYSTEM_OWNER_EMAIL accounts throw with no writes", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        // exact lookup misses, the case-insensitive lookup finds two legacy rows
        deps.userAccountDeps.findUsers
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([makeUser({ account: "A@x.com" }), makeUser({ _id: USER_B, account: "a@X.com" })]);

        await expect(runSystemBootstrap(deps)).rejects.toThrow(
            "[Bootstrap] SYSTEM_OWNER_EMAIL matches several accounts; resolve with scripts/normalize-user-accounts.ts",
        );
        expectNoUserOrMembershipWrites(deps);
        expect(deps.findOrCreate).not.toHaveBeenCalled();
    });

    it("promotes the existing non-banned row by id and links an active owner membership", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        deps.userAccountDeps.findUsers.mockResolvedValue([makeUser()]);

        const ids = await runSystemBootstrap(deps);

        expect(deps.setUserRole).toHaveBeenCalledWith(USER_A, "owner");
        expect(deps.userAccountDeps.createUser).not.toHaveBeenCalled();
        expect(deps.findOrCreate).toHaveBeenCalledWith(
            deps.models.UserTenant,
            { userId: USER_A, tenantId: TENANT_ID },
            expect.objectContaining({ role: "owner", status: "active" }),
        );
        expect(ids).toEqual({ tenantId: TENANT_ID, defaultPlanId: PLAN_ID });
        expect(getSystemTenantId()).toBe(TENANT_ID);
    });

    it("creates the owner with role owner when no row exists", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);

        await runSystemBootstrap(deps);

        expect(deps.userAccountDeps.createUser).toHaveBeenCalledWith(
            expect.objectContaining({ account: "a@x.com", role: "owner", accountType: "email", name: "a" }),
        );
        expect(deps.setUserRole).not.toHaveBeenCalled();
    });
});

describe("runSystemBootstrap: transitive writes", () => {
    it("waits for the Counter index (plan seqId upsert) before creating any plan", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        let releaseCounter: (value: unknown) => void = () => {};
        deps.models.Counter.init.mockReturnValue(new Promise((resolve) => { releaseCounter = resolve; }));

        const run = runSystemBootstrap(deps);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(deps.models.Counter.init).toHaveBeenCalledTimes(1);
        expect(deps.findOrCreate).not.toHaveBeenCalled();

        releaseCounter(undefined);
        await run;
        const writtenModels = deps.findOrCreate.mock.calls.map(([model]) => model);
        expect(writtenModels.filter((model) => model === deps.models.Plan)).toHaveLength(2);
    });

    it("an existing non-owner system membership is not upgraded; one warning", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);
        deps.userAccountDeps.findUsers.mockResolvedValue([makeUser()]);
        deps.findOrCreate.mockImplementation(async (model, _query, values) =>
            model === deps.models.UserTenant
                ? { _id: USER_B, userId: USER_A, tenantId: TENANT_ID, role: "admin", status: "active" }
                : { _id: values.code ? PLAN_ID : TENANT_ID, ...values },
        );

        await runSystemBootstrap(deps);

        expect(deps.logWarn).toHaveBeenCalledTimes(1);
        expect(deps.logWarn).toHaveBeenCalledWith(expect.stringContaining("not an active owner membership"));
        expect(String(deps.logWarn.mock.calls[0]![0])).not.toContain("a@x.com");
    });

    it("an active owner membership logs no warning", async () => {
        const deps = makeDeps();
        withSystemTenant(deps);

        await runSystemBootstrap(deps);

        expect(deps.logWarn).not.toHaveBeenCalled();
    });
});

describe("runSystemBootstrap: mode selection and time budget", () => {
    it('row 10: SYSTEM_TENANT_ID="" is treated as unset (auto mode)', async () => {
        const deps = makeDeps({ SYSTEM_TENANT_ID: "", SYSTEM_OWNER_EMAIL: "a@x.com", DB_NAME: "testdb" });

        await runSystemBootstrap(deps);

        expect(deps.models.Tenant.init).toHaveBeenCalled();
        expect(deps.models.Tenant.findOne).toHaveBeenCalledWith({ isSystem: true });
        expect(deps.findOrCreate).toHaveBeenCalledWith(
            deps.models.Tenant,
            { isSystem: true },
            expect.objectContaining({ isSystem: true, slug: "system", name: "System", industry: "system" }),
        );
    });

    it("legacy mode with a malformed SYSTEM_TENANT_ID throws and writes nothing", async () => {
        const deps = makeDeps({ SYSTEM_TENANT_ID: "nope", DB_NAME: "testdb" });

        await expect(runSystemBootstrap(deps)).rejects.toThrow("SYSTEM_TENANT_ID");
        expect(deps.findOrCreate).not.toHaveBeenCalled();
        expect(deps.models.Tenant.init).not.toHaveBeenCalled();
    });

    it("init exceeding the time budget rejects with 'bootstrap timed out' and writes nothing", async () => {
        vi.useFakeTimers();
        const deps = makeDeps();
        deps.models.Tenant.init.mockReturnValue(new Promise(() => {}));

        const result = runSystemBootstrap(deps);
        const assertion = expect(result).rejects.toThrow("bootstrap timed out");
        await vi.advanceTimersByTimeAsync(BOOTSTRAP_TIMEOUT_MS);
        await assertion;

        expect(deps.findOrCreate).not.toHaveBeenCalled();
        expectNoUserOrMembershipWrites(deps);
    });
});

describe("runSystemBootstrap: migrations", () => {
    function recordCachedIdAtRun(deps: ReturnType<typeof makeDeps>) {
        const seen: Array<string | undefined> = [];
        deps.runMigrations.mockImplementation(async () => {
            seen.push(getSystemTenantId());
        });
        return seen;
    }

    it("auto mode: runs migrations with the resolved tenant id after the ids are cached", async () => {
        const deps = makeDeps();
        const seen = recordCachedIdAtRun(deps);

        await runSystemBootstrap(deps);

        expect(deps.runMigrations).toHaveBeenCalledTimes(1);
        expect(deps.runMigrations).toHaveBeenCalledWith(TENANT_ID);
        expect(seen).toEqual([TENANT_ID]);
    });

    it("legacy mode: runs migrations with the verified env tenant id after the ids are cached", async () => {
        vi.stubEnv("SYSTEM_TENANT_ID", TENANT_ID);
        const deps = makeDeps({ SYSTEM_TENANT_ID: TENANT_ID, DB_NAME: "testdb" });
        withSystemTenant(deps);
        const seen = recordCachedIdAtRun(deps);

        await runSystemBootstrap(deps);

        expect(deps.runMigrations).toHaveBeenCalledWith(TENANT_ID);
        expect(seen).toEqual([TENANT_ID]);
        expect(deps.findOrCreate).not.toHaveBeenCalled();
    });

    it("a migration runner rejection rejects the bootstrap; the ids stay cached", async () => {
        const deps = makeDeps();
        deps.runMigrations.mockRejectedValue(new Error("migration 2026-01-01-x failed"));

        await expect(runSystemBootstrap(deps)).rejects.toThrow("migration 2026-01-01-x failed");
        expect(getSystemTenantId()).toBe(TENANT_ID);
    });

    it("a failed system-id resolution never runs migrations", async () => {
        const deps = makeDeps({ DB_NAME: "testdb" });

        await expect(runSystemBootstrap(deps)).rejects.toThrow("SYSTEM_OWNER_EMAIL is required");
        expect(deps.runMigrations).not.toHaveBeenCalled();
    });
});
