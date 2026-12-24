/**
 * Membership (userTenants) change guard.
 *
 * Enforces role hierarchy on member updates and deletes so a member with
 * userTenants grants cannot escalate their own privileges or lock the owner
 * out. Rules:
 *   - a caller may only touch memberships ranked at or below their own role,
 *     and may only assign roles ranked at or below their own role;
 *   - a caller cannot change their own role or status;
 *   - the last active owner of a tenant cannot be demoted, deactivated or deleted.
 *
 * Ranks come from the `rank` field of each role in the industry role registry.
 * Unknown roles (or roles without a rank) fail closed: an unranked caller or
 * requested role is always rejected, and an unranked target (legacy or removed
 * role) can only be managed by an owner whose role is the top-ranked role.
 */
import { getAuthConfig } from "@moix197/auth/config";
import { ForbiddenError } from "@moix197/auth/src/server/forbiddenError";
import type { ClientSession, UpdateResult } from "@moix197/db/server";
import { readProperty, readPropertyStrict } from "@moix197/helpers/src/propertyAccess";
import type { HookModelRegistry, HookUserContext } from "./hookEngineTypes";
import type { HookRead } from "./tenantPinnedRead";
import { assertModelMethod, readMembershipIndustry } from "./untypedAccess";

export const OWNER_ROLE = "owner";
const ACTIVE_STATUS = "active";

type RoleTemplateLike = { key: string; rank?: number };
export type IndustryRolesLike = Record<string, RoleTemplateLike>;

export type MembershipLike = {
    _id?: unknown;
    role?: string | null;
    status?: string | null;
};

export type MembershipOperation = "update" | "delete";

export function getRoleRank(
    roles: IndustryRolesLike | undefined,
    roleKey: string | null | undefined,
): number | null {
    if (!roles || !roleKey || !Object.hasOwn(roles, roleKey)) return null;
    const rank = roles[roleKey]?.rank;
    return typeof rank === "number" ? rank : null;
}

function sameId(a: unknown, b: unknown): boolean {
    return a != null && b != null && String(a) === String(b);
}

function isActiveOwner(member: MembershipLike): boolean {
    return member.role === OWNER_ROLE && member.status === ACTIVE_STATUS;
}

/** True when `roleKey` is the owner role and no role in the registry outranks it. */
function isTopRankedOwner(roles: IndustryRolesLike, roleKey: string | null | undefined): boolean {
    const rank = getRoleRank(roles, roleKey);
    if (roleKey !== OWNER_ROLE || rank === null) return false;
    return Object.keys(roles).every((key) => (getRoleRank(roles, key) ?? -Infinity) <= rank);
}

function requireRank(roles: IndustryRolesLike, roleKey: string | null | undefined, what: string): number {
    const rank = getRoleRank(roles, roleKey);
    if (rank === null) throw new Error(`Invalid ${what} role.`);
    return rank;
}

/** Throws when the caller's rank does not cover the target membership or the role being assigned. */
export function assertRoleHierarchy({
    caller,
    target,
    nextRole,
    roles,
}: {
    caller: MembershipLike;
    target: MembershipLike;
    nextRole?: string | null;
    roles: IndustryRolesLike;
}): void {
    const callerRank = requireRank(roles, caller.role, "caller");
    const targetRank = getRoleRank(roles, target.role);
    if (targetRank === null && !isTopRankedOwner(roles, caller.role)) {
        throw new ForbiddenError("Only the workspace owner can manage a member with an unknown role.", "errors.memberRoleUnknown");
    }
    if (targetRank !== null && targetRank > callerRank) {
        throw new ForbiddenError("You cannot manage a member with a higher role than yours.", "errors.memberRoleHigher");
    }
    if (nextRole != null && requireRank(roles, nextRole, "requested") > callerRank) {
        throw new ForbiddenError("You cannot assign a role higher than your own.", "errors.assignedRoleHigher");
    }
}

/** Throws when the caller tries to change their own role or status. */
export function assertNotSelfRoleOrStatusChange({
    caller,
    target,
    changes,
}: {
    caller: MembershipLike;
    target: MembershipLike;
    changes: MembershipLike;
}): void {
    if (!sameId(caller._id, target._id)) return;
    const roleChanged = changes.role != null && changes.role !== target.role;
    const statusChanged = changes.status != null && changes.status !== target.status;
    if (roleChanged || statusChanged) {
        throw new ForbiddenError("You cannot change your own role or status.", "errors.ownRoleOrStatus");
    }
}

/** True when the operation would leave the target no longer an active owner. */
export function removesActiveOwner(
    target: MembershipLike,
    changes: MembershipLike,
    operation: MembershipOperation,
): boolean {
    if (!isActiveOwner(target)) return false;
    if (operation === "delete") return true;
    return isActiveOwner({ ...target, ...stripNullish(changes) }) === false;
}

function stripNullish(changes: MembershipLike): MembershipLike {
    const out: MembershipLike = {};
    if (changes.role != null) out.role = changes.role;
    if (changes.status != null) out.status = changes.status;
    return out;
}

/**
 * Full guard. `findOtherActiveOwner` is only called when the change would
 * remove an active owner, and must return another active owner of the same
 * tenant (or null).
 */
