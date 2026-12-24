import { Project, SyntaxKind, ObjectLiteralExpression, Node } from "ts-morph";
import { readdirSync, statSync } from "fs";
import { join, resolve } from "path";
import { cacheManager } from "../cache/cacheManager.js";

const MODELS_DIR = resolve(__dirname, "../../../base-app/src/data/models");
/** The app's own models (`finishedModels` in packages/product/server.ts). */
const PRODUCT_DIR = resolve(__dirname, "../../../../packages/product");

export interface ParsedField {
    name: string;
    type: string;
    required?: boolean;
    index?: boolean;
    enum?: string[];
    ref?: string;
}

export interface ParsedIndex {
    fields: string[];
    unique?: boolean;
}

export interface ParsedSchema {
    modelName: string;
    fields: ParsedField[];
    indexes: ParsedIndex[];
    methods: string[];
    _meta: {
        sourceType: "ast-parsed";
        confidence: "high";
        generatedAt: string;
        filePath: string;
    };
}

function resolveTypeString(nodeText: string): string {
    const t = nodeText.trim();
    if (t === "String") return "String";
    if (t === "Number") return "Number";
    if (t === "Boolean") return "Boolean";
    if (t === "Date") return "Date";
    if (t.includes("Schema.Types.ObjectId") || t.includes("Types.ObjectId")) return "ObjectId";
    if (t.includes("Schema.Types.Mixed")) return "Mixed";
    if (t.includes("Schema.Types.String")) return "String";
    if (t.includes("Schema.Types.Number")) return "Number";
    if (t.includes("Schema.Types.Boolean")) return "Boolean";
    return t;
}

