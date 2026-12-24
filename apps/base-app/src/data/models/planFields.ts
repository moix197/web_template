/** The lists the product adds to plans (`planFields` in `packages/product/server.ts`). Server-only. */
import type { Schema, SchemaDefinition } from "mongoose";
import { serverSettings } from "@moix197/product/server";
import { planListNames } from "../../lib/productExtras";

const refuse = (problem: string): never => {
    throw new Error(`packages/product/server.ts, planFields: ${problem}`);
};

type PlanSchema = Pick<Schema, "path" | "pathType"> & { add(fields: SchemaDefinition): unknown };

/** Adds them, and refuses one without its section in `settings.ts`, one that is missing, or one core uses. */
export function addPlanFields(schema: PlanSchema, fields: Readonly<Record<string, unknown>> = serverSettings.planFields ?? {}, lists: readonly string[] = planListNames()): void {
    const unknown = Object.keys(fields).find((name) => !lists.includes(name));
    if (unknown !== undefined) refuse(`"${unknown}" is not in planLists of settings.ts`);
    for (const name of lists) {
        if (!Object.hasOwn(fields, name)) refuse(`"${name}" is missing, so it would not be saved`);
        if (!Array.isArray(fields[name])) refuse(`"${name}" must be a list`);
        if (schema.pathType(name) !== "adhocOrUndefined") refuse(`core's plans already have "${name}"`);
    }
    schema.add(fields as SchemaDefinition);
}
