import type {
    AutoSaveResponse,
    ConfigText,
    DataRecord,
    FieldDef,
    FieldType,
    LocalizedText,
    RadioChildFieldDef,
    CustomActionDef,
    RelatedSectionDef,
} from "@moix197/helpers";

/** Form values: field names (dot paths for nested fields) to values. */
export type FormValues = DataRecord;

/**
 * Sets one field of the form state. Method-style so setters typed for one
 * value (`Dispatch<SetStateAction<string>>`, `(value: string) => void`) stay
 * assignable, as in `@moix197/validation`'s validators.
 */
export type FormSetter = { bivarianceHack(value: unknown): void }["bivarianceHack"];

/** Setters keyed by field name. */
export type FormSetters = Record<string, FormSetter>;

/** Submit / auto-save callback the form owner provides. */
export type AutoSaveCallback = (data: DataRecord) => Promise<AutoSaveResponse>;

/** Reads the current value of another form field (calculated-field dependencies). */
export type CalculatedValueGetter = (fieldName: string) => unknown;

/**
 * A config value after `resolveConfigLocales` ran: every `{ en, es }` text is
 * a plain string. The dashboard resolves each config before a form renders it.
 */
export type Resolved<T> = T extends LocalizedText
    ? string
    : T extends Date
      ? T
      : T extends abstract new (...args: never[]) => unknown
        ? T
        : T extends (...args: never[]) => unknown
          ? T
      : T extends readonly (infer Item)[]
        ? readonly Resolved<Item>[]
        : T extends object
          ? { [Key in keyof T]: Resolved<T[Key]> }
          : T;

/** A form field as the forms receive it (locale texts already resolved). */
export type ResolvedFieldDef = Resolved<FieldDef>;

/** The resolved field member for one `type`. */
export type ResolvedFieldDefOfType<TType extends FieldType> = Extract<
    ResolvedFieldDef,
    { type: TType }
>;

/** A runtime option row (records from a category) or a static option. */
export type OptionRow = DataRecord;

/** A synchronous text validator from `@moix197/validation` (`err` marks invalid input). */
export type FieldValidatorFn = (
    value: string,
    ...context: unknown[]
) => { err: boolean; message?: string };

/** A sub-field shown under a radio / toggle value (rendered as an `InputText` child). */
export interface ChildInputFieldDef extends Resolved<RadioChildFieldDef> {
    /** Not part of the shared radio child type: no live config sets it, the input falls back to text. */
    readonly type?: string;
    /** Not part of the shared radio child type: no live config sets it. */
    readonly placeholder?: string;
    readonly toolTipData?: string;
}

/** A select option: a bare value or a record (static `{ value, name }` or a runtime category row). */
export type OptionItem = string | OptionRow;

/** Options of a select-like field: a static list, or a category name resolved at runtime. */
export type SelectOptions = readonly OptionItem[] | string;

/**
 * The slice of a category config the forms read (resolved: texts are plain
 * strings). `Record<string, any>` registries from the dashboard assign to it.
 */
export interface FormsCategoryConfig {
    readonly data?: { readonly singularName?: ConfigText; readonly pluralName?: ConfigText };
    readonly forms?: {
        readonly create?: { readonly values?: readonly ResolvedFieldDef[] };
        readonly update?: {
            readonly values?: readonly ResolvedFieldDef[];
            readonly fieldList?: readonly unknown[];
        };
    };
}

/** Category name -> config, as the dashboard hands it to forms. */
export type FormsConfigMap = Readonly<Partial<Record<string, FormsCategoryConfig>>>;

/** The form description a drawer / inline form receives (a category's `update` form or a section). */
export interface FormUpdateValues {
    readonly name?: string;
    readonly values?: readonly ResolvedFieldDef[];
    readonly hasSepareteActivationToggle?: boolean;
    readonly activationList?: unknown[];
}

/** A related-items section as the list inputs render it (texts resolved). */
export type RelatedListSection = Omit<Resolved<RelatedSectionDef>, "label"> & {
    /** Plain text once resolved; the list inputs still accept a locale map. */
    readonly label?: ConfigText;
    /** Tab title in a grouped list (falls back to `label`). */
    readonly tabLabel?: string;
};

/** A group of related lists shown as tabs in one modal. */
export interface RelatedListGroup {
    readonly name?: string;
    readonly label?: string;
    readonly lists?: readonly RelatedListSection[];
}

/** A related-list action button (texts resolved). */
export type RelatedListAction = Resolved<CustomActionDef>;

/** One row of a related list. */
export interface RelatedItemRow extends DataRecord {
    _id: string;
}
