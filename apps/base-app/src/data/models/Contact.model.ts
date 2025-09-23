// models/Contact.model.ts
import mongoose from "mongoose";
const { Schema, model, models, Types } = mongoose;

const EmailSchema = new Schema(
    {
        address: { type: String, trim: true },
        primary: { type: Boolean, default: false },
        verified: { type: Boolean, default: false },
    },
    { _id: false }
);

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
    { _id: false }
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
    { _id: false }
);

const contactSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },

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
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

// Search indexes
contactSchema.index({ tenantId: 1, roles: 1, isActive: 1 });
contactSchema.index({ tenantId: 1, displayName: 1 });
contactSchema.index({ tenantId: 1, "emails.address": 1 });
contactSchema.index({ tenantId: 1, "phones.number": 1 });

// Optional full-text for quick search
contactSchema.index({
    displayName: "text",
    "emails.address": "text",
    "phones.number": "text",
});

const Contact = models.Contact || model("Contact", contactSchema);
export default Contact;
