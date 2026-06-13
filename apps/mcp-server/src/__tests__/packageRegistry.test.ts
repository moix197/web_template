import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync, readFileSync } from "fs";
import { resolve } from "path";
import { PACKAGE_REGISTRY } from "../loaders/packageRegistry.js";

// ---------------------------------------------------------------------------
// Registry guard tests — protect packageRegistry.ts against silent drift.
//
// The MCP server's package introspection is a HAND-MAINTAINED snapshot. These
// guards ensure it stays in sync with the on-disk monorepo layout:
//   (1) every registered entry's barrelPath resolves on disk;
//   (2) every packages/<dir> with a root index.ts barrel is registered OR
//       explicitly excluded (a new unlisted package MUST fail — drift signal);
//   (3) the EXCLUDE allowlist itself is sane (no overlap with registry, every
//       entry resolves to a real dir — catches stale entries like cubone_explorer).
// ---------------------------------------------------------------------------

// packages/ root, resolved the same way packageRegistry.ts resolves it
// (this file lives at apps/mcp-server/src/__tests__/, four levels under repo root).
const PACKAGES_ROOT = resolve(__dirname, "../../../../packages");

/**
 * Intentional-omission allowlist: packages/ dirs that have NO root index.ts
 * barrel (loader's barrel() convention) and are deliberately NOT registered.
 * A package appearing here must (a) exist on disk and (b) not be registered.
 * Pruned: `cubone_explorer` — phantom, never existed under packages/.
 */
const EXCLUDE = new Set<string>(["rate-limit", "test-utils"]);

/** Directory names under packages/ that contain a root index.ts barrel. */
function dirsWithRootBarrel(): string[] {
    return readdirSync(PACKAGES_ROOT)
        .filter((name) => {
            const dir = resolve(PACKAGES_ROOT, name);
            return statSync(dir).isDirectory() && existsSync(resolve(dir, "index.ts"));
        });
}

/** All directory names directly under packages/. */
function allPackageDirs(): string[] {
    return readdirSync(PACKAGES_ROOT).filter((name) =>
        statSync(resolve(PACKAGES_ROOT, name)).isDirectory()
    );
}

describe("PACKAGE_REGISTRY — barrel resolution", () => {
    it("every registered entry's barrelPath resolves on disk", () => {
        const broken = PACKAGE_REGISTRY.filter((e) => !existsSync(e.barrelPath));
        expect(
            broken.map((e) => `${e.shortName} -> ${e.barrelPath}`)
        ).toEqual([]);
    });

    it("every registered barrelPath is a root index.ts (loader's barrel convention)", () => {
        const offenders = PACKAGE_REGISTRY.filter(
            (e) => e.barrelPath !== resolve(PACKAGES_ROOT, e.shortName, "index.ts")
        );
        expect(offenders.map((e) => e.shortName)).toEqual([]);
    });
});

describe("PACKAGE_REGISTRY — npm name fidelity", () => {
    it("every entry's name matches packages/<shortName>/package.json name (no drift)", () => {
        const mismatches = PACKAGE_REGISTRY.flatMap((e) => {
            const pkgJsonPath = resolve(PACKAGES_ROOT, e.shortName, "package.json");
            const onDiskName = JSON.parse(readFileSync(pkgJsonPath, "utf8")).name;
            return e.name === onDiskName
                ? []
                : [`${e.shortName}: registry "${e.name}" !== package.json "${onDiskName}"`];
        });
        expect(mismatches).toEqual([]);
    });
});

describe("PACKAGE_REGISTRY — completeness vs on-disk layout", () => {
    it("every packages/<dir> with a root index.ts is registered OR excluded", () => {
        const registered = new Set(PACKAGE_REGISTRY.map((e) => e.shortName));
        const unaccounted = dirsWithRootBarrel().filter(
            (dir) => !registered.has(dir) && !EXCLUDE.has(dir)
        );
        // A NEW unlisted package with a root barrel MUST fail here (drift signal).
        expect(unaccounted).toEqual([]);
    });
});

describe("EXCLUDE allowlist — sanity", () => {
    it("no EXCLUDE entry is also registered", () => {
        const registered = new Set(PACKAGE_REGISTRY.map((e) => e.shortName));
        const overlap = [...EXCLUDE].filter((dir) => registered.has(dir));
        expect(overlap).toEqual([]);
    });

    it("every EXCLUDE entry resolves to a real packages/<dir> (catches stale allowlist)", () => {
        const onDisk = new Set(allPackageDirs());
        const phantom = [...EXCLUDE].filter((dir) => !onDisk.has(dir));
        expect(phantom).toEqual([]);
    });

    it("no EXCLUDE entry has a root index.ts barrel (would mean it should be registered)", () => {
        const withBarrel = [...EXCLUDE].filter((dir) =>
            existsSync(resolve(PACKAGES_ROOT, dir, "index.ts"))
        );
        expect(withBarrel).toEqual([]);
    });
});
