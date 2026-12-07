import { describe, it, expect, vi, beforeEach } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import type { MembershipStatus } from "@moix197/helpers/src/types/statusTypes";
import {
    assertMembershipChangeAllowed,
    getRoleRank,
    runMembershipChangeGuard,
} from "../membershipGuard";
import { runBeforeDeleteHooks, assertBulkUpdateAllowed, type BeforeDeleteHooksConfig } from "../lifecycleGuards";
import type { ClientSession } from "@moix197/db/server";
import type { DataRecord } from "@moix197/helpers";
import type { HookModelRegistry, HookWrite } from "../hookEngineTypes";
import type { HookRead } from "../tenantPinnedRead";
import { makeFakeModel, makeFakeSession } from "./testFakes";
import { runConfigActions } from "../../addValuesFromConfig";

const TENANT_ID = "64b000000000000000000001";
const ROLES = {
    owner: { key: "owner", rank: 100, permissions: [] },
    admin: { key: "admin", rank: 80, permissions: [] },
    editor: { key: "editor", rank: 30, permissions: [] },
    unranked: { key: "unranked", permissions: [] } as { key: string; rank?: number; permissions: string[] },
};

type Membership = ReturnType<typeof makeMembership>;
type OwnerLockFilter = { tenantId: string; role: string; status: string; _id: { $ne: string } };

let idCounter = 0;
function makeMembership(
    overrides: Partial<{ _id: string; role: string; status: MembershipStatus; tenantId: string }> = {},
) {
    idCounter += 1;
    return {
        _id: `64b0000000000000000001${String(idCounter).padStart(2, "0")}`,
        tenantId: TENANT_ID,
        role: "editor",
        status: "active" as MembershipStatus,
        ...overrides,
    };
}

function makeCaller(role: string) {
    return { ...makeMembership({ role }), tenantId: { _id: TENANT_ID, industry: "weddings" } };
}

const noOtherOwner = () => Promise.resolve(null);
const anotherOwner = () => Promise.resolve(makeMembership({ role: "owner" }));

describe("getRoleRank", () => {
    it("returns the rank of a known role and null otherwise", () => {
        expect(getRoleRank(ROLES, "admin")).toBe(80);
        expect(getRoleRank(ROLES, "unranked")).toBeNull();
        expect(getRoleRank(ROLES, "ghost")).toBeNull();
        expect(getRoleRank(ROLES, "constructor")).toBeNull();
        expect(getRoleRank(undefined, "admin")).toBeNull();
    });
});

