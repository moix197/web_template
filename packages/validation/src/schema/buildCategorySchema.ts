import * as z from "zod/mini";
import { getNestedValue, type ValidatedFieldDef } from "@moix197/helpers";
import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { FieldValidationError, FieldValidationRule } from "../utils/formSubmission";
import { runRuleSchema } from "../rules/issuesToResult";
import { getRuleSchema } from "../rules/registry";
import { defaultRuleContext, type RuleContext } from "../rules/ruleContext";
import type { RuleSchema, ValidationResponse } from "../rules/ruleSchema";
import { multiSelectRule, selectRule } from "../rules/selectRules";
import { objectRule } from "../rules/structuredRules";
import type { InferCategoryValues } from "./inferCategoryValues";

// Resolves a dynamic options source (e.g. "roles") to its allowed options.
// Return undefined when the source cannot be resolved: the field then keeps
// its previous behaviour (validated by its `validation` type only).
export type OptionsResolver = (
    source: string,
) => Array<string | { value: string; name?: unknown }> | undefined;

export type ArraySection = {
    name: string;
    values: readonly ValidatedFieldDef[];
    hasSepareteActivationToggle?: boolean;
};

export type FormsDef = {
    hasSepareteActivationToggle?: boolean;
    values?: readonly ValidatedFieldDef[];
    arrayList?: readonly ArraySection[];
    fieldList?: readonly ArraySection[];
};

/** A field as the generator reads it: its name plus its rule, options already resolved. */
export interface SchemaField extends FieldValidationRule {
    readonly name: string;
}

const SINGLE_SELECT_TYPES = new Set(["select", "searchableSelect"]);
const MULTI_SELECT_TYPES = new Set(["multiSearchableSelect"]);

/** Technical fields: `_id` in every array item; `isActive` where an activation toggle allows it. */
export const ITEM_ID_FIELD: SchemaField = { name: "_id", validation: "objectId", required: true };
export const ACTIVE_TOGGLE_FIELD: SchemaField = { name: "isActive", validation: "boolean", required: true };

function isOptionalArray(value: unknown): boolean {
    return value === undefined || Array.isArray(value);
}

// Config registries are code-defined but heterogeneous (`forms` mixes form
// definitions such as create/update with entries like `defaultValues`), so
// they stay `unknown` until narrowed here.
export function readFormsDef(config: unknown, valueType: string): FormsDef | undefined {
    if (!isRecord(config) || !isRecord(config.forms)) return undefined;
    const def = config.forms[valueType];
    if (!isRecord(def)) return undefined;
    const isShapeValid =
        isOptionalArray(def.values) && isOptionalArray(def.arrayList) && isOptionalArray(def.fieldList);
    return isShapeValid ? def : undefined;
}

/** The field's rule with string option sources resolved (unresolvable sources stay strings). */
export function toSchemaField(field: ValidatedFieldDef, resolveOptions?: OptionsResolver): SchemaField {
    const { options } = field;
    const resolved = typeof options === "string" && resolveOptions ? (resolveOptions(options) ?? options) : options;
    return {
        name: field.name,
        validation: field.validation,
        required: field.required,
        options: resolved,
        type: field.type,
        maxDepth: field.maxDepth,
        allowArrays: field.allowArrays,
    };
}

