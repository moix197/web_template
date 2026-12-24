import type { IndustryDefinition } from "@moix197/helpers";
import { kiosk, workshop } from "./settings";

const EXAMPLE_KEYS: readonly string[] = ["system", workshop.key, kiosk.key];

/**
 * `system` and the example app's industries, without the others this app
 * registers: for tests that mock the registry and check exact lists.
 */
export function exampleIndustries(list: readonly IndustryDefinition[]): IndustryDefinition[] {
    return list.filter(({ key }) => EXAMPLE_KEYS.includes(key));
}
