/**
 * First-boot system bootstrap (server-only).
 *
 * On a fresh database it creates, exactly once even when several instances
 * cold-start together, the system tenant, the SYSTEM_OWNER_EMAIL owner user
 * and active owner membership, and the FREE / PREMIUMT system plans. Every
 * write is a find-or-create on a unique index, so concurrent runs converge on
 * one set. It then caches the system ids (`setResolvedSystemIds`).
 *
 * Legacy mode (SYSTEM_TENANT_ID set): only verifies the ids exist; it never
 * writes and never creates.
 *
 * In both modes it then runs the pending database migrations
 * (`src/migrations`), claimed once per database. A failing migration rejects
 * the bootstrap (the ids stay cached) and is retried on the next attempt.
 *
 * `ensureSystemBootstrap()` is the per-instance gate every entry point awaits:
 * after the first success it is one in-memory boolean (no DB work). It takes
 * no input: only process.env and the DB, never request data.
 */
import {
    connectToDatabase,
    findOrCreateDocument,
    isDuplicateKeyError,
    runPendingMigrations,
    setResolvedSystemIds,
    updateItemFromDb,
    type DbModel,
    type Filter,
    type InsertModel,
} from "@moix197/db/server";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";
import { basicModels } from "@/data/models/models";
import MigrationRun from "@/data/models/MigrationRun.model";
import { migrations } from "@/migrations";
import { userAccountDeps as defaultUserAccountDeps } from "@/lib/userAccounts";
import {
    AmbiguousAccountError,
    findOrCreateUserByEmail,
    findUserByEmail,
    type NewUserDefaults,
    type UserAccountDeps,
    type UserAccountRecord,
} from "@/lib/userAccountResolver";

/** Caps the index waits plus the writes (below the 60 s cron maxDuration). */
export const BOOTSTRAP_TIMEOUT_MS = 8000;
const MAX_BACKOFF_MS = 60_000;
const SYSTEM_PLAN_CODES = ["FREE", "PREMIUMT"] as const;

export interface BootstrapModel {
    findOne(filter: Filter): PromiseLike<unknown>;
    init(): Promise<unknown>;
}

export interface SystemBootstrapDeps {
    /** Counter is written transitively (Plan pre-validate seqId upsert); only its index is awaited. */
    models: {
        Tenant: BootstrapModel;
        User: BootstrapModel;
        UserTenant: BootstrapModel;
        Plan: BootstrapModel;
        Counter: BootstrapModel;
    };
    findOrCreate: (model: BootstrapModel, query: Filter, values: Record<string, unknown>) => Promise<unknown>;
    userAccountDeps: UserAccountDeps;
    setUserRole: (userId: string, role: "owner") => Promise<void>;
    /** Runs the pending migrations for the resolved system tenant (after the ids are cached). */
    runMigrations: (tenantId: string) => Promise<void>;
    env: Record<string, string | undefined>;
    logWarn?: (message: string) => void;
}

export interface SystemIds {
    tenantId: string;
    defaultPlanId?: string;
}

const REQUIRED_OWNER_MESSAGE =
    "[Bootstrap] SYSTEM_OWNER_EMAIL is required to create the system tenant on a fresh database";

function readEnv(env: SystemBootstrapDeps["env"], name: string): string | undefined {
    const value = env[name]?.trim();
    return value ? value : undefined;
}

function idOf(record: unknown): string {
    const id = idToString(readProperty(record, "_id"));
    if (!id) throw new Error("[Bootstrap] stored record has no _id");
    return id;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("[Bootstrap] bootstrap timed out")), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------- legacy mode

async function verifyLegacyPlanId(deps: SystemBootstrapDeps, tenantId: string): Promise<string | undefined> {
    const dbName = deps.env.DB_NAME;
    const planId = readEnv(deps.env, "SYSTEM_DEFAULT_PLAN_ID");
    if (planId) {
        const plan = isObjectIdString(planId) ? await deps.models.Plan.findOne({ _id: planId, tenantId }) : null;
        if (!plan) {
            throw new Error(
                `[Bootstrap] SYSTEM_DEFAULT_PLAN_ID=${planId} is not a system plan of the system tenant in database ${dbName}; fix the id or unset it`,
            );
        }
        return planId;
    }
    const free = await deps.models.Plan.findOne({ ownerType: "system", tenantId, code: "FREE" });
    if (!free) deps.logWarn?.("[Bootstrap] no FREE system plan found; SYSTEM_DEFAULT_PLAN_ID stays unresolved");
    return free ? idOf(free) : undefined;
}

