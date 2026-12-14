/**
 * GET /api/health/detailed: migration status is visible only behind
 * HEALTH_SECRET, and a pending or failed migration degrades the check.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const TENANT_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";

const dbMocks = vi.hoisted(() => ({
    connectToDatabase: vi.fn(async () => ({ readyState: 1 })),
    getMigrationsStatus: vi.fn(),
    getSystemTenantId: vi.fn((): string | undefined => "aaaaaaaaaaaaaaaaaaaaaaaa"),
}));

vi.mock("@moix197/db/server", () => dbMocks);
vi.mock("@moix197/queue/server", () => ({
    getRedisOptionsFromEnv: vi.fn(() => ({})),
    isInlineQueueDriver: vi.fn(() => true),
}));
const paymentMocks = vi.hoisted(() => ({
    ensurePaymentIndexes: vi.fn(async () => undefined),
    getPaymentIndexStatus: vi.fn((): { status: string; failedAttempts?: number; errorCode?: string } => ({ status: "ready" })),
}));

vi.mock("@moix197/payments/server", () => paymentMocks);
vi.mock("@/data/models/models", () => ({ basicModels: { transactions: {}, webhookEvents: {} } }));
vi.mock("@/data/models/MigrationRun.model", () => ({ default: { name: "MigrationRun" } }));
vi.mock("@/migrations", () => ({ migrations: [{ id: "2026-01-01-example", up: async () => undefined }] }));

import { GET } from "@/app/api/health/detailed/route";

function makeRequest(authorization?: string) {
    return new Request("http://localhost/api/health/detailed", {
        headers: authorization ? { authorization } : {},
    });
}

beforeEach(() => {
    vi.stubEnv("HEALTH_SECRET", "s3cret");
    dbMocks.getMigrationsStatus.mockReset();
    dbMocks.getSystemTenantId.mockReturnValue(TENANT_ID);
    paymentMocks.ensurePaymentIndexes.mockReset().mockResolvedValue(undefined);
    paymentMocks.getPaymentIndexStatus.mockReset().mockReturnValue({ status: "ready" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("GET /api/health/detailed: migrations", () => {
    it("no bearer → 401, no migration data, status NOT read", async () => {
        const res = await GET(makeRequest());

        expect(res.status).toBe(401);
        expect(JSON.stringify(await res.json())).not.toContain("migrations");
        expect(dbMocks.getMigrationsStatus).not.toHaveBeenCalled();
    });

    it("wrong bearer → 401, status NOT read", async () => {
        const res = await GET(makeRequest("Bearer wrong"));

        expect(res.status).toBe(401);
        expect(dbMocks.getMigrationsStatus).not.toHaveBeenCalled();
    });

    it("authorised + failed → migrations { failed, id } and overall degraded", async () => {
        dbMocks.getMigrationsStatus.mockResolvedValue({ status: "failed", id: "2026-01-01-example" });

        const res = await GET(makeRequest("Bearer s3cret"));
        const body = await res.json();

        expect(res.status).toBe(503);
        expect(body).toEqual(
            expect.objectContaining({ status: "degraded", migrations: { status: "failed", id: "2026-01-01-example" } }),
        );
        expect(dbMocks.getMigrationsStatus).toHaveBeenCalledWith(
            expect.objectContaining({ tenantId: TENANT_ID, migrations: [expect.objectContaining({ id: "2026-01-01-example" })] }),
        );
    });

    it("authorised + pending → degraded", async () => {
        dbMocks.getMigrationsStatus.mockResolvedValue({ status: "pending", id: "2026-01-01-example" });

        const body = await (await GET(makeRequest("Bearer s3cret"))).json();

        expect(body).toEqual(expect.objectContaining({ status: "degraded", migrations: { status: "pending", id: "2026-01-01-example" } }));
    });

    it("authorised + ok → healthy 200", async () => {
        dbMocks.getMigrationsStatus.mockResolvedValue({ status: "ok" });

        const res = await GET(makeRequest("Bearer s3cret"));

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expect.objectContaining({ status: "healthy", migrations: { status: "ok" } }));
    });

    it("no resolved system tenant on this instance → pending with the first id, status NOT read", async () => {
        dbMocks.getSystemTenantId.mockReturnValue(undefined);

        const body = await (await GET(makeRequest("Bearer s3cret"))).json();

        expect(body).toEqual(expect.objectContaining({ status: "degraded", migrations: { status: "pending", id: "2026-01-01-example" } }));
        expect(dbMocks.getMigrationsStatus).not.toHaveBeenCalled();
    });

    it("a status read error degrades without migration data", async () => {
        dbMocks.getMigrationsStatus.mockRejectedValue(new Error("read failed"));

        const res = await GET(makeRequest("Bearer s3cret"));
        const body = await res.json();

        expect(res.status).toBe(503);
        expect(body.migrations).toBeUndefined();
    });
});

describe("GET /api/health/detailed: payment unique indexes", () => {
    it("no bearer → 401, the index build is NOT tried", async () => {
        const res = await GET(makeRequest());

        expect(res.status).toBe(401);
        expect(paymentMocks.ensurePaymentIndexes).not.toHaveBeenCalled();
    });

    it("a failed build is reported (no error detail) and degrades the check", async () => {
        dbMocks.getMigrationsStatus.mockResolvedValue({ status: "ok" });
        paymentMocks.ensurePaymentIndexes.mockRejectedValue(new Error("E11000 duplicate key { transactionId: 'X' }"));
        paymentMocks.getPaymentIndexStatus.mockReturnValue({ status: "failed", failedAttempts: 2, errorCode: "DuplicateKey" });

        const res = await GET(makeRequest("Bearer s3cret"));
        const body = await res.json();

        expect(res.status).toBe(503);
        expect(body).toEqual(expect.objectContaining({
            status: "degraded",
            paymentIndexes: { status: "failed", failedAttempts: 2, errorCode: "DuplicateKey" },
            migrations: { status: "ok" },
        }));
        expect(JSON.stringify(body)).not.toContain("transactionId");
    });

    it("ready indexes keep the check healthy", async () => {
        dbMocks.getMigrationsStatus.mockResolvedValue({ status: "ok" });

        const body = await (await GET(makeRequest("Bearer s3cret"))).json();

        expect(body).toEqual(expect.objectContaining({ status: "healthy", paymentIndexes: { status: "ready" } }));
    });
});
