/**
 * packageExtractor.ts — ts-morph AST extraction layer.
 *
 * Owns the shared Project instance and exactly three public extraction
 * functions. extractFunctionSignature and extractComponentProps accept
 * RawExport (node reference), never file paths.
 *
 * Complexity guards (hard rules):
 *  - Barrel → sub-module: one level of re-export resolution only.
 *  - No JSX analysis, no dependency graph walking.
 *  - No resolveSourceFileDependencies() — triggers circular imports in base-ui.
 */

import { Project, Node, SourceFile, ts } from "ts-morph";
import { statSync } from "fs";
import { resolve, dirname } from "path";
import type {
    RawExport,
    FunctionSignature,
    PropDefinition,
    ParamDef,
} from "./packageRegistry.js";

// ---------------------------------------------------------------------------
// Shared Project instance (lazy, configured once)
// ---------------------------------------------------------------------------

let sharedProject: Project | null = null;

export function getProject(): Project {
    if (!sharedProject) {
        sharedProject = new Project({
            compilerOptions: {
                jsx: ts.JsxEmit.ReactJSX,
                baseUrl: resolve(__dirname, "../../../../"),
                paths: { "@moix197/*": ["packages/*/index.ts"] },
                skipLibCheck: true,
                strict: false,
            },
            skipAddingFilesFromTsConfig: true,
            useInMemoryFileSystem: false,
        });
    }
    return sharedProject;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Resolve a relative module specifier to an absolute file path. */
function resolveModulePath(baseDir: string, specifier: string): string | null {
    if (!specifier.startsWith(".")) return null;

    const base = resolve(baseDir, specifier);
    const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        resolve(base, "index.ts"),
        resolve(base, "index.tsx"),
    ];

    for (const p of candidates) {
        try {
            statSync(p);
            return p;
        } catch { /* not found */ }
    }
    return null;
}

function classifyKind(name: string, node: Node, filePath: string): RawExport["kind"] {
    if (Node.isInterfaceDeclaration(node) || Node.isTypeAliasDeclaration(node)) return "type";
    if (Node.isClassDeclaration(node)) return "component";

    const isPascalCase = /^[A-Z]/.test(name);
    const isTsx = filePath.endsWith(".tsx");

    if (Node.isFunctionDeclaration(node)) {
        return isPascalCase && isTsx ? "component" : isPascalCase ? "component" : "function";
    }

    if (Node.isVariableDeclaration(node)) {
        const init = node.getInitializer();
        if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
            return isPascalCase ? "component" : "function";
        }
        return "constant";
    }

    return isPascalCase ? "component" : "constant";
}

/** Collect directly-declared (not re-exported) exports from a source file. */
function collectDirectExports(sourceFile: SourceFile, filePath: string): RawExport[] {
    const results: RawExport[] = [];

    for (const fn of sourceFile.getFunctions()) {
        if (!fn.isExported()) continue;
        const name = fn.getName();
        if (!name) continue;
        results.push({ name, kind: classifyKind(name, fn, filePath), node: fn, sourceFile: filePath });
    }

    for (const stmt of sourceFile.getVariableStatements()) {
        if (!stmt.isExported()) continue;
        for (const decl of stmt.getDeclarations()) {
            const name = decl.getName();
            results.push({ name, kind: classifyKind(name, decl, filePath), node: decl, sourceFile: filePath });
        }
    }

    for (const cls of sourceFile.getClasses()) {
        if (!cls.isExported()) continue;
        const name = cls.getName();
        if (!name) continue;
        results.push({ name, kind: "component", node: cls, sourceFile: filePath });
    }

    for (const iface of sourceFile.getInterfaces()) {
        if (!iface.isExported()) continue;
        results.push({ name: iface.getName(), kind: "type", node: iface, sourceFile: filePath });
    }

    for (const ta of sourceFile.getTypeAliases()) {
        if (!ta.isExported()) continue;
        results.push({ name: ta.getName(), kind: "type", node: ta, sourceFile: filePath });
    }

    return results;
}

/** Find a named declaration in a source file without following re-exports. */
function findNamedDeclaration(sourceFile: SourceFile, name: string): Node | null {
    const fn = sourceFile.getFunction(name);
    if (fn) return fn;

    for (const stmt of sourceFile.getVariableStatements()) {
        for (const decl of stmt.getDeclarations()) {
            if (decl.getName() === name) return decl;
        }
    }

    return (
        sourceFile.getClass(name) ??
        sourceFile.getInterface(name) ??
        sourceFile.getTypeAlias(name) ??
        null
    );
}

