/**
 * The MerchantAccounts / EmailIntegration update hooks encrypt credentials
 * whatever shape the update takes. The real Mongoose middleware runs (no DB:
 * the collection refuses to buffer, so exec fails AFTER the pre hooks), and
 * the update document is inspected afterwards.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import mongoose, { type Model } from "mongoose";
import { decryptCredentials, encryptCredentials, isEncrypted, isRecord } from "@moix197/helpers";
import MerchantAccount from "@/data/models/MerchantAccounts.model";
import EmailIntegration from "@/data/models/EmailIntegration.model";

const KEY = "k".repeat(64);
const SALT = "s".repeat(32);
const TENANT = new mongoose.Types.ObjectId();
const DOC_ID = new mongoose.Types.ObjectId();

const models: Array<[string, Model<unknown>]> = [
    ["merchantAccounts", MerchantAccount],
    ["emailIntegrations", EmailIntegration],
];

/** Runs the update's pre hooks and returns the update document they produced. */
async function runUpdateHooks(model: Model<unknown>, update: Record<string, unknown>) {
    const query = model.updateOne({ _id: DOC_ID }, update);
    await query.exec().catch(() => undefined);
    return query.getUpdate() as { $set?: Record<string, unknown> } & Record<string, unknown>;
}

/** The stored document the dotted-path hooks read (`findOne(...).select(...)`). */
function stubStoredDoc(model: Model<unknown>, credentials: unknown) {
    const query = model.findOne();
    vi.spyOn(query, "exec").mockResolvedValue(model.hydrate({ _id: DOC_ID, tenantId: TENANT, credentials }));
    vi.spyOn(model, "findOne").mockReturnValue(query);
}

const decrypt = (value: unknown) => decryptCredentials(String(value), KEY, SALT, TENANT.toString());

beforeEach(() => {
    vi.stubEnv("PAYMENT_ENCRYPTION_KEY", KEY);
    vi.stubEnv("PAYMENT_ENCRYPTION_SALT", SALT);
    // Untyped driver option: fail fast instead of buffering until a connection.
    for (const [, model] of models) {
        const opts: unknown = Reflect.get(model.collection, "opts");
        if (isRecord(opts)) opts.bufferCommands = false;
    }
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe.each(models)("%s credential encryption on update", (_name, model) => {
    it("encrypts a top-level (operator-less) credentials object", async () => {
        stubStoredDoc(model, {}); // tenantId for the key comes from the stored document
        const update = await runUpdateHooks(model, { credentials: { secret: "plain" } });

        expect(update).not.toHaveProperty("credentials");
        expect(isEncrypted(update.$set?.credentials)).toBe(true);
        expect(decrypt(update.$set?.credentials)).toEqual({ secret: "plain" });
    });

    it("encrypts credentials in $set", async () => {
        const update = await runUpdateHooks(model, { $set: { tenantId: TENANT, credentials: { secret: "plain" } } });

        expect(decrypt(update.$set?.credentials)).toEqual({ secret: "plain" });
    });

    it.each([
        ["$set", (v: string) => ({ $set: { "credentials.secret": v } })],
        ["top-level", (v: string) => ({ "credentials.secret": v })],
    ])("merges and re-encrypts a dotted %s credential key", async (_shape, build) => {
        const stored = encryptCredentials({ other: "kept", secret: "old" }, KEY, SALT, TENANT.toString());
        stubStoredDoc(model, stored);

        const update = await runUpdateHooks(model, build("new"));

        expect(Object.keys(update.$set ?? {}).filter((k) => k.startsWith("credentials."))).toEqual([]);
        expect(update).not.toHaveProperty("credentials.secret");
        expect(decrypt(update.$set?.credentials)).toEqual({ other: "kept", secret: "new" });
    });

    it("does not encrypt already-encrypted credentials twice", async () => {
        const encrypted = encryptCredentials({ secret: "plain" }, KEY, SALT, TENANT.toString());

        const update = await runUpdateHooks(model, { tenantId: TENANT, credentials: encrypted });

        expect(update.$set?.credentials).toBe(encrypted);
    });
});
