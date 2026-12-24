import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import ts from "typescript";
import { categoryConfigMetaSchema } from "../data/categoryConfigMetaSchema.js";

// ---------------------------------------------------------------------------
// Meta-schema drift guard
// ---------------------------------------------------------------------------
// Protects the hand-maintained categoryConfigMetaSchema.ts snapshot against
// silent drift from the real config files. Two failure conditions:
//   (a) totalCategoryConfigs no longer equals the real CategoryConfig count.
//   (b) the documented top-level keys[].name set no longer equals the union of
//       top-level keys across the real configs.
//
// PINNED FILTER RULE (must match the config loader, NOT a raw directory glob):
//   A "real CategoryConfig" is a module enumerated by the config loader, i.e.
//   referenced as a value inside `basicConfigs` OR `dashboardConfig` in
//   apps/base-app/src/data/config/configs.ts and imported there via a relative
//   `./<module>` import. This deliberately EXCLUDES:
//     - the `configs.ts` barrel itself
//     - `home_*` HomeConfig objects (imported but only used in homePageConfigs)
//     - `aiEmailConfig` (not imported by configs.ts; a pipeline-tuning object)
//     - the commented-out `paymentMethods` import (imported but never used)
//     - the categories of the app's own industries (packages/product), which
//       getConfigs() adds: another app has others, and the survey is core's
//   For core's categories this is the set apps/mcp-server/src/loaders/configLoader.ts
//   sees via getConfigs()/getConfigByIndustry(), so the survey and the loader agree.
// ---------------------------------------------------------------------------

// __dirname = apps/mcp-server/src/__tests__ → up 3 to apps/, then into base-app
const CONFIG_DIR = resolve(__dirname, "../../../base-app/src/data/config");
const CONFIGS_FILE = resolve(CONFIG_DIR, "configs.ts");

/**
 * Documented top-level keys with a current top-level usedByCount of 0: valid
 * platform CategoryConfig keys that no enumerated config currently uses at the
 * top level (they may appear only nested, e.g. inside customActions). They are
 * legitimately part of the contract, so the key-union equality assertion treats
 * them as expected even though they will not appear in the empirical union.
 */
const KNOWN_TOP_LEVEL_ZERO_USE = new Set<string>([
    "afterUpdate",
    "beforeUpdate",
    // For the categories of an app (packages/product), which this survey does not count.
    "views",
    "commandPaletteConfig",
    "filters",
    "visibility",
    "accessMirroring",
    "requireMembershipToUpdate",
    "pdfExtraction",
    "afterPdfExtraction",
    "customActionHooks",
]);

/**
 * Find the object-literal initializer of `const <declName> = { ... }` in a parsed
 * source file. Used to read `basicConfigs` / `dashboardConfig` from the AST without
 * executing the module (configs import React icons — see CLAUDE.md §8). Parsing via
 * the AST (not regex) makes the scan immune to inline/block comments and reformatting.
 */
function constObjectLiteral(sf: ts.SourceFile, declName: string): ts.ObjectLiteralExpression {
    let found: ts.ObjectLiteralExpression | null = null;
    sf.forEachChild((node) => {
        if (!ts.isVariableStatement(node)) return;
        for (const decl of node.declarationList.declarations) {
            if (
                ts.isIdentifier(decl.name) &&
                decl.name.text === declName &&
                decl.initializer &&
                ts.isObjectLiteralExpression(decl.initializer)
            ) {
                found = decl.initializer;
            }
        }
    });
    if (!found) throw new Error(`Could not find object literal "const ${declName} = { ... }" in configs.ts`);
    return found;
}

/**
 * Recursively collect identifiers used as object values within an object literal —
 * both shorthand (`books,`) and `key: value` (`merchants: merchantAccounts`) — and
 * descending into nested object literals (e.g. `dashboardConfig.common`). Commented-out
 * properties are not part of the AST, so they are excluded automatically.
 */
function collectValueIdentifiers(obj: ts.ObjectLiteralExpression, ids: Set<string>): void {
    for (const prop of obj.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
            ids.add(prop.name.text);
        } else if (ts.isPropertyAssignment(prop)) {
            const init = prop.initializer;
            if (ts.isIdentifier(init)) ids.add(init.text);
            else if (ts.isObjectLiteralExpression(init)) collectValueIdentifiers(init, ids);
        }
    }
}

/** Build the `local name → "./<module>"` import map from default-import declarations. */
function relativeDefaultImportMap(sf: ts.SourceFile): Map<string, string> {
    const importMap = new Map<string, string>();
    sf.forEachChild((node) => {
        if (!ts.isImportDeclaration(node)) return;
        if (!ts.isStringLiteral(node.moduleSpecifier)) return;
        const spec = node.moduleSpecifier.text;
        if (!spec.startsWith("./")) return;
        const local = node.importClause?.name;
        if (local && ts.isIdentifier(local)) importMap.set(local.text, spec.slice(2));
    });
    return importMap;
}

/** Resolve the loader-enumerated set of config module filenames (without extension). */
function enumeratedConfigModules(): string[] {
    const sf = ts.createSourceFile(
        CONFIGS_FILE,
        readFileSync(CONFIGS_FILE, "utf8"),
        ts.ScriptTarget.Latest,
        true
    );

    const importMap = relativeDefaultImportMap(sf);

    const usedValues = new Set<string>();
    collectValueIdentifiers(constObjectLiteral(sf, "basicConfigs"), usedValues);
    collectValueIdentifiers(constObjectLiteral(sf, "dashboardConfig"), usedValues);

    const modules = new Set<string>();
    for (const v of usedValues) {
        const file = importMap.get(v);
        if (file) modules.add(file);
    }
    return [...modules].sort();
}

