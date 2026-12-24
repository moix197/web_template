import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Workspace } from "./people";

const FILE = path.join(import.meta.dirname, "../.output/platform.json");

/** What `tests/platform.setup.ts` prepared once for all tests: the owner of the platform sells plans through PayPal. */
export interface Platform {
    /** Where the owner of the platform works. */
    workspace: Workspace;
    merchantAccountId: string;
    /** Monthly plans of the platform, cheapest first. */
    basic: PlatformPlan;
    pro: PlatformPlan;
    /** Session of the owner of the platform, for `newVisitor({ storageState })`. */
    session: string;
}

export interface PlatformPlan {
    id: string;
    name: string;
    price: number;
}

export const SESSION_FILE = path.join(import.meta.dirname, "../.output/system-owner.json");
export const savePlatform = (platform: Platform) => writeFileSync(FILE, JSON.stringify(platform));
export const readPlatform = () => JSON.parse(readFileSync(FILE, "utf8")) as Platform;
