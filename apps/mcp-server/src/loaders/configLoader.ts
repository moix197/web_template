import Module from "module";
import { resolve } from "path";
import { cacheManager } from "../cache/cacheManager.js";
import { sanitize } from "../utils/sanitize.js";

// Resolved path to the base-app configs file
// __dirname = apps/mcp-server/src/loaders → go up 4 levels to repo root
const CONFIGS_PATH = resolve(__dirname, "../../../base-app/src/data/config/configs");

let stubsRegistered = false;

/** `Module._load` is internal Node API, absent from @types/node. */
type ModuleWithLoad = typeof Module & {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};

function hasLoad(m: typeof Module): m is ModuleWithLoad {
    return "_load" in m && typeof m._load === "function";
}

/**
 * Patch Module._load to intercept @react-icons imports before any config files are loaded.
 * React icon components are stored as `icon` values in configs; we replace them with () => null
 * so the configs remain serializable without needing a React environment.
 */
function ensureReactIconStubs(): void {
    if (stubsRegistered) return;
    stubsRegistered = true;

    if (!hasLoad(Module)) return;
    const _Module = Module;
    const originalLoad: (request: string, parent: unknown, isMain: boolean) => unknown =
        _Module._load.bind(_Module);

    _Module._load = function (request: string, parent: unknown, isMain: boolean): unknown {
        if (request.startsWith("@react-icons/")) {
            // Return a Proxy so any named import resolves to () => null
            return new Proxy(
                { default: () => null },
                { get: () => () => null }
            );
        }
        return originalLoad(request, parent, isMain);
    };
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const _require = require as NodeRequire;

export async function getConfigs(): Promise<Record<string, unknown>> {
    const cached = cacheManager.get<Record<string, unknown>>("configs");
    if (cached) return cached;

    ensureReactIconStubs();

    const { basicConfigs } = _require(CONFIGS_PATH) as { basicConfigs: unknown };
    const sanitized = sanitize(basicConfigs) as Record<string, unknown>;
    cacheManager.set("configs", sanitized);
    return sanitized;
}

/** Whether a category comes from the app's own industries (packages/product/settings.ts), not from core. */
export function isProductCategory(category: string): boolean {
    ensureReactIconStubs();
    const { settings } = _require("@moix197/product") as { settings: { industries?: readonly { categories: object }[] } };
    return (settings.industries ?? []).some(({ categories }) => Object.hasOwn(categories, category));
}

export async function getConfigByIndustry(industry: string): Promise<unknown> {
    ensureReactIconStubs();

    const { getConfigByCategory } = _require(CONFIGS_PATH) as {
        getConfigByCategory: (industry: string) => unknown;
    };
    const result = getConfigByCategory(industry);
    return sanitize(result);
}