describe("assertMembershipChangeAllowed", () => {
    const base = { operation: "update" as const, roles: ROLES, findOtherActiveOwner: noOtherOwner };

    it("allows an admin to change a lower member to a role at their own rank", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "admin" }),
                target: makeMembership({ role: "editor" }),
                changes: { role: "admin" },
            }),
        ).resolves.toBeUndefined();
    });

    it("rejects assigning a role above the caller's rank", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "admin" }),
                target: makeMembership({ role: "editor" }),
                changes: { role: "owner" },
            }),
        ).rejects.toThrow("higher than your own");
    });

    it("rejects managing a member ranked above the caller (admin banning the owner)", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "admin" }),
                target: makeMembership({ role: "owner" }),
                changes: { status: "banned" },
                findOtherActiveOwner: anotherOwner,
            }),
        ).rejects.toThrow("higher role");
    });

    it("rejects unknown requested roles and unranked callers", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "owner" }),
                target: makeMembership({ role: "editor" }),
                changes: { role: "superuser" },
            }),
        ).rejects.toThrow("Invalid requested role");
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "unranked" }),
                target: makeMembership({ role: "editor" }),
                changes: { status: "paused" },
            }),
        ).rejects.toThrow("Invalid caller role");
    });

    it("rejects an admin managing a member whose role has no rank", async () => {
        for (const role of ["unranked", "legacyRole"]) {
            await expect(
                assertMembershipChangeAllowed({
                    caller: makeCaller("admin"),
                    target: makeMembership({ role }),
                    changes: { role: "editor" },
                    operation: "update",
                    roles: ROLES,
                    findOtherActiveOwner: anotherOwner,
                }),
            ).rejects.toThrow("unknown role");
        }
    });

    it("lets the top-ranked owner manage a member whose role has no rank", async () => {
        await expect(
            assertMembershipChangeAllowed({
                caller: makeCaller("owner"),
                target: makeMembership({ role: "legacyRole" }),
                changes: { role: "editor" },
                operation: "update",
                roles: ROLES,
                findOtherActiveOwner: anotherOwner,
            }),
        ).resolves.toBeUndefined();
        await expect(
            assertMembershipChangeAllowed({
                caller: makeCaller("owner"),
                target: makeMembership({ role: "unranked" }),
                operation: "delete",
                roles: ROLES,
                findOtherActiveOwner: anotherOwner,
            }),
        ).resolves.toBeUndefined();
    });

    it("rejects an owner managing an unranked member when owner is not the top rank", async () => {
        const roles = { ...ROLES, superadmin: { key: "superadmin", rank: 200 } };
        await expect(
            assertMembershipChangeAllowed({
                caller: makeCaller("owner"),
                target: makeMembership({ role: "unranked" }),
                operation: "delete",
                roles,
                findOtherActiveOwner: anotherOwner,
            }),
        ).rejects.toThrow("unknown role");
    });

    it("rejects when roles are not configured", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                roles: undefined,
                caller: makeMembership({ role: "owner" }),
                target: makeMembership(),
            }),
        ).rejects.toThrow("not configured");
    });

    it("rejects self promotion and self status change", async () => {
        const self = makeMembership({ role: "admin" });
        await expect(
            assertMembershipChangeAllowed({ ...base, caller: self, target: self, changes: { role: "owner" } }),
        ).rejects.toThrow("your own role or status");
        await expect(
            assertMembershipChangeAllowed({ ...base, caller: self, target: self, changes: { status: "paused" } }),
        ).rejects.toThrow("your own role or status");
    });

    it("allows a self update that leaves role and status unchanged", async () => {
        const self = makeMembership({ role: "admin" });
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: self,
                target: self,
                changes: { role: "admin", status: "active" },
            }),
        ).resolves.toBeUndefined();
    });

    it("rejects demoting the last active owner", async () => {
        const findOtherActiveOwner = vi.fn(noOtherOwner);
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "owner" }),
                target: makeMembership({ role: "owner" }),
                changes: { role: "admin" },
                findOtherActiveOwner,
            }),
        ).rejects.toThrow("at least one active owner");
        expect(findOtherActiveOwner).toHaveBeenCalledOnce();
    });

    it("allows demoting an owner when another active owner exists", async () => {
        await expect(
            assertMembershipChangeAllowed({
                ...base,
                caller: makeMembership({ role: "owner" }),
                target: makeMembership({ role: "owner" }),
                changes: { status: "banned" },
                findOtherActiveOwner: anotherOwner,
            }),
        ).resolves.toBeUndefined();
    });

    it("rejects deleting the last active owner, even their own membership", async () => {
        const owner = makeMembership({ role: "owner" });
        await expect(
            assertMembershipChangeAllowed({
                operation: "delete",
                roles: ROLES,
                caller: owner,
                target: owner,
                findOtherActiveOwner: noOtherOwner,
            }),
        ).rejects.toThrow("at least one active owner");
    });

    it("allows a member to delete (leave) their own non-owner membership", async () => {
        const self = makeMembership({ role: "editor" });
        const findOtherActiveOwner = vi.fn(noOtherOwner);
        await expect(
            assertMembershipChangeAllowed({
                operation: "delete",
                roles: ROLES,
                caller: self,
                target: self,
                findOtherActiveOwner,
            }),
        ).resolves.toBeUndefined();
        expect(findOtherActiveOwner).not.toHaveBeenCalled();
    });
});

describe("runMembershipChangeGuard", () => {
    const getRoles = () => ROLES;

    it("loads the target tenant-scoped and lets an allowed update through", async () => {
        const target = makeMembership({ role: "editor" });
        const getCb = vi.fn<HookRead>().mockResolvedValueOnce(target);
        await runMembershipChangeGuard({
            operation: "update",
            values: { _id: target._id, tenantId: TENANT_ID, status: "paused" },
            user: { userTenant: makeCaller("admin") },
            getCb,
            models: {},
            getRoles,
        });
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                data: { _id: target._id, tenantId: TENANT_ID },
            }),
        );
    });

    it("rejects when the target is not in the caller's tenant", async () => {
        const getCb = vi.fn<HookRead>().mockResolvedValue(null);
        await expect(
            runMembershipChangeGuard({
                operation: "update",
                values: { _id: "64b0000000000000000009ff", role: "editor" },
                user: { userTenant: makeCaller("owner") },
                getCb,
                models: {},
                getRoles,
            }),
        ).rejects.toThrow("Member not found");
    });

    it("rejects callers without a membership", async () => {
        await expect(
            runMembershipChangeGuard({
                operation: "delete",
                values: makeMembership(),
                user: {},
                getCb: vi.fn<HookRead>(),
                models: {},
                getRoles,
            }),
        ).rejects.toThrow("membership is required");
    });

    it("looks for another active owner excluding the target on owner removal", async () => {
        const owner = makeMembership({ role: "owner" });
        const getCb = vi.fn<HookRead>().mockResolvedValue(null);
        await expect(
            runMembershipChangeGuard({
                operation: "delete",
                values: owner,
                user: { userTenant: makeCaller("owner") },
                getCb,
                models: {},
                getRoles,
            }),
        ).rejects.toThrow("at least one active owner");
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { tenantId: TENANT_ID, role: "owner", status: "active", _id: { $ne: owner._id } },
            }),
        );
    });
});

