/**
 * packageLoader.ts — Public API + orchestration layer.
 *
 * Coordinates packageRegistry + packageExtractor + cacheManager.
 * Contains no AST logic — all extraction delegates to packageExtractor.
 *
 * Cache strategy: composite mtime key covering barrel + all visited sub-module
 * paths. Stored in a dedicated packageFileCache (separate from singleton and
 * model file caches) keyed by `shortName::compositeHash`.
 */

import { statSync } from "fs";
import { PACKAGE_REGISTRY, PackageEntry, ExportGroup, RawExport, FunctionSignature, PropDefinition } from "./packageRegistry.js";
import { extractExports, extractFunctionSignature, extractComponentProps, getProject } from "./packageExtractor.js";
import { cacheManager } from "../cache/cacheManager.js";

// ---------------------------------------------------------------------------
// Packages that intentionally have no barrel — return stub immediately.
// ---------------------------------------------------------------------------

const NO_BARREL_SHORT_NAMES = new Set(["filex_explorer", "text_editor"]);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PackageRegistryEntry {
    name: string;
    shortName: string;
    category: string;
    description: string;
}

export interface ExportSummary {
    name: string;
    kind: string;
    signature?: FunctionSignature;
}

export interface PackageExportsResult {
    package: string;
    exports: ExportSummary[];
    totalExports?: number;  // set when exports are filtered (e.g. first-party only)
    note?: string;
    _meta: {
        sourceType: "ast-parsed" | "static-curated";
        confidence: "high" | "medium" | "low";
        generatedAt: string;
    };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Compute a composite hash from the mtimes of all visited source files.
 * Used as the cache key suffix so the cache invalidates when any sub-module
 * changes, not just the barrel.
 */
function computeCompositeHash(filePaths: string[]): string {
    let hash = 0;
    for (const fp of filePaths) {
        let mtime = 0;
        try { mtime = statSync(fp).mtimeMs; } catch { /* file missing, treat as 0 */ }
        // djb2-style hash over path chars + mtime
        for (let i = 0; i < fp.length; i++) {
            hash = ((hash << 5) - hash + fp.charCodeAt(i)) | 0;
        }
        hash = ((hash << 5) - hash + (mtime % 0x7fffffff)) | 0;
    }
    return (hash >>> 0).toString(36);
}

/**
 * Classify an export's group using the package's exportGroups definitions.
 * Groups are checked in order; the first whose pathContains substring matches
 * wins. The last group (empty pathContains) acts as the fallback.
 */
function classifyGroup(sourceFile: string, exportGroups: ExportGroup[]): string {
    const normalised = sourceFile.replace(/\\/g, "/");
    for (const group of exportGroups) {
        if (group.pathContains && normalised.includes(group.pathContains)) {
            return group.name;
        }
    }
    // Return last group as the fallback (first-party for base-ui)
    return exportGroups[exportGroups.length - 1]?.name ?? "default";
}

function buildExportSummary(raw: RawExport): ExportSummary {
    const entry: ExportSummary = { name: raw.name, kind: raw.kind };
    if (raw.kind === "function" || raw.kind === "component") {
        const sig = extractFunctionSignature(raw);
        if (sig) entry.signature = sig;
    }
    return entry;
}

function buildNoBarrelResult(entry: PackageEntry): PackageExportsResult {
    return {
        package: entry.name,
        exports: [],
        note: "no barrel file — use direct imports from package source",
        _meta: { sourceType: "static-curated", confidence: "high", generatedAt: new Date().toISOString() },
    };
}

function buildNotFoundResult(shortName: string): PackageExportsResult {
    return {
        package: shortName,
        exports: [],
        note: `Package "${shortName}" not found in registry`,
        _meta: { sourceType: "static-curated", confidence: "high", generatedAt: new Date().toISOString() },
    };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Return the full package manifest (no AST — pure registry). */
export function getPackageRegistry(): PackageRegistryEntry[] {
    return PACKAGE_REGISTRY.map((pkg) => ({
        name: pkg.name,
        shortName: pkg.shortName,
        category: pkg.category,
        description: pkg.description,
    }));
}

/**
 * Return all exported symbols for a package, with signatures extracted via AST.
 *
 * For packages with exportGroups (base-ui):
 *  - Default: returns first-party exports only.
 *  - Pass group: "shadcn-primitives" to get shadcn exports.
 *  - Pass group: "all" to get everything.
 *
 * Result is cached keyed by composite mtime hash of all visited files.
 */
export function getPackageExports(
    shortName: string,
    options?: { group?: string }
): PackageExportsResult {
    const entry = PACKAGE_REGISTRY.find((p) => p.shortName === shortName);
    if (!entry) return buildNotFoundResult(shortName);
    if (NO_BARREL_SHORT_NAMES.has(shortName)) return buildNoBarrelResult(entry);

    const project = getProject();
    const rawExports = extractExports(entry.barrelPath, project);

    // Composite mtime key: barrel + all visited sub-modules
    const visitedPaths = [entry.barrelPath, ...new Set(rawExports.map((e) => e.sourceFile))];
    const compositeHash = computeCompositeHash(visitedPaths);
    const cacheKey = `${shortName}::${compositeHash}`;

    const cached = cacheManager.getPackageFile<PackageExportsResult>(cacheKey);
    if (cached) return cached;

    let filteredExports = rawExports;
    let note: string | undefined;

    const { exportGroups } = entry;
    if (exportGroups) {
        const requestedGroup = options?.group ?? "first-party";
        if (requestedGroup !== "all") {
            filteredExports = rawExports.filter(
                (e) => classifyGroup(e.sourceFile, exportGroups) === requestedGroup
            );
            const totalCount = rawExports.length;
            const firstPartyCount = filteredExports.length;
            note = `${totalCount} total exports. Showing ${firstPartyCount} ${requestedGroup} exports. Shadcn primitives available via shadcn MCP tools.`;
        }
    }

    const result: PackageExportsResult = {
        package: entry.name,
        exports: filteredExports.map(buildExportSummary),
        ...(note ? { note } : {}),
        _meta: {
            sourceType: "ast-parsed",
            confidence: "high",
            generatedAt: new Date().toISOString(),
        },
    };

    cacheManager.setPackageFile(cacheKey, result);
    return result;
}

/**
 * Return the prop interface for a named component in a package.
 * Returns null if the package or component is not found.
 */
export function getComponentProps(
    shortName: string,
    componentName: string
): PropDefinition[] | null {
    const entry = PACKAGE_REGISTRY.find((p) => p.shortName === shortName);
    if (!entry || NO_BARREL_SHORT_NAMES.has(shortName)) return null;

    const project = getProject();
    const rawExports = extractExports(entry.barrelPath, project);
    const found = rawExports.find((e) => e.name === componentName);
    if (!found) return null;

    return extractComponentProps(found);
}

/**
 * Search exports of a package by name query (normalisation handled by caller).
 * Returns raw exports whose names include the query (case-insensitive).
 */
export function searchExports(shortName: string, query: string): RawExport[] {
    const entry = PACKAGE_REGISTRY.find((p) => p.shortName === shortName);
    if (!entry || NO_BARREL_SHORT_NAMES.has(shortName)) return [];

    const project = getProject();
    const lower = query.toLowerCase();
    return extractExports(entry.barrelPath, project).filter((e) =>
        e.name.toLowerCase().includes(lower)
    );
}
