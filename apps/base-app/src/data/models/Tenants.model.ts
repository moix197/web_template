// models/tenant.ts
import { Schema, model, models, Types, type Model } from "mongoose";
import {
    LifecycleStatus,
    LifecycleStatusValues,
    isValidIanaTimezone,
} from "@moix197/helpers";
import { SUPPORTED_LOCALES } from "@moix197/i18n/supportedLocales";
import {
    industryRegistry,
    LEGACY_INDUSTRY_KEYS,
    type IndustryKey,
    type LegacyIndustryKey,
} from "../../industries/registry";

/** Full registry keys plus legacy stored values: a deployment subset must never narrow it. */
export type Industry = IndustryKey | LegacyIndustryKey;
export type TenantStatus = LifecycleStatus;

export interface TenantDoc {
    _id: Types.ObjectId;
    name: string;
    slug: string; // unique url-safe id, e.g. "studio-azul"
    isSystem: boolean;
    industry: Industry;
    configVersion: string; // e.g. "1.0.0"
    plan: string; // e.g. "starter" | "pro"
    status: TenantStatus; // active/inactive/paused
    allowedRoles?: string[]; // optional per-tenant role set/override
    branding?: {
        logoUrl?: string;
        primaryColor?: string;
    };
    features?: string[]; // feature flags
    language?: string; // outbound email/notification language ("en" | "es")
    timezone?: string; // IANA timezone string (e.g. "America/New_York")
    createdByUser?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const TenantSchema = new Schema<TenantDoc>(
    {
        name: { type: String, required: true, trim: true },
        slug: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
            match: [
                /^[a-z0-9-]+$/,
                "Slug must be URL-safe (a-z, 0-9, hyphen).",
            ],
        },
        isSystem: {
            type: Boolean,
            default: false,
        },
        industry: {
            type: String,
            required: true,
            enum: [...industryRegistry.keys, ...LEGACY_INDUSTRY_KEYS],
            // Locked after creation: no switching into a billing-off industry to escape payment.
            immutable: true,
        },
        configVersion: { type: String, default: undefined },
        plan: { type: String, default: "starter" },
        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
        },
        allowedRoles: { type: [String], default: undefined },
        branding: {
            logoUrl: { type: String },
            primaryColor: { type: String },
        },
        features: { type: [String], default: [] },
        language: { type: String, enum: [...SUPPORTED_LOCALES] },
        timezone: {
            type: String,
            validate: {
                validator: (v: string) => !v || isValidIanaTimezone(v),
                message: (props: { value: string }) =>
                    `"${props.value}" is not a valid IANA timezone`,
            },
        },
        createdByUser: { type: Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

TenantSchema.index({ slug: 1 }, { unique: true });
// At most one system tenant: makes the first-boot bootstrap race-safe
TenantSchema.index({ isSystem: 1 }, { unique: true, partialFilterExpression: { isSystem: true } });
TenantSchema.index({ status: 1, industry: 1 });
TenantSchema.index({ plan: 1, status: 1 });

const Tenant: Model<TenantDoc> =
    models.Tenant || model<TenantDoc>("Tenant", TenantSchema);

export default Tenant;