function extractFieldFromObject(name: string, obj: ObjectLiteralExpression): ParsedField {
    const field: ParsedField = { name, type: "Mixed" };

    for (const prop of obj.getProperties()) {
        if (!Node.isPropertyAssignment(prop)) continue;
        const key = prop.getNameNode().getText();
        const val = prop.getInitializer();
        if (!val) continue;

        if (key === "type") {
            field.type = resolveTypeString(val.getText());
        } else if (key === "required" && val.getText().trim() === "true") {
            field.required = true;
        } else if (key === "index" && val.getText().trim() === "true") {
            field.index = true;
        } else if (key === "enum" && Node.isArrayLiteralExpression(val)) {
            field.enum = val.getElements().map((el) =>
                el.getText().trim().replace(/^["']|["']$/g, "")
            );
        } else if (key === "ref") {
            field.ref = val.getText().trim().replace(/^["']|["']$/g, "");
        }
    }

    return field;
}

function extractFieldsFromSchemaObject(obj: ObjectLiteralExpression): ParsedField[] {
    const fields: ParsedField[] = [];

    for (const prop of obj.getProperties()) {
        if (!Node.isPropertyAssignment(prop)) continue;
        const name = prop.getNameNode().getText();
        const val = prop.getInitializer();
        if (!val) continue;

        if (Node.isObjectLiteralExpression(val)) {
            const hasTypeProp = val.getProperties().some(
                (p) => Node.isPropertyAssignment(p) && p.getNameNode().getText() === "type"
            );
            if (hasTypeProp) {
                fields.push(extractFieldFromObject(name, val));
            } else {
                fields.push({ name, type: "Mixed" });
            }
        } else if (Node.isArrayLiteralExpression(val)) {
            fields.push({ name, type: "Array" });
        } else {
            fields.push({ name, type: resolveTypeString(val.getText()) });
        }
    }

    return fields;
}

function parseModelFile(filePath: string): ParsedSchema | null {
    const project = new Project({ useInMemoryFileSystem: false, skipAddingFilesFromTsConfig: true });
    const sourceFile = project.addSourceFileAtPath(filePath);

    // Extract model name and schema variable from the model("Name", schema) / mongoose.model(...) call
    let modelName = "";
    let schemaVariable = "";
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        if (["model", "mongoose.model"].includes(call.getExpression().getText())) {
            const [nameArg, schemaArg] = call.getArguments();
            if (nameArg) {
                modelName = nameArg.getText().replace(/^["']|["']$/g, "");
                schemaVariable = schemaArg?.getText() ?? "";
                break;
            }
        }
    }

    if (!modelName) return null;

    // Extract fields from the model's own new Schema({ ... }) call (sub-document schemas may come first)
    const fields: ParsedField[] = [];
    for (const ne of sourceFile.getDescendantsOfKind(SyntaxKind.NewExpression)) {
        const exprText = ne.getExpression().getText();
        if (exprText !== "Schema" && !exprText.endsWith(".Schema")) continue;
        if (ne.getParentIfKind(SyntaxKind.VariableDeclaration)?.getName() !== schemaVariable) continue;
        const [schemaArg] = ne.getArguments();
        if (Node.isObjectLiteralExpression(schemaArg)) {
            fields.push(...extractFieldsFromSchemaObject(schemaArg));
            break;
        }
    }

    // Extract compound indexes from .index({ ... }, opts?) calls
    const indexes: ParsedIndex[] = [];
    for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        if (!call.getExpression().getText().endsWith(".index")) continue;
        const [indexObj, opts] = call.getArguments();
        if (!Node.isObjectLiteralExpression(indexObj)) continue;

        const indexFields = indexObj.getProperties()
            .filter((p) => Node.isPropertyAssignment(p))
            .map((p) => p.getName());

        let unique = false;
        if (Node.isObjectLiteralExpression(opts)) {
            unique = opts.getProperties().some(
                (p) =>
                    Node.isPropertyAssignment(p) &&
                    p.getName() === "unique" &&
                    p.getInitializer()?.getText() === "true"
            );
        }

        indexes.push({ fields: indexFields, ...(unique ? { unique: true } : {}) });
    }

    // Extract method names from Schema.methods = { ... }
    const methods: string[] = [];
    for (const be of sourceFile.getDescendantsOfKind(SyntaxKind.BinaryExpression)) {
        if (!be.getLeft().getText().endsWith(".methods")) continue;
        const right = be.getRight();
        if (Node.isObjectLiteralExpression(right)) {
            for (const prop of right.getProperties()) {
                if (Node.isPropertyAssignment(prop) || Node.isMethodDeclaration(prop)) {
                    methods.push(prop.getName());
                }
            }
        }
    }

    return {
        modelName,
        fields,
        indexes,
        methods,
        _meta: {
            sourceType: "ast-parsed",
            confidence: "high",
            generatedAt: new Date().toISOString(),
            filePath,
        },
    };
}

function productModelFilePaths(): string[] {
    return readdirSync(PRODUCT_DIR, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".model.ts") && !entry.parentPath.includes("node_modules"))
        .map((entry) => join(entry.parentPath, entry.name));
}

function getModelFilePaths(): string[] {
    try {
        const core = readdirSync(MODELS_DIR)
            .filter(
                (f) =>
                    (f.endsWith(".model.ts") || f === "UserTenants.ts" || f === "Usage.ts") &&
                    f !== "models.ts"
            )
            .map((f) => resolve(MODELS_DIR, f));
        return [...core, ...productModelFilePaths()];
    } catch {
        return [];
    }
}

async function loadAllSchemas(): Promise<Map<string, ParsedSchema>> {
    const schemaMap = new Map<string, ParsedSchema>();

    for (const filePath of getModelFilePaths()) {
        let mtime = 0;
        try {
            mtime = statSync(filePath).mtimeMs;
        } catch {
            continue;
        }

        const cached = cacheManager.getModelFile<ParsedSchema>(filePath, mtime);
        if (cached) {
            schemaMap.set(cached.modelName.toLowerCase(), cached);
            continue;
        }

        const parsed = parseModelFile(filePath);
        if (parsed) {
            cacheManager.setModelFile(filePath, mtime, parsed);
            schemaMap.set(parsed.modelName.toLowerCase(), parsed);
        }
    }

    return schemaMap;
}

export async function getModelSchema(modelName: string): Promise<ParsedSchema | null> {
    const schemas = await loadAllSchemas();
    return schemas.get(modelName.toLowerCase()) ?? null;
}

export async function listModelNames(): Promise<string[]> {
    const schemas = await loadAllSchemas();
    return Array.from(schemas.values()).map((s) => s.modelName);
}
