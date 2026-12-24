/**
 * PwaLoginSessions — ephemeral rendezvous docs for the PWA OAuth bridge.
 *
 * Lifecycle: "pending" (created by the installed app) → "accepted" (the user
 * confirmed in the system browser with the pairing code) → "revoked" (result
 * consumed once by the holder of the poll secret, or too many wrong codes).
 * Every transition is one atomic `findOneAndUpdateInDb` on the expected
 * status, so a revoked / expired / consumed doc never transitions again.
 * MongoDB TTL drops docs at `expiresAt` (created + 300 s).
 *
 * At rest nothing is redeemable on its own:
 * - `pollSecretHash` / `pairingCodeHash` are SHA-256 hashes;
 * - `sessionClaims` (google) are non-secret profile claims; the session
 *   cookie is minted only at poll time, for the poll-secret holder;
 * - `gmailCredentials` (gmail) are AES-256-GCM encrypted (same keys and
 *   format as `emailIntegrations.credentials`) and wiped on claim.
 *
 * No `tenantId`: this is a pre-auth, user-global primitive, so it is
 * deliberately not a tenant-scoped model (the gmail owner fields are named
 * `gmail*` so the tenant write guard does not treat it as tenant data).
 * Deliberate exception to the infra-model rule; access is by unguessable
 * `loginSessionId` + poll secret and the TTL bounds its life. Documented in
 * packages/db/README.md ("Infra claims and counters").
 */
import mongoose, { Schema, Types, type Model } from "mongoose";

/** Profile claims of the fresh sign-in, used to mint the PWA's own session. */
export interface PwaBridgeSessionClaims {
    userId: string;
    email?: string;
    name?: string;
    image?: string;
    account?: string;
    authTime: number;
}

export interface PwaLoginSessionDoc {
    _id: Types.ObjectId;
    loginSessionId: string;
    provider: string;
    status: string;
    pollSecretHash: string;
    pairingCodeHash: string;
    codeAttempts: number;
    sessionClaims?: PwaBridgeSessionClaims | null;
    /** gmail: who started the connect (must be the one who claims it). */
    gmailUserId?: string;
    gmailTenantId?: string;
    gmailUserTenantId?: string;
    /** gmail: connected address + encrypted tokens captured by the callback. */
    gmailEmail?: string;
    gmailCredentials?: string;
    /** gmail: SHA-256 of the confirm cookie set on the browser that ran the callback. */
    confirmNonceHash?: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const PwaLoginSessionSchema = new Schema<PwaLoginSessionDoc>(
    {
        loginSessionId: { type: String, required: true },
        provider: { type: String, required: true },
        status: { type: String, required: true, default: "pending" },
        pollSecretHash: { type: String, required: true },
        pairingCodeHash: { type: String, default: "" },
        codeAttempts: { type: Number, default: 0 },
        sessionClaims: { type: Schema.Types.Mixed, default: null },
        gmailUserId: { type: String },
        gmailTenantId: { type: String },
        gmailUserTenantId: { type: String },
        gmailEmail: { type: String },
        gmailCredentials: { type: String },
        confirmNonceHash: { type: String },
        expiresAt: { type: Date, required: true },
    },
    { timestamps: true },
);

// Hard dedup guard — loginSessionId must be unique across all docs
PwaLoginSessionSchema.index({ loginSessionId: 1 }, { unique: true });

// TTL index: MongoDB drops the doc when `expiresAt` is reached
// (expiresAt = now + 300 s at creation). Unclaimed tokens go with it.
PwaLoginSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const PwaLoginSessionModel: Model<PwaLoginSessionDoc> =
    mongoose.models.PwaLoginSession ||
    mongoose.model<PwaLoginSessionDoc>(
        "PwaLoginSession",
        PwaLoginSessionSchema,
    );

export default PwaLoginSessionModel;
