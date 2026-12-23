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
import merchantAccountConfig from "@/data/config/merchantAccount";
import { isPublicHttpError } from "@moix197/next-server";
import { listWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";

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

/**
 * The stored row, stubbed at the driver so the model's own find hooks (which decrypt) run too.
 * Honours the projection: a field the hook doesn't ask for is missing, as in MongoDB.
 */
function stubStoredRow(model: Model<unknown>, row: Record<string, unknown>) {
    vi.spyOn(model.collection, "findOne").mockImplementation(async (_filter?: unknown, options?: unknown) => {
        const projection = isRecord(options) && isRecord(options.projection) ? options.projection : undefined;
        const fields = Object.entries(row).filter(([key]) => !projection || projection[key]);
        return { _id: DOC_ID, ...Object.fromEntries(fields) };
    });
}

function stubStoredDoc(model: Model<unknown>, credentials: unknown) {
    stubStoredRow(model, { tenantId: TENANT, credentials });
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

    it("encrypts $setOnInsert credentials with the inserted row's tenant", async () => {
        const update = await runUpdateHooks(model, {
            $setOnInsert: { tenantId: TENANT, credentials: { secret: "plain" } },
        });

        const onInsert = update.$setOnInsert as Record<string, unknown>;
        expect(isEncrypted(onInsert.credentials)).toBe(true);
        expect(decrypt(onInsert.credentials)).toEqual({ secret: "plain" });
    });

    it("takes the $setOnInsert tenant from the filter when the update has none", async () => {
        const query = model.updateOne({ _id: DOC_ID, tenantId: TENANT }, { $setOnInsert: { credentials: { secret: "plain" } } });
        await query.exec().catch(() => undefined);
        const onInsert = (query.getUpdate() as Record<string, unknown>).$setOnInsert as Record<string, unknown>;

        expect(decrypt(onInsert.credentials)).toEqual({ secret: "plain" });
    });

    // Mongoose 9 refuses pipeline updates unless the query opts in, before any hook runs.
    it("refuses a default pipeline update when the query is built", () => {
        expect(() => model.updateOne({ _id: DOC_ID }, [{ $set: { status: "connected" } }])).toThrow(/updatePipeline/);
    });

    it.each([
        ["$set of credentials", [{ $set: { credentials: { secret: "plain" } } }]],
        ["dotted credential key", [{ $set: { "credentials.secret": "plain" } }]],
        ["expression reading credentials", [{ $set: { copy: "$credentials" } }]],
    ])("refuses an opted-in pipeline update touching credentials (%s)", async (_shape, pipeline) => {
        const query = model.updateOne({ _id: DOC_ID }, pipeline, { updatePipeline: true });
        const error = await query.exec().catch((e: unknown) => e);

        expect(String(error)).toContain("Pipeline updates cannot write credentials");
    });

    it("lets an opted-in pipeline update without credentials through to the driver", async () => {
        const query = model.updateOne({ _id: DOC_ID }, [{ $set: { status: "connected" } }], { updatePipeline: true });
        const error = await query.exec().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect(String(error)).not.toContain("credentials");
    });

    it("rejects the update with the original message when no encryption keys are set", async () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "");
        vi.stubEnv("APP_SECRET", "");

        const query = model.updateOne({ _id: DOC_ID }, { $set: { tenantId: TENANT, credentials: { secret: "plain" } } });
        const error = await query.exec().catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect(error).toHaveProperty("message", "Missing encryption keys in environment variables");
    });

    it("does not encrypt already-encrypted credentials twice", async () => {
        const encrypted = encryptCredentials({ secret: "plain" }, KEY, SALT, TENANT.toString());

        const update = await runUpdateHooks(model, { tenantId: TENANT, credentials: encrypted });

        expect(update.$set?.credentials).toBe(encrypted);
    });
});