export async function assertMembershipChangeAllowed({
    caller,
    target,
    changes = {},
    operation,
    roles,
    findOtherActiveOwner,
}: {
    caller: MembershipLike;
    target: MembershipLike;
    changes?: MembershipLike;
    operation: MembershipOperation;
    roles: IndustryRolesLike | undefined;
    findOtherActiveOwner: () => Promise<unknown>;
}): Promise<void> {
    if (!roles) throw new Error("Roles are not configured for this workspace.");
    if (operation === "update") {
        assertNotSelfRoleOrStatusChange({ caller, target, changes });
    }
    assertRoleHierarchy({ caller, target, nextRole: changes.role, roles });
    if (removesActiveOwner(target, changes, operation) && !(await findOtherActiveOwner())) {
        throw new ForbiddenError("A workspace must keep at least one active owner.", "errors.lastActiveOwner");
    }
}

function getRolesForIndustry(industry: string | undefined): IndustryRolesLike | undefined {
    if (!industry) return undefined;
    return getAuthConfig()?.industryRoleRegistry?.[industry];
}

/**
 * Last-owner check inside the write's transaction. Two transactions that each
 * demote a different owner write disjoint documents, so a plain read would let
 * both commit (write skew) and leave no owner. Touching every other active owner
 * in the same session makes those transactions write a common document, so
 * MongoDB aborts one with a WriteConflict. Returns the other owners found, or null.
 */
/** `userTenants` slice: the owner lock write. */
interface OwnerLockModel {
    updateMany(
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options: { session: ClientSession },
    ): PromiseLike<UpdateResult>;
}

export async function lockOtherActiveOwners({
    tenantId,
    targetId,
    models,
    session,
}: {
    tenantId: string;
    targetId: unknown;
    models: HookModelRegistry | undefined;
    session: ClientSession;
}): Promise<number | null> {
    const userTenants = readPropertyStrict(models, "userTenants");
    assertModelMethod<OwnerLockModel>(userTenants, "updateMany", "models.userTenants");
    const result = await userTenants.updateMany(
        { tenantId, role: OWNER_ROLE, status: ACTIVE_STATUS, _id: { $ne: String(targetId) } },
        { $currentDate: { updatedAt: true } },
        { session },
    );
    return result?.matchedCount > 0 ? result.matchedCount : null;
}

/**
 * Role / status as the guard compares them. Schema values are strings; any
 * other value is compared as its string form (role lookups and messages
 * already coerce it), so a non-string patch still trips the checks.
 */
function readMembershipField(value: unknown): string | null | undefined {
    return value == null ? value : String(value);
}

/** A userTenants row or patch, as the guard reads it. */
function toMembershipLike(value: unknown): MembershipLike {
    return {
        _id: readProperty(value, "_id"),
        role: readMembershipField(readProperty(value, "role")),
        status: readMembershipField(readProperty(value, "status")),
    };
}

/**
 * Hook adapter for the `validateMembershipChange` hook type.
 * - update: `values` holds the validated patch plus `_id` and the server `tenantId`;
 *   the current membership is loaded tenant-scoped through `getCb`.
 * - delete: `values` is the (already tenant-scoped) membership being deleted.
 * - With a `session` (the route's write transaction) the last-owner check locks the
 *   other active owners (`lockOtherActiveOwners`) so concurrent demotions cannot
 *   both commit; without one it falls back to a plain read.
 */
export async function runMembershipChangeGuard({
    operation,
    values,
    user,
    getCb,
    models,
    session,
    getRoles = getRolesForIndustry,
}: {
    operation: MembershipOperation;
    values: Record<string, unknown>;
    user: HookUserContext | undefined;
    session?: ClientSession;
    getCb: HookRead;
    models: HookModelRegistry | undefined;
    getRoles?: (industry: string | undefined) => IndustryRolesLike | undefined;
}): Promise<void> {
    const caller = user?.userTenant;
    const rawTenantId = readProperty(caller?.tenantId, "_id") ?? caller?.tenantId;
    if (!caller?._id || !rawTenantId) throw new Error("A workspace membership is required.");
    // Plain strings: the db layer converts ObjectId strings itself.
    const tenantId = String(rawTenantId);

    const targetRow =
        operation === "delete"
            ? values
            : await getCb({ category: "userTenants", data: { _id: String(values._id), tenantId }, models, skipNotFound: true });
    if (!targetRow) throw new Error("Member not found.");
    const target = toMembershipLike(targetRow);

    await assertMembershipChangeAllowed({
        caller,
        target,
        changes: operation === "update" ? toMembershipLike({ role: values.role, status: values.status }) : {},
        operation,
        roles: getRoles(readMembershipIndustry(caller)),
        findOtherActiveOwner: () =>
            session
                ? lockOtherActiveOwners({ tenantId, targetId: target._id, models, session })
                : getCb({
                      category: "userTenants",
                      data: { tenantId, role: OWNER_ROLE, status: ACTIVE_STATUS, _id: { $ne: String(target._id) } },
                      models,
                      skipNotFound: true,
                  }),
    });
}