describe("last active owner check inside a transaction", () => {
    const getRoles = () => ROLES;

    // In-memory userTenants model: updateMany records which docs each session wrote.
    function makeOwnersModel(members: ReturnType<typeof makeMembership>[]) {
        const writesBySession = new Map<unknown, Set<string>>();
        const updateMany = vi.fn(async (filter: OwnerLockFilter, _update: unknown, opts: { session: ClientSession }) => {
            const matched = members.filter(
                (m) =>
                    m.tenantId === filter.tenantId &&
                    m.role === filter.role &&
                    m.status === filter.status &&
                    m._id !== filter._id.$ne,
            );
            const written = writesBySession.get(opts.session) ?? new Set<string>();
            matched.forEach((m) => written.add(m._id));
            writesBySession.set(opts.session, written);
            return {
                acknowledged: true,
                matchedCount: matched.length,
                modifiedCount: matched.length,
                upsertedCount: 0,
                upsertedId: null,
            };
        });
        return { models: { userTenants: makeFakeModel({ updateMany }) }, updateMany, writesBySession };
    }

    function demote(target: Membership, session: ClientSession, models: HookModelRegistry) {
        return runMembershipChangeGuard({
            operation: "update",
            values: { _id: target._id, tenantId: TENANT_ID, role: "admin" },
            user: { userTenant: makeCaller("owner") },
            getCb: vi.fn<HookRead>().mockResolvedValue(target),
            models,
            session,
            getRoles,
        });
    }

    it("locks the other active owners in the write session instead of a plain read", async () => {
        const ownerA = makeMembership({ role: "owner" });
        const ownerB = makeMembership({ role: "owner" });
        const { models, updateMany } = makeOwnersModel([ownerA, ownerB]);
        const session = makeFakeSession();

        await demote(ownerA, session, models);

        expect(updateMany).toHaveBeenCalledWith(
            { tenantId: TENANT_ID, role: "owner", status: "active", _id: { $ne: ownerA._id } },
            { $currentDate: { updatedAt: true } },
            { session },
        );
    });

    it("rejects demoting the last active owner inside the transaction", async () => {
        const ownerA = makeMembership({ role: "owner" });
        const { models } = makeOwnersModel([ownerA, makeMembership({ role: "admin" })]);

        await expect(demote(ownerA, makeFakeSession(), models)).rejects.toThrow("at least one active owner");
    });

    it("makes two concurrent demotions of different owners write a common document", async () => {
        const ownerA = makeMembership({ role: "owner" });
        const ownerB = makeMembership({ role: "owner" });
        const { models, writesBySession } = makeOwnersModel([ownerA, ownerB]);
        const sessionDemotingA = makeFakeSession("A");
        const sessionDemotingB = makeFakeSession("B");

        // Both snapshots still see the other owner as active, so both guards pass...
        await Promise.all([demote(ownerA, sessionDemotingA, models), demote(ownerB, sessionDemotingB, models)]);

        // ...but each transaction now also writes the document the other one changes
        // (its target), so MongoDB aborts one of them with a WriteConflict.
        const docsA = new Set([ownerA._id, ...writesBySession.get(sessionDemotingA)!]);
        const docsB = new Set([ownerB._id, ...writesBySession.get(sessionDemotingB)!]);
        expect([...docsA].filter((id) => docsB.has(id)).sort()).toEqual([ownerA._id, ownerB._id].sort());
    });

    it("runBeforeDeleteHooks passes the delete session to the guard", async () => {
        setAuthConfig({
            checkIfItemExistsOnDb: null,
            basicModels: null,
            basicConfigs: null,
            industryRoleRegistry: { weddings: ROLES },
            secret: "",
        });
        const ownerA = makeMembership({ role: "owner" });
        const { models, updateMany } = makeOwnersModel([ownerA]);
        const session = makeFakeSession();

        await expect(
            runBeforeDeleteHooks({
                cfgForCat: { beforeDelete: [{ type: "validateMembershipChange", operation: "delete" }] },
                item: ownerA,
                userToken: { id: "u1" },
                userTenant: makeCaller("owner"),
                getCb: vi.fn<HookRead>(),
                models,
                session,
            }),
        ).rejects.toThrow("at least one active owner");
        expect(updateMany).toHaveBeenCalledWith(expect.anything(), expect.anything(), { session });
    });
});

