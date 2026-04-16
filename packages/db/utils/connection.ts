import mongoose from "mongoose";
import { getDatabaseConfig, setDatabaseConfig } from "../config";

let isConnected: boolean = false;

async function connectToDatabase(uri?: string, dbName?: string) {
    try {
        const resolvedDbName = dbName ?? getDatabaseConfig();
        const resolvedUri = uri ?? (process.env.DB_CONN_STRING as string);

        if (dbName) setDatabaseConfig(dbName);

        if (isConnected) {
            return mongoose.connection;
        }

        await mongoose.connect(resolvedUri, {
            dbName: resolvedDbName,
            bufferCommands: true,
            serverSelectionTimeoutMS: 30000,
        });

        isConnected = true;
        console.log("Successfully connected to MongoDB");
        return mongoose.connection;
    } catch (error) {
        console.error("Error connecting to MongoDB:", error);
        const err = error as Error;
        throw new Error(err.message || "Couldn't connect to the database");
    }
}

async function disconnectDatabase(): Promise<void> {
    if (!isConnected) return;
    await mongoose.disconnect();
    isConnected = false;
}

export { connectToDatabase, disconnectDatabase };