/** SYSTEM_TENANT_ID is set: verify, never write, never create. */
async function verifyLegacySystemIds(deps: SystemBootstrapDeps, tenantId: string): Promise<SystemIds> {
    if (!isObjectIdString(tenantId)) throw new Error("Server misconfiguration: SYSTEM_TENANT_ID.");
    const tenant = await deps.models.Tenant.findOne({ _id: tenantId, isSystem: true });
    if (!tenant) {
        throw new Error(
            `[Bootstrap] SYSTEM_TENANT_ID=${tenantId} is not a system tenant in database ${deps.env.DB_NAME}; fix the id or unset it`,
        );
    }
    return { tenantId, defaultPlanId: await verifyLegacyPlanId(deps, tenantId) };
}

// ------------------------------------------------------------------ auto mode

function systemTenantValues(env: SystemBootstrapDeps["env"]): Record<string, unknown> {
    return {
        name: readEnv(env, "SYSTEM_TENANT_NAME") ?? "System",
        slug: readEnv(env, "SYSTEM_TENANT_SLUG") ?? "system",
        isSystem: true,
        industry: "system",
        plan: "unlimited",
        status: "active",
        features: [],
    };
}

async function resolveSystemTenant(deps: SystemBootstrapDeps): Promise<string> {
    const existing = await deps.models.Tenant.findOne({ isSystem: true });
    if (existing) return idOf(existing);
    if (!readEnv(deps.env, "SYSTEM_OWNER_EMAIL")) throw new Error(REQUIRED_OWNER_MESSAGE);
    try {
        return idOf(await deps.findOrCreate(deps.models.Tenant, { isSystem: true }, systemTenantValues(deps.env)));
    } catch (error) {
        // E11000 whose winner re-read found no system tenant: the slug belongs to a regular tenant
        if (!isDuplicateKeyError(error)) throw error;
        throw new Error("[Bootstrap] a regular tenant already uses the system tenant slug; set SYSTEM_TENANT_SLUG");
    }
}

async function warnIfOwnerChanged(deps: SystemBootstrapDeps, ownerUserId: unknown, email: string | undefined) {
    if (!email) return;
    const owner = await deps.models.User.findOne({ _id: ownerUserId });
    const account = readProperty(owner, "account");
    if (typeof account === "string" && normalizeEmail(account) === normalizeEmail(email)) return;
    deps.logWarn?.(
        "[Bootstrap] SYSTEM_OWNER_EMAIL differs from the existing system owner; ownership is not transferred automatically (README \"System seed\")",
    );
}

async function findOwnerUser(deps: SystemBootstrapDeps, email: string): Promise<UserAccountRecord | null> {
    try {
        return await findUserByEmail(email, deps.userAccountDeps);
    } catch (error) {
        if (!(error instanceof AmbiguousAccountError)) throw error;
        throw new Error(
            "[Bootstrap] SYSTEM_OWNER_EMAIL matches several accounts; resolve with scripts/normalize-user-accounts.ts",
        );
    }
}

function ownerName(env: SystemBootstrapDeps["env"], email: string): string {
    const [localPart = ""] = normalizeEmail(email).split("@");
    return readEnv(env, "SYSTEM_OWNER_NAME") ?? localPart;
}

function assertNotBanned(user: UserAccountRecord | null): void {
    if (user?.role !== "banned") return;
    throw new Error("[Bootstrap] SYSTEM_OWNER_EMAIL belongs to a banned user; unban it or change SYSTEM_OWNER_EMAIL");
}

/** Promotes the SYSTEM_OWNER_EMAIL row (never a banned one), or creates it as owner. */
async function resolveOwnerUser(deps: SystemBootstrapDeps, email: string): Promise<string> {
    const found = await findOwnerUser(deps, email);
    assertNotBanned(found);
    // `role` rides along: createUser spreads the defaults into the new row
    const defaults: NewUserDefaults & { role: "owner" } = {
        role: "owner",
        accountType: "email",
        name: ownerName(deps.env, email),
        image: readEnv(deps.env, "SYSTEM_USER_IMAGE"),
    };
    const user = found ?? (await findOrCreateUserByEmail(email, defaults, deps.userAccountDeps));
    assertNotBanned(user); // a concurrent sign-in may have created the row first
    const userId = idOf(user);
    if (user.role !== "owner") await deps.setUserRole(userId, "owner");
    return userId;
}

