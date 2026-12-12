/**
 * The MerchantAccounts / EmailIntegration `pre("save")` hooks encrypt
 * credentials with the tenant's key, and a hook failure rejects the save with
 * the original message. The real Mongoose middleware runs (no DB: the
 * collection refuses to buffer, so save fails AFTER the pre hooks), and the
 * document is inspected afterwards.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import mongoose, { type Model } from "mongoose";
import { decryptCredentials, isEncrypted, isRecord } from "@moix197/helpers";
import MerchantAccount from "@/data/models/MerchantAccounts.model";
import EmailIntegration from "@/data/models/EmailIntegration.model";

const KEY = "k".repeat(64);
const SALT = "s".repeat(32);
const TENANT = new mongoose.Types.ObjectId();

/** Required fields of each model, so validation passes and the save hook runs. */
const models: Array<[string, Model<unknown>, Record<string, unknown>]> = [
    ["merchantAccounts", MerchantAccount, { provider: "paypal" }],
    ["emailIntegrations", EmailIntegration, { provider: "gmail", email: "owner@example.com" }],
];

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

describe.each(models)("%s credential encryption on save", (_name, model, required) => {
    const makeDoc = (credentials: unknown) => new model({ ...required, tenantId: TENANT, credentials });

    it("encrypts credentials with the tenant key", async () => {
        const doc = makeDoc({ secret: "plain" });
        const error = await doc.save().catch((e: unknown) => e);

        // The save reached the driver (no DB), i.e. no hook rejected it.
        expect(String(error)).not.toContain("encryption");
        const stored: unknown = doc.get("credentials");
        expect(isEncrypted(stored)).toBe(true);
        expect(decryptCredentials(String(stored), KEY, SALT, TENANT.toString())).toEqual({ secret: "plain" });
    });

    it("rejects the save with the original message when no encryption keys are set", async () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "");
        vi.stubEnv("APP_SECRET", "");

        const doc = makeDoc({ secret: "plain" });
        const error = await doc.save().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect(error).toHaveProperty("message", "Missing encryption keys in environment variables");
        expect(doc.get("credentials")).toEqual({ secret: "plain" });
    });
});