/** Same as the engine: optional fields skip validation for these values. */
function isValueEmpty(value: unknown): boolean {
    return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Unknown rule name, or one registered as `null` (`paymentMethods`): fail closed and log. */
function missingRule(validationType: string | undefined): RuleSchema {
    return z.unknown().check((payload) => {
        console.error(`SECURITY WARNING: No validation functions found for validation type: ${validationType}`);
        payload.issues.push({
            code: "custom",
            message: `Missing validation rules for type "${validationType}"`,
            input: payload.value,
        });
    });
}

function selectOverlay(field: SchemaField): RuleSchema | undefined {
    const { options } = field;
    if (!Array.isArray(options)) return undefined;
    const type = field.type ?? "";
    if (SINGLE_SELECT_TYPES.has(type)) return selectRule(options);
    if (MULTI_SELECT_TYPES.has(type)) return multiSelectRule(options);
    return undefined;
}

/** The rule `validate()` picks for this field: `object` limits, then the select overlay, then the registry. */
function ruleFor(field: SchemaField, ctx: RuleContext): RuleSchema {
    if (field.validation === "object") {
        return objectRule({ maxDepth: field.maxDepth, allowArrays: field.allowArrays });
    }
    return selectOverlay(field) ?? getRuleSchema(String(field.validation), ctx) ?? missingRule(field.validation);
}

type IssuePayload = z.core.ParsePayload<unknown>;

function pushResults(payload: IssuePayload, results: readonly ValidationResponse[], path: readonly string[] = []) {
    for (const result of results) {
        payload.issues.push({ code: "custom", message: result.message ?? "", input: payload.value, path: [...path] });
    }
}

/** One field's schema: its rule, skipped for empty values when `required: false` (engine semantics). */
export function fieldRuleSchema(field: SchemaField, ctx: RuleContext): RuleSchema {
    const rule = ruleFor(field, ctx);
    if (field.required !== false) return rule;
    return z.unknown().check((payload) => {
        if (!isValueEmpty(payload.value)) pushResults(payload, runRuleSchema(rule, payload.value));
    });
}

function readFieldValues(input: unknown, names: readonly string[]): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const name of names) values[name] = getNestedValue(input, name);
    return values;
}

/**
 * Flat schema keyed by full field name (dots kept), each rule run on
 * `getNestedValue(input, name)`: exactly `bulkValidate`'s semantics, including
 * fields that are both a value and a parent (`preferences` + `preferences.theme`).
 * Duplicate names: the last rule wins, at the first position (as the engine's map).
 * Used by the server write path; issue paths are `[fieldName]`.
 */
export function buildFieldRulesSchema(fields: readonly SchemaField[], ctx: RuleContext) {
    const shape: Record<string, RuleSchema> = {};
    for (const field of fields) shape[field.name] = fieldRuleSchema(field, ctx);
    const names = Object.keys(shape);
    return z.pipe(
        z.transform((input: unknown) => readFieldValues(input, names)),
        z.object(shape),
    );
}

/** Groups issues of a `buildFieldRulesSchema` parse into the engine's per-field errors, in field order. */
export function issuesToFieldErrors(
    issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[],
): FieldValidationError[] {
    const byField = new Map<string, ValidationResponse[]>();
    for (const issue of issues) {
        const name = String(issue.path[0]);
        const results = byField.get(name) ?? [];
        results.push({ err: true, message: issue.message });
        byField.set(name, results);
    }
    return Array.from(byField).map(([name, result]) => ({ err: true, name, result }));
}

// ---------------------------------------------------------------------------
// Public nested schema
// ---------------------------------------------------------------------------

interface FieldNode {
    field?: SchemaField;
    readonly children: Map<string, FieldNode>;
}

function buildFieldTree(fields: readonly SchemaField[]): FieldNode {
    const root: FieldNode = { children: new Map() };
    for (const field of fields) {
        let node = root;
        for (const segment of field.name.split(".")) {
            const child = node.children.get(segment) ?? { children: new Map<string, FieldNode>() };
            node.children.set(segment, child);
            node = child;
        }
        node.field = field;
    }
    return root;
}

function descendantFields(node: FieldNode, prefix = ""): Array<[string, SchemaField]> {
    return Array.from(node.children).flatMap(([key, child]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        const own: Array<[string, SchemaField]> = child.field ? [[path, child.field]] : [];
        return [...own, ...descendantFields(child, path)];
    });
}

/** A field that is also a parent: its own rule on the value, then each descendant rule on its nested value. */
function valueAndParentSchema(field: SchemaField, node: FieldNode, ctx: RuleContext): RuleSchema {
    const own = fieldRuleSchema(field, ctx);
    const descendants = descendantFields(node).map(([path, f]) => [path, fieldRuleSchema(f, ctx)] as const);
    if (descendants.length === 0) return own;
    return z.unknown().check((payload) => {
        pushResults(payload, runRuleSchema(own, payload.value));
        for (const [path, rule] of descendants) {
            pushResults(payload, runRuleSchema(rule, getNestedValue(payload.value, path)), path.split("."));
        }
    });
}