describe("validateMembershipChange hook via runConfigActions", () => {
    beforeEach(() => {
        setAuthConfig({
            checkIfItemExistsOnDb: null,
            basicModels: null,
            basicConfigs: null,
            industryRoleRegistry: { weddings: ROLES },
            secret: "",
        });
    });

    it("aborts beforeUpdate on self promotion before any write", async () => {
        const caller = makeCaller("admin");
        const getCb = vi.fn<HookRead>().mockResolvedValue({ ...caller, tenantId: TENANT_ID });
        const cb = vi.fn<HookWrite>();
        await expect(
            runConfigActions({
                config: [{ type: "validateMembershipChange", operation: "update" }],
                values: { _id: caller._id, tenantId: TENANT_ID, role: "owner" },
                user: { userTenant: caller },
                cb,
                getCb,
                models: {},
            }),
        ).rejects.toThrow("your own role or status");
        expect(cb).not.toHaveBeenCalled();
    });

    it("passes an allowed update through unchanged", async () => {
        const target = makeMembership({ role: "editor" });
        const getCb = vi.fn<HookRead>().mockResolvedValue(target);
        const result = await runConfigActions({
            config: [{ type: "validateMembershipChange", operation: "update" }],
            values: { _id: target._id, tenantId: TENANT_ID, role: "admin" },
            user: { userTenant: makeCaller("owner") },
            getCb,
            models: {},
        });
        expect(result.resultValues).toEqual(expect.objectContaining({ role: "admin" }));
    });
});

describe("runBeforeDeleteHooks", () => {
    const cfgForCat: BeforeDeleteHooksConfig = { beforeDelete: [{ type: "validateMembershipChange", operation: "delete" }] };

    beforeEach(() => {
        setAuthConfig({
            checkIfItemExistsOnDb: null,
            basicModels: null,
            basicConfigs: null,
            industryRoleRegistry: { weddings: ROLES },
            secret: "",
        });
    });

    async function deleteWithGuard(
        item: DataRecord,
        callerRole: string,
        deleteItem: () => void,
        getCb = vi.fn<HookRead>().mockResolvedValue(null),
    ) {
        await runBeforeDeleteHooks({
            cfgForCat,
            item,
            userToken: { id: "u1" },
            userTenant: makeCaller(callerRole),
            getCb,
            models: {},
        });
        deleteItem();
    }

    it("blocks an admin deleting the owner membership and never deletes", async () => {
        const deleteItem = vi.fn();
        await expect(deleteWithGuard(makeMembership({ role: "owner" }), "admin", deleteItem)).rejects.toThrow(
            "higher role",
        );
        expect(deleteItem).not.toHaveBeenCalled();
    });

    it("lets an admin delete a lower member", async () => {
        const deleteItem = vi.fn();
        await deleteWithGuard(makeMembership({ role: "editor" }), "admin", deleteItem);
        expect(deleteItem).toHaveBeenCalledOnce();
    });

    it("is a no-op for categories without beforeDelete hooks", async () => {
        const getCb = vi.fn<HookRead>();
        await runBeforeDeleteHooks({ cfgForCat: {}, item: {}, userToken: {}, userTenant: null, getCb, models: {} });
        expect(getCb).not.toHaveBeenCalled();
    });
});

describe("assertBulkUpdateAllowed", () => {
    it("rejects categories that opt out of bulk updates", () => {
        expect(() => assertBulkUpdateAllowed({ disableBulkUpdate: true }, "userTenants")).toThrow(
            "Bulk update is not allowed",
        );
    });

    it("allows other categories", () => {
        expect(() => assertBulkUpdateAllowed({}, "tasks")).not.toThrow();
        expect(() => assertBulkUpdateAllowed(undefined, "tasks")).not.toThrow();
    });
});