async function ensureSystemOwner(deps: SystemBootstrapDeps, tenantId: string): Promise<void> {
    const email = readEnv(deps.env, "SYSTEM_OWNER_EMAIL");
    // No re-elevation: once any owner membership exists, ownership changes are manual
    const ownerMembership = await deps.models.UserTenant.findOne({ tenantId, role: "owner" });
    if (ownerMembership) return warnIfOwnerChanged(deps, readProperty(ownerMembership, "userId"), email);
    if (!email) throw new Error(REQUIRED_OWNER_MESSAGE);

    const userId = await resolveOwnerUser(deps, email);
    const membership = await deps.findOrCreate(
        deps.models.UserTenant,
        { userId, tenantId },
        {
            userId,
            tenantId,
            role: "owner",
            status: "active",
            display: { email: normalizeEmail(email), name: ownerName(deps.env, email) },
        },
    );
    warnIfNotActiveOwner(deps, membership);
}

/** A pre-existing non-owner membership is never upgraded automatically (no silent privilege change). */
function warnIfNotActiveOwner(deps: SystemBootstrapDeps, membership: unknown): void {
    if (readProperty(membership, "role") === "owner" && readProperty(membership, "status") === "active") return;
    deps.logWarn?.(
        "[Bootstrap] SYSTEM_OWNER_EMAIL's system-tenant membership is not an active owner membership; it is not upgraded automatically, fix it manually (README \"System seed\")",
    );
}

function systemPlanValues(code: (typeof SYSTEM_PLAN_CODES)[number], tenantId: string): Record<string, unknown> {
    const base = { code, tax: 0, currency: "usd", status: "active", ownerType: "system", targetType: "tenant", tenantId };
    if (code === "FREE") {
        return { ...base, name: "Free Tier", price: 0, discount: 0, totalPrice: 0, interval: "unlimited" };
    }
    // 250 with a 20% discount
    return { ...base, name: "Premium Team Tier", price: 250, discount: 20, totalPrice: 200, interval: "month" };
}

/** FREE and PREMIUMT system plans; returns the FREE plan id. */
async function ensureSystemPlans(deps: SystemBootstrapDeps, tenantId: string): Promise<string> {
    const [free] = await Promise.all(
        SYSTEM_PLAN_CODES.map((code) =>
            deps.findOrCreate(deps.models.Plan, { ownerType: "system", tenantId, code }, systemPlanValues(code, tenantId)),
        ),
    );
    return idOf(free);
}

async function bootstrapFreshOrAuto(deps: SystemBootstrapDeps): Promise<SystemIds> {
    // Unique-index claims are race-safe only once their indexes exist, including
    // Counter's {tenantId, category}: concurrent seqId upserts before it would
    // create duplicate counters (duplicate plan seqIds)
    await Promise.all(Object.values(deps.models).map((model) => model.init()));
    const tenantId = await resolveSystemTenant(deps);
    await ensureSystemOwner(deps, tenantId);
    const freePlanId = await ensureSystemPlans(deps, tenantId);
    return { tenantId, defaultPlanId: readEnv(deps.env, "SYSTEM_DEFAULT_PLAN_ID") ?? freePlanId };
}

// Values are server constants and env, never request data. The config-driven
// validator is not used: it keeps only form fields and would strip isSystem,
// role, ownerType and the other seeded fields (the users create form is empty).
async function resolveSystemIds(deps: SystemBootstrapDeps): Promise<SystemIds> {
    const legacyTenantId = readEnv(deps.env, "SYSTEM_TENANT_ID");
    return legacyTenantId ? verifyLegacySystemIds(deps, legacyTenantId) : bootstrapFreshOrAuto(deps);
}

/** Core, un-memoised bootstrap (DB connection already open). Caches the ids, runs migrations, returns the ids. */
export async function runSystemBootstrap(deps: SystemBootstrapDeps): Promise<SystemIds> {
    const ids = await withTimeout(resolveSystemIds(deps), BOOTSTRAP_TIMEOUT_MS);
    setResolvedSystemIds(ids);
    await deps.runMigrations(ids.tenantId);
    return ids;
}

// ---------------------------------------------------------------- default wiring

type BootstrapDbModel = BootstrapModel & InsertModel & Pick<DbModel, "findOne">;

/** The registry model `findOrCreate` was handed back (always one of the deps models). */
function toDbModel(model: BootstrapModel, dbModels: BootstrapDbModel[]): BootstrapDbModel {
    const dbModel = dbModels.find((candidate) => candidate === model);
    if (!dbModel) throw new Error("[Bootstrap] unknown model");
    return dbModel;
}

