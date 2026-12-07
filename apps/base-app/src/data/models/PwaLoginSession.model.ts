/**
 * PwaLoginSessions — ephemeral rendezvous docs for the PWA OAuth bridge.
 *
 * A doc is created when the PWA requests a bridge session and is consumed
 * (status → "accepted") when OAuth completes in the system browser.
 * MongoDB TTL automatically drops docs after 300 s (5 min), which the
 * client interprets as session expiry (poll returns 404).
 *
 * Security note: `sessionToken` stores the raw NextAuth session token.
 * This is consistent with how NextAuth's own `sessions` collection stores
 * tokens. If the threat model changes (shared MongoDB, compliance
 * requirements), encrypt this field with NEXTAUTH_SECRET before storing.
 *
 * No `tenantId`: this is a pre-auth, user-global primitive (nothing ever
 * knew a tenant for it), so it is deliberately not a tenant-scoped model
 * and its by-_id writes are outside the tenant write guard. This is a
 * deliberate exception to the infra-model rule (RecurringJobRun,
 * ProcessedWebhookEvent, RateLimitBucket use tenantId = SYSTEM_TENANT_ID):
 * access is by unguessable `loginSessionId` and the TTL bounds its life.
 * Documented in packages/db/README.md ("Infra claims and counters").
 */
import mongoose, { Schema, Types } from "mongoose";

export interface PwaLoginSessionDoc {
    _id: Types.ObjectId;
    loginSessionId: string;
    provider: string;
    status: string;
    sessionToken?: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const PwaLoginSessionSchema = new Schema<PwaLoginSessionDoc>(
    {
        loginSessionId: {
            type: String,
            required: true,
        },
        provider: {
            type: String,
            required: true,
        },
        status: {
            type: String,
            required: true,
            default: "pending",
        },
        sessionToken: {
            type: String,
        },
        expiresAt: {
            type: Date,
            required: true,
        },
    },
    { timestamps: true },
);

// Hard dedup guard — loginSessionId must be unique across all docs
PwaLoginSessionSchema.index({ loginSessionId: 1 }, { unique: true });

// TTL index: MongoDB drops the doc 300 s after expiresAt.
// expiresAt is set to `now + 300s` at creation time.
// expireAfterSeconds: 0 means "delete when the date in the field is reached".
PwaLoginSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const PwaLoginSessionModel =
    mongoose.models.PwaLoginSession ||
    mongoose.model<PwaLoginSessionDoc>(
        "PwaLoginSession",
        PwaLoginSessionSchema,
    );

export default PwaLoginSessionModel;
