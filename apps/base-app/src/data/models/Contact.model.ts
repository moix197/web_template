// models/Contact.model.ts
import mongoose from "mongoose";
import type { HydratedDocument, Types as MongooseTypes, InferSchemaType, Model } from "mongoose";
const { Schema, model, models, Types } = mongoose;
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";
import { LifecycleStatus, LifecycleStatusValues } from "@moix197/helpers";

export type ContactStatus = LifecycleStatus;

const PhoneSchema = new Schema(
    {
        number: { type: String, trim: true },
        type: {
            type: String,
            enum: ["mobile", "work", "home", "other"],
            default: "mobile",
        },
        primary: { type: Boolean, default: false },
    },
    { _id: false },
);

const AddressSchema = new Schema(
    {
        type: {
            type: String,
            enum: ["billing", "shipping", "legal", "other"],
            default: "billing",
        },
        line1: String,
        line2: String,
        city: String,
        region: String,
        postalCode: String,
        country: String,
    },
    { _id: false },
);

const contactSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, index: true, required: true },

        // Individual or Organization
        kind: {
            type: String,
            enum: ["person", "organization"],
            default: "person",
            required: true,
        },
        displayName: { type: String, required: true, trim: true }, // "Acme Films" or "Jane Doe"
        givenName: { type: String, trim: true }, // if person
        familyName: { type: String, trim: true }, // if person
        companyName: { type: String, trim: true }, // if org
        roles: [
            {
                type: String,
                enum: ["customer", "vendor", "lead", "partner"],
                index: true,
            },
        ], // can be both
        userTenantId: { type: Types.ObjectId, ref: "UserTenant", index: true }, // optional link to a login

        email: { type: String, required: true },
        phones: { type: [PhoneSchema], default: [] },
        addresses: { type: [AddressSchema], default: [] },

        // Finance profile
        defaultCurrency: {
            type: String,
            uppercase: true,
            enum: ["USD", "ARS"],
            default: "USD",
        },
        taxId: { type: String, trim: true }, // e.g., VAT/CUIT/CUIL
        // Customer-specific defaults
        customerProfile: {
            billingTerms: {
                type: String,
                enum: [
                    "IMMEDIATE",
                    "NET_7",
                    "NET_15",
                    "NET_30",
                    "NET_45",
                    "NET_60",
                ],
                default: "IMMEDIATE",
            },
            defaultDiscountPct: { type: Number, min: 0, max: 100, default: 0 },
            external: {
                stripeCustomerId: { type: String, trim: true },
                mercadopagoCustomerId: { type: String, trim: true },
                paypalPayerId: { type: String, trim: true },
            },
            blocked: { type: Boolean, default: false },
        },
        // Vendor-specific defaults
        vendorProfile: {
            paymentTerms: {
                type: String,
                enum: [
                    "IMMEDIATE",
                    "NET_7",
                    "NET_15",
                    "NET_30",
                    "NET_45",
                    "NET_60",
                ],
                default: "NET_30",
            },
            external: {
                stripeAccountId: { type: String, trim: true },
                mercadopagoCollectorId: { type: String, trim: true },
                paypalMerchantId: { type: String, trim: true },
            },
            payoutMethod: {
                type: {
                    type: String,
                    enum: ["bank", "paypal", "other"],
                    default: "bank",
                },
                bankName: String,
                accountHolder: String,
                accountNumber: String,
                routingNumber: String,
                iban: String,
                swift: String,
            },
            blocked: { type: Boolean, default: false },
        },

        tags: { type: [String], default: [] },
        notes: { type: String, trim: true },
        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
            index: true,
        },
    },
    { timestamps: true },
);

// Search indexes
contactSchema.index({ tenantId: 1, roles: 1, status: 1 });
contactSchema.index({ tenantId: 1, displayName: 1 });
contactSchema.index({ tenantId: 1, email: 1 });
contactSchema.index({ tenantId: 1, "phones.number": 1 });
contactSchema.index({ tenantId: 1, seqId: 1 });

// Optional full-text for quick search
contactSchema.index({
    displayName: "text",
    email: "text",
    "phones.number": "text",
});

/** Fields the seqId hook reads: `type: Types.ObjectId` (the bson class) defeats mongoose's path inference. */
type ContactSeqIdFields = { tenantId: MongooseTypes.ObjectId; seqId?: number };

// Pre-save hook to generate seqId for new documents
contactSchema.pre<HydratedDocument<ContactSeqIdFields>>("validate", async function () {
    try {
        // Only generate seqId for new documents
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId,
                category: "contacts",
                counterModel: Counter,
            });
        }
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(`Failed to generate seqId for contact: ${errorMessage}`);
    }
});

const Contact: Model<InferSchemaType<typeof contactSchema>> =
    models.Contact || model("Contact", contactSchema);
export default Contact;