function nodeShape(node: FieldNode, ctx: RuleContext): Record<string, z.ZodMiniType<unknown, unknown>> {
    const shape: Record<string, z.ZodMiniType<unknown, unknown>> = {};
    for (const [key, child] of Array.from(node.children)) {
        shape[key] = child.field ? valueAndParentSchema(child.field, child, ctx) : z.object(nodeShape(child, ctx));
    }
    return shape;
}

/** Rebuilds only the declared paths (never the payload's own keys), so every key a rule reads is present. */
function projectNode(input: unknown, node: FieldNode): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Array.from(node.children)) {
        const value = getNestedValue(input, key);
        out[key] = child.field ? value : projectNode(value, child);
    }
    return out;
}

function nestedFieldsSchema(fields: readonly SchemaField[], ctx: RuleContext) {
    const tree = buildFieldTree(fields);
    return z.pipe(
        z.transform((input: unknown) => projectNode(input, tree)),
        z.object(nodeShape(tree, ctx)),
    );
}

function sectionSchema(section: ArraySection, ctx: RuleContext, resolveOptions?: OptionsResolver) {
    const itemFields = [
        ...(section.values || []).map((field) => toSchemaField(field, resolveOptions)),
        ITEM_ID_FIELD,
        ...(section.hasSepareteActivationToggle ? [ACTIVE_TOGGLE_FIELD] : []),
    ];
    return z.optional(z.array(nestedFieldsSchema(itemFields, ctx), { error: `${section.name} must be an array.` }));
}

export interface BuildCategorySchemaOptions<TForm extends string> {
    /** The form to read (`"create"`, `"update"`, ...). */
    readonly valueType: TForm;
    /** Clock and env for time- and env-dependent rules (default: call-time `new Date()` / `process.env`). */
    readonly ctx?: RuleContext;
    /** Resolves string option sources (e.g. `"roles"`) for select-like fields. */
    readonly resolveOptions?: OptionsResolver;
}

/**
 * Zod schema for `config.forms[valueType]`: top-level fields (dot names
 * nested), `isActive` (optional) when the form has the activation toggle, and
 * optional array sections whose items also accept `_id` (and `isActive` when
 * the section has its own toggle). Keys outside the form are stripped. Rules
 * run as in the engine: required fields run their rule even when absent,
 * `required: false` fields skip empty values. Date conversion and richText
 * sanitising are not part of the schema (server-path pre/post steps).
 */
export function buildCategorySchema<const TConfig, const TForm extends string>(
    config: TConfig,
    { valueType, ctx = defaultRuleContext, resolveOptions }: BuildCategorySchemaOptions<TForm>,
): z.ZodMiniType<InferCategoryValues<TConfig, TForm>, unknown> {
    const form = readFormsDef(config, valueType);
    const fields = (form?.values ?? []).map((field) => toSchemaField(field, resolveOptions));
    if (form?.hasSepareteActivationToggle) fields.push({ ...ACTIVE_TOGGLE_FIELD, required: false });
    const tree = buildFieldTree(fields);
    const sections = [...(form?.arrayList ?? []), ...(form?.fieldList ?? [])];

    const shape = nodeShape(tree, ctx);
    for (const section of sections) shape[section.name] = sectionSchema(section, ctx, resolveOptions);

    const schema: z.ZodMiniType<Record<string, unknown>, unknown> = z.pipe(
        z.transform((input: unknown) => {
            const projected = projectNode(input, tree);
            for (const section of sections) projected[section.name] = getNestedValue(input, section.name);
            return projected;
        }),
        z.object(shape),
    );
    // The one assertion (D9): the runtime output is the whitelisted object built
    // above; its static type is the intended `InferCategoryValues`, which is
    // narrower than what parity rules accept at runtime (see RuleValueTypes).
    return schema as z.ZodMiniType<InferCategoryValues<TConfig, TForm>, unknown>;
}
