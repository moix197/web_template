// models/Counter.model.ts
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const CounterSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true, index: true },
        category: { type: String, required: true },
        seq: { type: Number, required: true, default: 0 },
    },
    { timestamps: true }
);

// One counter doc per {tenantId, category}
CounterSchema.index({ tenantId: 1, category: 1 }, { unique: true });

const Counter: Model<InferSchemaType<typeof CounterSchema>> =
    models.Counter || model("Counter", CounterSchema);

export default Counter;