/** The config object literal, unwrapping `defineCategoryConfig({...})` (type-only identity helper). */
function configObjectLiteral(expr: ts.Expression): ts.ObjectLiteralExpression | null {
    if (ts.isObjectLiteralExpression(expr)) return expr;
    if (
        ts.isCallExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "defineCategoryConfig" &&
        expr.arguments.length === 1 &&
        ts.isObjectLiteralExpression(expr.arguments[0]!)
    ) {
        return expr.arguments[0];
    }
    return null;
}

/** Find the object literal a config module exports as `export default`. */
function defaultExportObject(sf: ts.SourceFile): ts.ObjectLiteralExpression | null {
    let inlineObj: ts.ObjectLiteralExpression | null = null;
    let exportedName: string | null = null;
    const varInits = new Map<string, ts.ObjectLiteralExpression>();

    sf.forEachChild((node) => {
        if (ts.isExportAssignment(node) && !node.isExportEquals) {
            const inline = configObjectLiteral(node.expression);
            if (inline) inlineObj = inline;
            else if (ts.isIdentifier(node.expression)) exportedName = node.expression.text;
        }
        if (ts.isVariableStatement(node)) {
            for (const decl of node.declarationList.declarations) {
                const init = decl.initializer && configObjectLiteral(decl.initializer);
                if (ts.isIdentifier(decl.name) && init) varInits.set(decl.name.text, init);
            }
        }
    });

    if (inlineObj) return inlineObj;
    if (exportedName && varInits.has(exportedName)) return varInits.get(exportedName)!;
    return null;
}

/** Read a property name (identifier or string literal). */
function propertyName(prop: ts.ObjectLiteralElementLike): string | null {
    if (
        (ts.isPropertyAssignment(prop) ||
            ts.isShorthandPropertyAssignment(prop) ||
            ts.isMethodDeclaration(prop)) &&
        prop.name
    ) {
        if (ts.isIdentifier(prop.name)) return prop.name.text;
        if (ts.isStringLiteral(prop.name)) return prop.name.text;
    }
    return null;
}

/** Top-level key names of a config module's default-exported object. */
function topLevelKeys(moduleName: string): string[] {
    const filePath = resolve(CONFIG_DIR, `${moduleName}.ts`);
    const sf = ts.createSourceFile(
        filePath,
        readFileSync(filePath, "utf8"),
        ts.ScriptTarget.Latest,
        true
    );
    const obj = defaultExportObject(sf);
    if (!obj) throw new Error(`Could not parse default-export object for config "${moduleName}"`);
    const keys: string[] = [];
    for (const prop of obj.properties) {
        const name = propertyName(prop);
        if (name) keys.push(name);
    }
    return keys;
}

describe("categoryConfigMetaSchema — drift guard", () => {
    const modules = enumeratedConfigModules();

    it("enumerates the loader's CategoryConfig set (excludes barrel/home/aiEmailConfig/paymentMethods)", () => {
        // Sanity: the filter must drop the known non-config files even though they
        // live in the same directory.
        for (const excluded of [
            "configs",
            "aiEmailConfig",
            "paymentMethods",
        ]) {
            expect(modules, `"${excluded}" must NOT be counted as a CategoryConfig`).not.toContain(
                excluded
            );
        }
        expect(modules.filter((name) => name.startsWith("home_"))).toEqual([]);
        expect(modules.length).toBeGreaterThan(0);
    });

    it("totalCategoryConfigs equals the real config count (pinned filter)", () => {
        expect(
            categoryConfigMetaSchema.totalCategoryConfigs,
            `totalCategoryConfigs (${categoryConfigMetaSchema.totalCategoryConfigs}) drifted from the real count (${modules.length}). ` +
                `Re-survey config/*.ts and update categoryConfigMetaSchema.ts.`
        ).toBe(modules.length);
    });

    it("documented top-level keys equal the union of real config top-level keys", () => {
        const realUnion = new Set<string>();
        for (const mod of modules) {
            for (const key of topLevelKeys(mod)) realUnion.add(key);
        }

        const documented = new Set(categoryConfigMetaSchema.keys.map((k) => k.name));

        // (b1) Every real top-level key MUST be documented — a brand-new undocumented
        // key is the primary drift signal.
        const undocumented = [...realUnion].filter((k) => !documented.has(k)).sort();
        expect(
            undocumented,
            `Undocumented top-level config key(s) found in real configs: ${undocumented.join(", ")}. ` +
                `Add them to categoryConfigMetaSchema.ts (tier/type/counts/examples) per CLAUDE.md §5.8.`
        ).toEqual([]);

        // (b2) Every documented key MUST be present in real configs OR allowlisted as a
        // valid-but-currently-top-level-unused platform key — a removed key is also drift.
        const orphaned = [...documented]
            .filter((k) => !realUnion.has(k) && !KNOWN_TOP_LEVEL_ZERO_USE.has(k))
            .sort();
        expect(
            orphaned,
            `Documented top-level key(s) no longer used by any real config (and not allowlisted): ${orphaned.join(", ")}. ` +
                `Remove them from categoryConfigMetaSchema.ts or add to KNOWN_TOP_LEVEL_ZERO_USE if still a valid platform key.`
        ).toEqual([]);

        // Combined equality: documented set === realUnion ∪ allowlist.
        const expected = new Set([...realUnion, ...KNOWN_TOP_LEVEL_ZERO_USE]);
        expect([...documented].sort()).toEqual([...expected].sort());
    });
});