describe.each(models)("%s credential encryption with only APP_SECRET set", (_name, model) => {
    // Derived pair for APP_SECRET V (KAT, packages/helpers appSecrets.test.ts).
    const DERIVED_KEY = "49bb6f366f9a537fac3e3e23602d788a784d9127c15c3f5bdae20b833a737fc4";
    const DERIVED_SALT = "f03e630cc3d2f4378da06cf27db65c8f196bdea1ae05134cdd5e3e69ee602ee7";

    it("encrypts an update under the derived pair", async () => {
        vi.stubEnv("PAYMENT_ENCRYPTION_KEY", "");
        vi.stubEnv("PAYMENT_ENCRYPTION_SALT", "");
        vi.stubEnv("APP_SECRET", "0123456789abcdef0123456789abcdef");

        const update = await runUpdateHooks(model, { $set: { tenantId: TENANT, credentials: { secret: "plain" } } });

        expect(isEncrypted(update.$set?.credentials)).toBe(true);
        expect(decryptCredentials(String(update.$set?.credentials), DERIVED_KEY, DERIVED_SALT, TENANT.toString()))
            .toEqual({ secret: "plain" });
    });
});

describe.each(models)("%s credentials stored under another key", (_name, model) => {
    // Regression: the merge started from {} and overwrote the ciphertext, so
    // typing one credential lost the others for good.
    it("rejects a single-credential update instead of dropping the others", async () => {
        const stored = encryptCredentials({ a: "1", b: "2" }, "x".repeat(64), SALT, TENANT.toString());
        stubStoredDoc(model, stored);

        const query = model.updateOne({ _id: DOC_ID }, { $set: { "credentials.a": "new" } });

        const error: unknown = await query.exec().catch((e: unknown) => e);
        expect(error).toMatchObject({
            translationKey: expect.stringMatching(/^errors\.\w+CredentialsUnreadable$/),
            statusCode: 409,
        });
        // Branded: mongoose may hold a model from another server bundle, whose error classes fail `instanceof`.
        expect(isPublicHttpError(error)).toBe(true);
    });

    it("still lets the whole credentials object be replaced (connecting again)", async () => {
        stubStoredDoc(model, encryptCredentials({ a: "1", b: "2" }, "x".repeat(64), SALT, TENANT.toString()));

        const update = await runUpdateHooks(model, { $set: { credentials: { a: "new" } } });

        expect(decrypt(update.$set?.credentials)).toEqual({ a: "new" });
    });

    it("looks the stored row up with cast ids, as the driver needs them", async () => {
        stubStoredDoc(model, encryptCredentials({ a: "1" }, KEY, SALT, TENANT.toString()));

        await model
            .updateOne({ _id: DOC_ID.toString(), tenantId: TENANT.toString() }, { $set: { "credentials.a": "new" } })
            .exec()
            .catch(() => undefined);

        expect(model.collection.findOne).toHaveBeenCalledWith({ _id: DOC_ID, tenantId: TENANT }, expect.anything());
    });
});

describe("a merchant account stored under another key", () => {
    const CREDENTIAL_KEYS = {
        mercadopago: ["mp_user_id", "mp_access_token", "mp_webhook_secret"],
        paypal: ["pp_client_id", "pp_client_secret", "pp_merchant_id"],
    };
    const formKeys = listWriteOnlyFields(merchantAccountConfig).flatMap((field) => field.subFields.map((sub) => sub.name));

    function stubAccount(provider: string) {
        const credentials = encryptCredentials({ old: "1" }, "x".repeat(64), SALT, TENANT.toString());
        stubStoredRow(MerchantAccount as Model<unknown>, { tenantId: TENANT, provider, credentials });
    }
    const typed = (keys: string[]) => Object.fromEntries(keys.map((key) => [`credentials.${key}`, `new-${key}`]));

    it("covers every credential the form offers", () => {
        expect([...formKeys].sort()).toEqual(Object.values(CREDENTIAL_KEYS).flat().sort());
    });

    // Deleting and re-adding the account would orphan the subscriptions that name its id.
    it.each(Object.entries(CREDENTIAL_KEYS))("is repaired in place by typing every %s credential", async (provider, keys) => {
        stubAccount(provider);
        const update = await runUpdateHooks(MerchantAccount, { $set: typed(keys) });
        expect(decrypt(update.$set?.credentials)).toEqual(Object.fromEntries(keys.map((key) => [key, `new-${key}`])));
    });

    it.each(Object.entries(CREDENTIAL_KEYS))("still refuses when one %s credential is missing", async (provider, keys) => {
        stubAccount(provider);
        await expect(MerchantAccount.updateOne({ _id: DOC_ID }, { $set: typed(keys.slice(1)) }).exec()).rejects.toMatchObject({
            translationKey: "errors.merchantCredentialsUnreadable",
        });
    });
});
