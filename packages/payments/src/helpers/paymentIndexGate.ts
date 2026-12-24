/**
 * Per-process gate for payment writes that create Transaction / WebhookEvent
 * records. Their idempotency rests on unique indexes ({tenantId, transactionId}
 * and the WebhookEvent dedupe key); mongoose autoIndex builds them in the
 * background, nothing awaits it, and a failed build (existing duplicates) is
 * silent. Until the indexes are confirmed, those writes are refused.
 *
 * Uses `createIndexes()`, not `init()`: mongoose caches a rejected `init()`
 * forever, so removing the duplicates would need a restart. Success is
 * memoised per model; a failure is retried on a later write after a backoff
 * (1 s, doubling, capped at 60 s), so cleaning the data recovers without a
 * restart. Registries without these models (unit-test doubles) have nothing
 * to ensure.
 */
import type { ModelRegistry } from "../documents";

const MAX_BACKOFF_MS = 60_000;
const PAYMENT_INDEX_CATEGORIES = ["transactions", "webhookEvents"] as const;

interface IndexModel {
    createIndexes(): Promise<unknown>;
}

interface GateState {
    ready: boolean;
    attempt: number;
    failedAt?: number;
    lastErrorCode?: string;
    lastError?: unknown;
    inflight?: Promise<void>;
}

export type PaymentIndexStatus =
    | { status: "ready" }
    | { status: "pending" }
    | { status: "failed"; failedAttempts: number; errorCode?: string };

/** Thrown to the payment write path while the unique indexes are not confirmed. */
export class PaymentIndexesUnavailableError extends Error {
    constructor(cause: unknown) {
        super("[payments] Payment unique indexes are not available; payment write refused", { cause });
        this.name = "PaymentIndexesUnavailableError";
    }
}

// On globalThis so every route bundle in one process shares the state.
const globalForGate = globalThis as typeof globalThis & { __paymentIndexGates?: WeakMap<object, GateState> };

function gateState(model: IndexModel): GateState {
    const gates = (globalForGate.__paymentIndexGates ??= new WeakMap());
    let state = gates.get(model);
    if (!state) {
        state = { ready: false, attempt: 0 };
        gates.set(model, state);
    }
    return state;
}

function hasCreateIndexes(model: unknown): model is IndexModel {
    if ((typeof model !== "object" && typeof model !== "function") || model === null) return false;
    return typeof Reflect.get(model, "createIndexes") === "function";
}

function paymentIndexModels(models: ModelRegistry): IndexModel[] {
    return PAYMENT_INDEX_CATEGORIES.map((category): unknown => models[category]).filter(hasCreateIndexes);
}

function isInBackoff(state: GateState): boolean {
    if (state.failedAt === undefined || state.attempt === 0) return false;
    const window = Math.min(1000 * 2 ** (state.attempt - 1), MAX_BACKOFF_MS);
    return Date.now() < state.failedAt + window;
}

function errorCodeOf(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null) return undefined;
    const code: unknown = Reflect.get(error, "codeName") ?? Reflect.get(error, "code");
    return code === undefined ? undefined : String(code);
}

async function buildIndexes(model: IndexModel, state: GateState): Promise<void> {
    try {
        await model.createIndexes();
        state.ready = true;
        state.attempt = 0;
        state.lastErrorCode = undefined;
        state.lastError = undefined;
    } catch (error) {
        state.attempt += 1;
        state.failedAt = Date.now();
        state.lastErrorCode = errorCodeOf(error);
        state.lastError = error;
        console.error("[payments] Payment unique index build failed; payment writes refused until it succeeds", {
            model: Reflect.get(model, "modelName"),
            errorCode: state.lastErrorCode,
            error: error instanceof Error ? error.message : String(error),
        });
        throw new PaymentIndexesUnavailableError(error);
    }
}

function ensureModelIndexes(model: IndexModel): Promise<void> {
    const state = gateState(model);
    if (state.ready) return Promise.resolve();
    if (state.inflight) return state.inflight;
    if (isInBackoff(state)) return Promise.reject(new PaymentIndexesUnavailableError(state.lastError));
    const inflight = buildIndexes(model, state).finally(() => {
        if (state.inflight === inflight) state.inflight = undefined;
    });
    state.inflight = inflight;
    return inflight;
}

/** Resolves once the payment unique indexes exist; rejects with `PaymentIndexesUnavailableError` otherwise. */
export async function ensurePaymentIndexes(models: ModelRegistry): Promise<void> {
    await Promise.all(paymentIndexModels(models).map(ensureModelIndexes));
}

/** This process's view (no DB call): `pending` until a write or health check has tried the build. */
export function getPaymentIndexStatus(models: ModelRegistry): PaymentIndexStatus {
    const states = paymentIndexModels(models).map(gateState);
    const failed = states.filter((state) => !state.ready && state.attempt > 0);
    const [firstFailed] = failed;
    if (firstFailed) {
        const failedAttempts = Math.max(...failed.map((state) => state.attempt));
        return { status: "failed", failedAttempts, errorCode: firstFailed.lastErrorCode };
    }
    return states.every((state) => state.ready) ? { status: "ready" } : { status: "pending" };
}