// ---------------------------------------------------------------------------
// Public extraction functions
// ---------------------------------------------------------------------------

/**
 * Parse the barrel file and follow export * / export { X } one level deep.
 * Returns RawExport objects with live node references into the shared Project.
 */
export function extractExports(barrelPath: string, project: Project): RawExport[] {
    let barrel: SourceFile;
    try {
        barrel = project.addSourceFileAtPath(barrelPath);
    } catch {
        return [];
    }

    const results: RawExport[] = [];
    const barrelDir = dirname(barrelPath);

    for (const exportDecl of barrel.getExportDeclarations()) {
        if (exportDecl.isTypeOnly()) continue;

        const moduleSpec = exportDecl.getModuleSpecifierValue();
        if (!moduleSpec) continue;

        const resolvedPath = resolveModulePath(barrelDir, moduleSpec);
        if (!resolvedPath) continue;

        let subFile: SourceFile;
        try {
            subFile = project.addSourceFileAtPath(resolvedPath);
        } catch {
            continue;
        }

        const namedExports = exportDecl.getNamedExports();

        if (namedExports.length === 0) {
            // export * from "./module"
            results.push(...collectDirectExports(subFile, resolvedPath));
        } else {
            // export { X, Y } from "./module"
            // Check both ExportDeclaration.isTypeOnly() and ExportSpecifier.isTypeOnly()
            for (const named of namedExports) {
                if (named.isTypeOnly()) continue;
                const exportedName = named.getAliasNode()?.getText() ?? named.getName();
                const decl = findNamedDeclaration(subFile, named.getName());
                if (decl) {
                    results.push({
                        name: exportedName,
                        kind: classifyKind(exportedName, decl, resolvedPath),
                        node: decl,
                        sourceFile: resolvedPath,
                    });
                }
            }
        }
    }

    // Include any directly-declared exports in the barrel itself
    results.push(...collectDirectExports(barrel, barrelPath));

    return results;
}

// Type alias for the callable interface shared by FunctionDeclaration,
// ArrowFunction, and FunctionExpression.
type CallableNode = {
    getParameters(): Array<{
        getName(): string;
        getTypeNode(): { getText(): string } | undefined;
        isOptional(): boolean;
    }>;
    getReturnTypeNode(): { getText(): string } | undefined;
};

/**
 * Extract the function signature (params + return type) from a RawExport.
 * Returns null if the node is not a function or arrow function.
 * Caps params at 10 and sets truncated: true if there are more.
 */
export function extractFunctionSignature(exported: RawExport): FunctionSignature | null {
    const { name, node } = exported;

    let callable: CallableNode | null = null;

    if (Node.isFunctionDeclaration(node)) {
        callable = node as unknown as CallableNode;
    } else if (Node.isVariableDeclaration(node)) {
        const init = node.getInitializer();
        if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
            callable = init as unknown as CallableNode;
        }
    }

    if (!callable) return null;

    const allParams = callable.getParameters();
    const truncated = allParams.length > 10;
    const params: ParamDef[] = allParams.slice(0, 10).map((p) => ({
        name: p.getName(),
        type: p.getTypeNode()?.getText() ?? "unknown",
        optional: p.isOptional(),
    }));

    return {
        name,
        params,
        returnType: callable.getReturnTypeNode()?.getText() ?? "unknown",
        ...(truncated ? { truncated: true } : {}),
    };
}

/**
 * Extract the XxxProps interface for a component.
 * Returns low-confidence placeholder if props use React.ComponentProps<X>.
 * Returns null if no props interface found.
 */
export function extractComponentProps(exported: RawExport): PropDefinition[] | null {
    const { name, node } = exported;
    const sourceFile = node.getSourceFile();

    const iface = sourceFile.getInterface(`${name}Props`);
    if (!iface) {
        if (node.getText().includes("ComponentProps")) {
            return [{ name: "props", type: "React.ComponentProps<...> — see source", optional: false, confidence: "low" }];
        }
        return null;
    }

    return iface.getProperties().map((prop) => ({
        name: prop.getName(),
        type: prop.getTypeNode()?.getText() ?? "unknown",
        optional: prop.hasQuestionToken(),
    }));
}
