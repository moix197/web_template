import { Schema, model, models, Types } from "mongoose";

// Subscription (recurring only)
const subscriptionSchema = new Schema(
	{
		tenantId: {
			type: Types.ObjectId,
			ref: "Tenant",
			required: true,
			index: true,
		},

		// what’s being billed (polymorphic target)
		parentModel: {
			type: String,
			required: true,
			enum: ["tenants", "books", "weddings", "gymMemberships" /*...*/],
		},

		parent_id: {
			type: Types.ObjectId,
			required: true,
			refPath: "parentModel",
			index: true,
		},

		// plan snapshot
		planId: { type: Types.ObjectId, ref: "Plan", required: true, index: true },
		price: { type: Number, required: true, default: 0 }, // copy from plan at subscribe time
		currency: {
			type: String,
			default: "usd",
			enum: ["usd", "eur", "gbp", "ars"],
		},
		interval: {
			type: String,
			enum: ["day", "week", "month", "year", "unlimited"],
			default: "unlimited",
			required: true,
		},
		intervalCount: { type: Number, default: 1 },

		// payer & state
		billingAccountUserId: {
			type: Types.ObjectId,
			ref: "User",
			required: true,
			index: true,
		},
		status: {
			type: String,
			enum: ["active", "paused", "canceled"],
			default: "active",
			index: true,
		},
		startAt: { type: Date, default: Date.now },
		cancelAt: { type: Date, default: null },
		currentPeriodStart: { type: Date },
		currentPeriodEnd: { type: Date },
	},
	{ timestamps: true }
);

subscriptionSchema.index(
	{ tenantId: 1, parentModel: 1, parent_id: 1 },
	{ unique: true }
);
const Subscription =
	models.Subscription || model("Subscription", subscriptionSchema);

export default Subscription;
