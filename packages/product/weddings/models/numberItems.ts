import type { Schema } from "mongoose";
import type { ProductModelTools } from "@moix197/helpers";

/** Gives a new item the next number of its category in its workspace. */
export function numberItems<TDoc>(schema: Schema<TDoc>, category: string, label: string, { nextSeqId }: ProductModelTools): void {
    schema.pre("validate", async function () {
        if (!this.isNew || this.get("seqId")) return;
        try {
            this.set("seqId", await nextSeqId(this.get("tenantId"), category));
        } catch (error) {
            throw new Error(`Failed to generate seqId for ${label}: ${error instanceof Error ? error.message : "Unknown error"}`);
        }
    });
}
