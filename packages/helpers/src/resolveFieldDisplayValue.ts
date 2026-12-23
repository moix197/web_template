/**
 * A single select option as it appears in a config form field's `options` array.
 * `name` is polymorphic: a plain string label, or an i18n map (e.g. `{ en, es }`).
 */
export interface ResolverOption {
    readonly value: unknown;
    readonly name?: string | Readonly<Record<string, string>>;
}

/** An `options` entry: usually `{ value, name }`, occasionally a bare string. */
export type ResolverOptionEntry = ResolverOption | string;

/**
 * A pragmatic shape of a config form field, intentionally loose.
 *
 * `options` is polymorphic at runtime: usually an array of `{ value, name }`
 * options, but sometimes a **string category-reference** (e.g. `"roles"`)
 * meaning "populate this select dynamically from that category". The runtime
 * config is the source of truth — we do not depend on a strict shared interface.
 */
export interface ResolverField {
    readonly name: string;
    readonly options?: readonly ResolverOptionEntry[] | string | null;
}

/** The category config slice the resolver reads (create/update form fields). */
export interface ResolverCategoryConfig {
    readonly forms?: {
        /** `create: []` (legacy "no create form") makes `create.values` the array method. */
        readonly create?: { readonly values?: readonly ResolverField[] } | readonly never[];
        readonly update?: { readonly values?: readonly ResolverField[] };
    };
}

/**
 * The fields to search: create's, else update's. A `create: []` config yields
 * the array's `values` method, whose missing `.find` throws as the direct
 * call did.
 */
function readResolverFields(
    catConfig: ResolverCategoryConfig | undefined,
): readonly ResolverField[] | undefined {
    const formFields =
        catConfig?.forms?.create?.values || catConfig?.forms?.update?.values;
    if (typeof formFields === "function") {
        throw new TypeError("formFields.find is not a function");
    }
    return formFields;
}

/**
 * Resolves a raw stored field value to its human-readable display label using
 * the field's config-defined `options`.
 *
 * Frontend-safe: this module imports nothing from the backend (no mongoose,
 * `@moix197/db`, `@moix197/mailer`, or `@moix197/server-helpers`). It is pure
 * and safe to call from client components.
 *
 * Polymorphic-`options` contract: a field's `options` is usually an array of
 * `{ value, name }`, but may also be a **string category-reference** (e.g.
 * `options: "roles"`) telling the form to load choices dynamically from another
 * category. This resolver makes an **array-only guarantee**: it only attempts
 * label lookup when `Array.isArray(field.options)` is true. For any non-array
 * `options` (string-ref, `null`, `undefined`) it returns the raw value
 * untouched — never throwing.
 *
 * Matching uses **strict `===`** with no coercion: `rawValue: 1` (number) will
 * not match `value: "1"` (string).
 *
 * @param fieldPath - The field name to look up in the category's form fields.
 * @param rawValue - The stored raw value to resolve to a label.
 * @param config - The dashboard config keyed by category.
 * @param category - The category whose form fields define the options.
 * @returns The resolved label (string from `name`, or `name.en` / first i18n
 *   value), or the raw value when no label can be resolved.
 *
 * @example
 * // Array options → resolve label
 * resolveFieldDisplayValue("status", "active", config, "members"); // "Active"
 *
 * @example
 * // i18n name → English label
 * // options: [{ value: "active", name: { en: "Active", es: "Activo" } }]
 * resolveFieldDisplayValue("status", "active", config, "members"); // "Active"
 *
 * @example
 * // String-ref options (e.g. options: "roles") → returns raw value, no throw
 * resolveFieldDisplayValue("role", "admin", config, "invites"); // "admin"
 */
function resolveFieldDisplayValue<TValue>(
    /** `undefined` for a column without a value path (matches no field). */
    fieldPath: string | undefined,
    rawValue: TValue,
    config: Readonly<Record<string, ResolverCategoryConfig | undefined>> | null | undefined,
    category: string
): TValue | string {
    if (rawValue == null || !config || !category) return rawValue;
    const formFields = readResolverFields(config[category]);
    if (!formFields) return rawValue;
    const field = formFields.find((f) => f.name === fieldPath);
    if (!field) return rawValue;
    // The only behavioral change vs. the prior local resolvers: a plain
    // null/undefined guard (`if (!field?.options)`) is widened to an array
    // guard so a string-ref `options` (e.g. "roles") no longer crashes on
    // `.find` — it returns the raw value, exactly like an array-miss.
    if (!Array.isArray(field.options)) return rawValue;
    // A bare-string entry has no `value`/`name` (as the property read gave).
    const options: readonly ResolverOptionEntry[] = field.options;
    const option = options.find(
        (o) => (typeof o === "string" ? undefined : o.value) === rawValue
    );
    if (!option) return rawValue;
    const name = typeof option === "string" ? undefined : option.name;
    if (typeof name === "string") return name;
    if (name && typeof name === "object")
        return name.en ?? Object.values(name)[0] ?? rawValue;
    return rawValue;
}

export { resolveFieldDisplayValue };