export function createDefaultSystemBootstrapDeps(
    env: Record<string, string | undefined> = process.env,
): SystemBootstrapDeps {
    const models: Record<keyof SystemBootstrapDeps["models"], BootstrapDbModel> = {
        Tenant: basicModels.tenants,
        User: basicModels.users,
        UserTenant: basicModels.userTenants,
        Plan: basicModels.plans,
        Counter: basicModels.counters,
    };
    return {
        models,
        findOrCreate: (model, query, values) => findOrCreateDocument(toDbModel(model, Object.values(models)), query, values),
        userAccountDeps: defaultUserAccountDeps,
        setUserRole: async (userId, role) => {
            await updateItemFromDb({ id: userId, category: "users", data: { role }, models: basicModels });
        },
        runMigrations: async (tenantId) => {
            // The claim is race-safe only once the unique index exists
            await withTimeout(MigrationRun.init(), BOOTSTRAP_TIMEOUT_MS);
            await runPendingMigrations({ tenantId, migrations, runModel: MigrationRun });
        },
        env,
        logWarn: (message) => console.warn(message),
    };
}

async function bootstrapFromEnv(): Promise<void> {
    await connectToDatabase();
    await runSystemBootstrap(createDefaultSystemBootstrapDeps());
}

// ---------------------------------------------------------------- gate

interface GateState {
    done: boolean;
    attempt: number;
    failedAt?: number;
    lastError?: unknown;
    inflight?: Promise<void>;
    /** Run once, inside the in-flight run, by the first success after they were registered. */
    onSuccess: Array<() => Promise<void>>;
}

const globalForBootstrap = globalThis as typeof globalThis & { __systemBootstrap?: GateState };

function gateState(): GateState {
    return (globalForBootstrap.__systemBootstrap ??= { done: false, attempt: 0, onSuccess: [] });
}

/** The bootstrap itself succeeded: a listener failure is logged, never fails the gate. */
function runSuccessListener(listener: () => Promise<void>): Promise<void> {
    return listener().catch((error: unknown) => console.error("[Bootstrap] Post-bootstrap step failed:", error));
}

async function runSuccessListeners(state: GateState): Promise<void> {
    for (const listener of state.onSuccess.splice(0)) await runSuccessListener(listener);
}

function isInBackoff(state: GateState): boolean {
    if (state.failedAt === undefined || state.attempt === 0) return false;
    const window = Math.min(1000 * 2 ** (state.attempt - 1), MAX_BACKOFF_MS);
    return Date.now() < state.failedAt + window;
}

async function attemptBootstrap(state: GateState, run: () => Promise<unknown>): Promise<void> {
    try {
        await run();
        // Before `done`: concurrent callers share this in-flight run, so they wait for the listeners too
        await runSuccessListeners(state);
        state.done = true;
        state.attempt = 0;
    } catch (error) {
        state.attempt += 1;
        state.failedAt = Date.now();
        state.lastError = error;
        console.error("[Bootstrap] System bootstrap failed:", error instanceof Error ? error.message : error);
        throw error;
    }
}

/** Gate around `run`: shared in-flight run, fast path after success, bounded backoff after failure. */
export function runBootstrapGate(run: () => Promise<unknown>): Promise<void> {
    if (process.env.NEXT_PHASE === "phase-production-build") return Promise.resolve();
    const state = gateState();
    if (state.done) return Promise.resolve();
    if (state.inflight) return state.inflight;
    if (isInBackoff(state)) return Promise.reject(state.lastError);
    // `.finally` always runs after this assignment, even if `run` throws synchronously
    const inflight = attemptBootstrap(state, run).finally(() => {
        if (state.inflight === inflight) state.inflight = undefined;
    });
    state.inflight = inflight;
    return inflight;
}

/** Awaited by every entry point before any other work. Takes no request input. */
export function ensureSystemBootstrap(): Promise<void> {
    return runBootstrapGate(bootstrapFromEnv);
}

/**
 * Run `listener` once after the next successful bootstrap in this instance
 * (right away when it already succeeded). The state is on globalThis, so a
 * listener registered by instrumentation runs from a route bundle's gate.
 */
export function onSystemBootstrapSuccess(listener: () => Promise<void>): void {
    const state = gateState();
    if (state.done) {
        void runSuccessListener(listener);
        return;
    }
    state.onSuccess.push(listener);
}

/** Generic 503 for a failed gate: never carries env values, ids or the error detail. */
export function systemNotInitializedResponse(): Response {
    return Response.json({ err: true, message: "Server is not initialized" }, { status: 503 });
}

/** Test helper: forget the gate state. */
export function resetSystemBootstrapGate(): void {
    globalForBootstrap.__systemBootstrap = undefined;
}
