/**
 * Credential encryption keys resolve through `getPaymentEncryptionKeys()`:
 * an explicit pair always wins (existing ciphertexts stay decryptable), a
 * fully unset pair is derived from APP_SECRET, and a half-set pair throws
 * exactly as before (never mixed with a derived half). The real Mongoose
 * middleware runs; the collection driver calls are stubbed (no DB).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import mongoose, { type Model } from "mongoose";
import { isEncrypted, isRecord } from "@moix197/helpers";
import MerchantAccount from "@/data/models/MerchantAccounts.model";
import EmailIntegration from "@/data/models/EmailIntegration.model";

const V = "0123456789abcdef0123456789abcdef";
// Fixed by the plan: encrypted with key "legacy-master-key", salt "legacy-salt".
const LEGACY_TENANT = "64b000000000000000000001";
const LEGACY_CIPHERTEXT =
    "000102030405060708090a0b:f6406e8422088195aee8faa8d5e46b0a:88975e88c82031310427689baab9846941c3683193";
const DOC_ID = new mongoose.Types.ObjectId();

const models: Array<[string, Model<unknown>]> = [
    ["merchantAccounts", MerchantAccount],
    ["emailIntegrations", EmailIntegration],
];

function stubPaymentEnv(env: { key?: string; salt?: string; appSecret?: string }) {
    vi.stubEnv("PAYMENT_ENCRYPTION_KEY", env.key ?? "");
    vi.stubEnv("PAYMENT_ENCRYPTION_SALT", env.salt ?? "");
    vi.stubEnv("APP_SECRET", env.appSecret ?? "");
}

/** The stored row `findOne` returns; the model's post-find hook decrypts it. */
async function readStoredCredentials(model: Model<unknown>, tenantId: string, credentials: string) {
    vi.spyOn(model.collection, "findOne").mockResolvedValue({ _id: DOC_ID, tenantId, credentials });
    const doc: unknown = await model.findOne({ _id: DOC_ID }).lean();
    return isRecord(doc) ? doc.credentials : undefined;
}

/** Runs an update through the pre hooks; returns the driver's update doc (or the hook error). */
async function writeCredentials(model: Model<unknown>, update: Record<string, unknown>) {
    const driverUpdate = vi.spyOn(model.collection, "updateOne").mockResolvedValue({
        acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null,
    });
    const error: unknown = await model.updateOne({ _id: DOC_ID }, update).exec().then(() => undefined, (e: unknown) => e);
    const sent: unknown = driverUpdate.mock.calls[0]?.[1];
    return { driverUpdate, error, sent: isRecord(sent) ? sent : undefined };
}

function encryptedField(sent: Record<string, unknown> | undefined, operator: "$set" | "$setOnInsert") {
    const fields = sent?.[operator];
    return isRecord(fields) ? fields.credentials : undefined;
}

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe.each(models)("%s: legacy ciphertext (Invariant)", (_name, model) => {
    it("an explicit pair still decrypts the legacy fixture when APP_SECRET is also set", async () => {
        stubPaymentEnv({ key: "legacy-master-key", salt: "legacy-salt", appSecret: V });
        expect(await readStoredCredentials(model, LEGACY_TENANT, LEGACY_CIPHERTEXT)).toEqual({ accessToken: "tok" });
    });

    it("a derived pair does not decrypt the legacy fixture (fails soft to {})", async () => {
        stubPaymentEnv({ appSecret: V });
        expect(await readStoredCredentials(model, LEGACY_TENANT, LEGACY_CIPHERTEXT)).toEqual({});
    });
});

describe.each(models)("%s: only APP_SECRET set", (_name, model) => {
    const tenantId = new mongoose.Types.ObjectId();

    it("encrypts via mongooseCredentialHooks ($setOnInsert) and the model decrypts it back", async () => {
        stubPaymentEnv({ appSecret: V });
        const { error, sent } = await writeCredentials(model, {
            $setOnInsert: { tenantId, credentials: { accessToken: "tok" } },
        });
        expect(error).toBeUndefined();
        const stored = encryptedField(sent, "$setOnInsert");
        expect(isEncrypted(stored)).toBe(true);
        expect(String(stored)).not.toContain("tok\"");

        expect(await readStoredCredentials(model, tenantId.toString(), String(stored))).toEqual({ accessToken: "tok" });
    });

    it("encrypts a $set update and the model decrypts it back", async () => {
        stubPaymentEnv({ appSecret: V });
        const { sent } = await writeCredentials(model, { $set: { tenantId, credentials: { accessToken: "tok" } } });
        const stored = encryptedField(sent, "$set");
        expect(isEncrypted(stored)).toBe(true);
        expect(await readStoredCredentials(model, tenantId.toString(), String(stored))).toEqual({ accessToken: "tok" });
    });
});

describe.each(models)("%s: half-set or missing pair throws as today", (_name, model) => {
    const tenantId = new mongoose.Types.ObjectId();

    it.each([
        ["key only, APP_SECRET set", { key: "k", appSecret: V }],
        ["salt only, APP_SECRET set", { salt: "s", appSecret: V }],
        ["key only", { key: "k" }],
        ["salt only", { salt: "s" }],
        ["nothing set", {}],
        ["unusable APP_SECRET", { appSecret: "a".repeat(64) }],
    ])("%s", async (_case, env) => {
        stubPaymentEnv(env);
        for (const operator of ["$set", "$setOnInsert"] as const) {
            const { error, driverUpdate } = await writeCredentials(model, {
                [operator]: { tenantId, credentials: { accessToken: "tok" } },
            });
            expect(String(error)).toContain("Missing encryption keys");
            expect(driverUpdate).not.toHaveBeenCalled();
            vi.mocked(model.collection.updateOne).mockRestore();
        }
    });
});
