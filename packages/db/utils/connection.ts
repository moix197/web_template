import mongoose from "mongoose";
import { getDatabaseConfig } from "../config";

// Connection promise cached on globalThis so every webpack bundle context and
// every warm serverless invocation reuses one connection instead of opening
// a new pool per request.
const globalForMongo = globalThis as typeof globalThis & {
    __mongoConnectPromise?: Promise<typeof mongoose> | null;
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
        bufferCommands: true, // This keeps Mongoose buffering enabled
        serverSelectionTimeoutMS:
            parsePositiveInt(process.env.DB_SERVER_SELECTION_TIMEOUT_MS) ?? 30000,
        // Only override the driver default (100) when explicitly configured
        ...(maxPoolSize ? { maxPoolSize } : {}),
    };
}

function startConnection(): Promise<typeof mongoose> {
    const dbName = getDatabaseConfig();
    const dbUri = process.env.DB_CONN_STRING as string;

    return mongoose.connect(dbUri, getConnectOptions(dbName)).then((m) => {
        console.log("Successfully connected to MongoDB");
        return m;
    });
}

async function connectToDatabase() {
    if (mongoose.connection.readyState === READY_STATE_CONNECTED) {
        return mongoose.connection;
    }

    try {
        globalForMongo.__mongoConnectPromise ??= startConnection();
        await globalForMongo.__mongoConnectPromise;
        return mongoose.connection;
    } catch (error) {
        // Drop the failed promise so the next call retries
        globalForMongo.__mongoConnectPromise = null;
        console.error("Error connecting to MongoDB:", error);
        const err = error as Error;
        throw new Error(err.message || "Couldn't connect to the database");
    }
}

export { connectToDatabase };
