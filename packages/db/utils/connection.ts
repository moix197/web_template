import mongoose from "mongoose";
import { getDatabaseConfig, setDatabaseConfig } from "../config";

let isConnected: boolean = false;
let connectionPromise: Promise<typeof mongoose.connection> | null = null;

async function connectToDatabase(uri?: string, dbName?: string) {
    const resolvedDbName = dbName ?? getDatabaseConfig();
    const resolvedUri = uri ?? (process.env.DB_CONN_STRING as string);

    if (dbName) setDatabaseConfig(dbName);

    // Fast path: already connected with a live native db handle.
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
        return mongoose.connection;
    }

    // Memoize the in-flight connection so concurrent cold-start requests
    // share a single mongoose.connect() and a single readiness wait.
    if (connectionPromise === null) {
        connectionPromise = mongoose
            .connect(resolvedUri, {
                dbName: resolvedDbName,
                bufferCommands: true,
                serverSelectionTimeoutMS: 30000,
            })
            .then(async (m) => {
                // mongoose.connect() can resolve before the connection state
                // settles to "connected" and the native db handle populates.
                if (m.connection.readyState !== 1) {
                    await new Promise((res, rej) => {
                        m.connection.once("connected", () => res(null));
                        m.connection.once("error", rej);
                    });
                }

                isConnected = true;
                console.log("Successfully connected to MongoDB");
                return m.connection;
            })
            .catch((error) => {
                // Reset so a later request can retry a failed connection.
                connectionPromise = null;
                isConnected = false;
                console.error("Error connecting to MongoDB:", error);
                const err = error as Error;
                throw new Error(err.message || "Couldn't connect to the database");
            });
    }

    return connectionPromise;
}

async function disconnectDatabase(): Promise<void> {
    if (!isConnected) return;
    await mongoose.disconnect();
    isConnected = false;
    connectionPromise = null;
}

export { connectToDatabase, disconnectDatabase };
