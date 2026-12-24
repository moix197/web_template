import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";
import { PaymentStatusValues } from "@moix197/helpers";
import { paymentParents } from "../../lib/productPayments";

const paymentSchema = new mongoose.Schema(
	{
		tenantId: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Tenant",
			required: true,
			index: true,
		},
		package_id: {
			type: mongoose.Schema.Types.ObjectId,
			ref: "Package", // Assuming this references a 'Package' model
			default: null,
		},
		parentModel: {
			type: String,
			required: true,
			// optional: restrict to allowed model names (keeps it safe)
			enum: ["books", "weddings", "gymMemberships", ...paymentParents.records],
		},
		parent_id: {
			type: mongoose.Schema.Types.ObjectId,
			required: true,
			refPath: "parentModel",
			index: true,
		},
		totalAmount: {
			type: Number,
			default: 0,
		},
		parts: {
			type: Number,
			default: 1,
		},
		status: {
			type: String,
			enum: PaymentStatusValues,
			required: true,
			default: "unpaid",
		},
		discount: {
			type: Number,
			default: 0,
		},
		notes: {
			type: String,
			default: "",
		},
		transactions: [
			{
				type: mongoose.Schema.Types.ObjectId, // Reference to Transaction schema
				ref: "Transaction", // Referring to the 'Transaction' model
			},
		],
		default: [],
	},
	{ timestamps: true }
);

paymentSchema.index(
	{ tenantId: 1, parentModel: 1, parent_id: 1 },
	{ unique: true }
);
paymentSchema.index({ tenantId: 1, status: 1 });

const PaymentModel: Model<InferSchemaType<typeof paymentSchema>> =
    mongoose.models.Payment || mongoose.model("Payment", paymentSchema);

export default PaymentModel;
