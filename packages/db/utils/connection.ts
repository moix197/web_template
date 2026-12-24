import mongoose from "mongoose";
import { getDatabaseConfig, setDatabaseConfig } from "../config";

// The in-flight connection is cached on globalThis so every bundle context
// and every warm serverless invocation reuses one connection (and one pool)
// instead of opening a new one per module instance.
const globalForMongo = globalThis as typeof globalThis & {
    __mongoConnectPromise?: Promise<typeof mongoose.connection> | null;
};

const READY_STATE_CONNECTED = 1;

function parsePositiveInt(value: string | undefined): number | undefined {
    const parsed = parseInt(value ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function getConnectOptions(dbName: string): mongoose.ConnectOptions {
    const maxPoolSize = parsePositiveInt(process.env.DB_MAX_POOL_SIZE);

    return {
        dbName,
        bufferCommands: true,
        serverSelectionTimeoutMS:
            parsePositiveInt(process.env.DB_SERVER_SELECTION_TIMEOUT_MS) ?? 30000,
        // Only override the driver default (100) when explicitly configured
        ...(maxPoolSize ? { maxPoolSize } : {}),
    };
}

// mongoose.connect() can resolve before the connection state settles to
// "connected" and the native db handle populates.
async function waitUntilConnected(connection: typeof mongoose.connection) {
    if (connection.readyState === READY_STATE_CONNECTED) return;
    await new Promise((resolve, reject) => {
        connection.once("connected", () => resolve(null));
        connection.once("error", reject);
    });
}

// async so a sync throw (e.g. missing DB name) becomes a rejected promise
async function startConnection(uri: string, dbName: string) {
    const m = await mongoose.connect(uri, getConnectOptions(dbName));
    await waitUntilConnected(m.connection);
    console.log("Successfully connected to MongoDB");
    return m.connection;
}

async function connectToDatabase(uri?: string, dbName?: string) {
    if (dbName) setDatabaseConfig(dbName);

    // Fast path: already connected with a live native db handle.
    if (
        mongoose.connection.readyState === READY_STATE_CONNECTED &&
        mongoose.connection.db
    ) {
        return mongoose.connection;
    }

    // Concurrent cold-start requests share a single mongoose.connect().
    const connectPromise = (globalForMongo.__mongoConnectPromise ??=
        startConnection(
            // Unchecked on purpose: when unset, mongoose.connect rejects it with its own error
            uri ?? (process.env.DB_CONN_STRING as string),
            dbName ?? getDatabaseConfig(),
        ));

    try {
        return await connectPromise;
    } catch (error) {
        // Drop the failed promise so the next call retries, unless another
        // caller already replaced it with a fresh attempt
        if (globalForMongo.__mongoConnectPromise === connectPromise) {
            globalForMongo.__mongoConnectPromise = null;
        }
        console.error("Error connecting to MongoDB:", error);
        const err = error as Error;
        throw new Error(err.message || "Couldn't connect to the database");
    }
}

async function disconnectDatabase(): Promise<void> {
    if (!globalForMongo.__mongoConnectPromise) return;
    globalForMongo.__mongoConnectPromise = null;
    await mongoose.disconnect();
}

export { connectToDatabase, disconnectDatabase };
