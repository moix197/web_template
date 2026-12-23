import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockConnect, mockConnection } = vi.hoisted(() => ({
    mockConnect: vi.fn(),
    mockConnection: { readyState: 0, db: undefined as unknown },
}));

vi.mock("mongoose", () => ({
    default: { connect: mockConnect, connection: mockConnection },
}));

vi.mock("../../config", () => ({
    getDatabaseConfig: () => "test_db",
    setDatabaseConfig: vi.fn(),
}));

// mongoose.connect() resolves with the mongoose instance; its connection is ready.
const connected = () => ({ connection: { ...mockConnection, readyState: 1 } });

import { connectToDatabase } from "../connection";

// Same view of globalThis as connection.ts uses for its cached connect promise
const globalForMongo = globalThis as typeof globalThis & { __mongoConnectPromise?: unknown };

describe("connectToDatabase", () => {
    beforeEach(() => {
        mockConnect.mockReset();
        mockConnection.readyState = 0;
        mockConnection.db = undefined;
        globalForMongo.__mongoConnectPromise = null;
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("returns the existing connection without reconnecting when readyState is connected", async () => {
        mockConnection.readyState = 1;
        mockConnection.db = {};
        const conn = await connectToDatabase();
        expect(conn).toBe(mockConnection);
        expect(mockConnect).not.toHaveBeenCalled();
    });

    it("shares one in-flight connect across concurrent callers", async () => {
        mockConnect.mockResolvedValue(connected());
        await Promise.all([connectToDatabase(), connectToDatabase(), connectToDatabase()]);
        expect(mockConnect).toHaveBeenCalledTimes(1);
    });

    it("keeps default options when pool/timeout env vars are unset", async () => {
        vi.stubEnv("DB_MAX_POOL_SIZE", "");
        vi.stubEnv("DB_SERVER_SELECTION_TIMEOUT_MS", "");
        mockConnect.mockResolvedValue(connected());
        await connectToDatabase();
        const options = mockConnect.mock.calls[0]![1];
        expect(options).toEqual(
            expect.objectContaining({ dbName: "test_db", serverSelectionTimeoutMS: 30000 })
        );
        expect(options).not.toHaveProperty("maxPoolSize");
    });

    it("applies DB_MAX_POOL_SIZE and DB_SERVER_SELECTION_TIMEOUT_MS when set", async () => {
        vi.stubEnv("DB_MAX_POOL_SIZE", "5");
        vi.stubEnv("DB_SERVER_SELECTION_TIMEOUT_MS", "8000");
        mockConnect.mockResolvedValue(connected());
        await connectToDatabase();
        expect(mockConnect.mock.calls[0]![1]).toEqual(
            expect.objectContaining({ maxPoolSize: 5, serverSelectionTimeoutMS: 8000 })
        );
    });

    it("does not clear a newer connect promise set by another caller after a failure", async () => {
        let rejectFirst!: (e: Error) => void;
        mockConnect.mockReturnValueOnce(new Promise((_, reject) => (rejectFirst = reject)));

        const first = connectToDatabase();
        const newerAttempt = Promise.resolve(mockConnection);
        globalForMongo.__mongoConnectPromise = newerAttempt;
        rejectFirst(new Error("stale failure"));

        await expect(first).rejects.toThrow("stale failure");
        expect(globalForMongo.__mongoConnectPromise).toBe(newerAttempt);
    });

    it("clears the cached promise after a failure so the next call retries", async () => {
        mockConnect.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(connected());
        await expect(connectToDatabase()).rejects.toThrow("boom");
        await expect(connectToDatabase()).resolves.toEqual(
            expect.objectContaining({ readyState: 1 }),
        );
        expect(mockConnect).toHaveBeenCalledTimes(2);
    });
});
