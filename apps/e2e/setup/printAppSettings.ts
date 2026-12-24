// Prints what the tests must know of `packages/product/settings.ts` as JSON.
// A program of its own, run with `tsx`: the settings import icons that Node cannot load.
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { settings } from "@moix197/product";
import type { AppTestSettings, DeclaredSettings } from "../support/appSettings";

async function readTestSettings(): Promise<AppTestSettings> {
    const file = path.join(import.meta.dirname, "../tests/product/settings.ts");
    if (!existsSync(file)) return {};
    const loaded = (await import(pathToFileURL(file).href)) as { default: AppTestSettings };
    return loaded.default;
}

const declared: DeclaredSettings = {
    industries: (settings.industries ?? []).map(({ key, visibility, roles, features }) => ({ key, visibility, roles, features })),
    contacts: settings.categoryChanges?.contacts,
    languages: settings.languages,
    tests: await readTestSettings(),
};
process.stdout.write(JSON.stringify(declared));
