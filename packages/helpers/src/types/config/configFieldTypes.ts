/**
 * Form field definitions of a category config (`forms.<form>.values`,
 * `fieldList` / `arrayList` sections). `FieldDef` is a discriminated union on
 * `type`; narrow with `switch (field.type)` or `isFieldOfType`.
 *
 * Grounded in the live configs (apps/base-app/src/data/config) and in what
 * the renderers (`@moix197/forms` BasicForm) and `@moix197/validation` read.
 */
import type { ConfigKeyValuePath, ConfigText, RoleAllowLists, StatusTransitionMap } from "./configCommonTypes";
import type { HookAction } from "./configHookTypes";
import type { ItemsTableConfig } from "./configUiTypes";

/**
 * Rule names `@moix197/validation` implements (the keys of its rule registry,
 * which `satisfies Record<ValidationRuleName, ...>`). Owned
 * here because validation depends on helpers, not the other way round.
 */
export const VALIDATION_RULE_NAMES = [
    "name",
    "logo",
    "accountName",
    "totalAmount",
    "amount",
    "integer",
    "text",
    "richText",
    "textAllowEmptyString",
    "parts",
    "number",
    "letters",
    "lettersAllowEmptyString",
    "relativeURL",
    "email",
    "date",
    "launch",
    "end",
    "paymentMethods",
    "boolean",
    "title",
    "redeem",
    "price",
    "discount",
    "target",
    "tiers",
    "vault",
    "type",
    "vesting",
    "content",
    "initialAmount",
    "teamId",
    "vaultId",
    "objectId",
    "availableAmount",
    "toBuyAmount",
    "lockedAmount",
    "status",
    "object",
    "apiCredential",
    "fileObject",
    "mentionsArray",
] as const;

export type ValidationRuleName = (typeof VALIDATION_RULE_NAMES)[number];

/** Per-field role allow-lists, e.g. `{ update: ["owner"] }` (read by the guards). */
export type FieldAccess = RoleAllowLists;

/** A select option: `{ value, name }` (name may be localized) or a bare string. */
export type FieldOption =
    | string
    | { readonly value: string | boolean; readonly name: ConfigText };

/**
 * Options of a select-like field: a static list, or the name of a category /
 * option source resolved at runtime (e.g. `"contacts"`, `"roles"`).
 */
export type FieldOptions = readonly FieldOption[] | string;

/** Filter applied to runtime-loaded options: keep items whose `key` equals `value`. */
export interface FieldOptionsFilter {
    readonly key: string;
    readonly value: string;
}

/** Value a field starts with in the create form. */
export type FieldDefaultValue = string | number | boolean;

/** Calculations `CalculatedNumberInput` implements. */
export type FieldCalculation = "priceWithTaxAndDiscount" | "priceWithTaxDiscountAndQuantity";

/** Calculation parameter -> form field it reads. */
export interface FieldCalculationFields {
    readonly basePrice: string;
    readonly tax: string;
    readonly discount: string;
    readonly currency?: string;
    readonly quantity?: string;
}

interface FieldBase<TType extends string> {
    /** Stored field name; dot paths address nested fields (`couple.partnerA`). */
    readonly name: string;
    readonly type: TType;
    readonly validation: ValidationRuleName;
    readonly label?: ConfigText;
    readonly placeholder?: ConfigText;
    readonly helperText?: ConfigText;
    /** Defaults to true (validation treats `undefined` as required). */
    readonly required?: boolean;
    readonly disabled?: boolean;
    readonly defaultValue?: FieldDefaultValue;
    readonly access?: FieldAccess;
    /**
     * Update form only: the stored value never reaches the client. Reads answer
     * `{}` plus `<name>Set` flags; an update writes only the sub-values typed
     * (radio children whose `parentName` is this field). For stored secrets.
     */
    readonly writeOnly?: true;
}

interface SelectLikeFieldProps {
    readonly options?: FieldOptions;
    readonly optionsFilter?: FieldOptionsFilter;
    /** Option property stored as the value (runtime options). */
    readonly keyToUseAsValue?: string;
    /** Option property shown as the label (runtime options). */
    readonly keyToDisplay?: string;
    /** Copy option properties into sibling fields on select. */
    readonly setExtraValueFromOptions?: readonly ConfigKeyValuePath[];
    /** UI-side transition filter (the server enforces `validateStatusTransition`). */
    readonly allowedTransitions?: StatusTransitionMap;
    /** Offer "add new" for runtime option sources. */
    readonly allowAddNew?: boolean;
}

export interface TextFieldDef extends FieldBase<"text"> {}

export interface NumberFieldDef extends FieldBase<"number"> {}

export interface TextareaFieldDef extends FieldBase<"textarea"> {
    readonly maxLength?: number;
}

export interface SelectFieldDef extends FieldBase<"select">, SelectLikeFieldProps {}

export interface SearchableSelectFieldDef extends FieldBase<"searchableSelect">, SelectLikeFieldProps {
    readonly useDrawerToUpdate?: boolean;
}

export interface MultiSearchableSelectFieldDef extends FieldBase<"multiSearchableSelect">, SelectLikeFieldProps {}

export interface DateFieldDef extends FieldBase<"date"> {
    readonly includeTime?: boolean;
    readonly dateView?: "full" | "month" | "year" | "month-year";
    readonly minDate?: Date;
    readonly maxDate?: Date;
    readonly autoHide?: boolean;
    readonly weekStart?: number;
}

export interface CalculatedFieldDef extends FieldBase<"calculated"> {
    readonly calculation: FieldCalculation;
    readonly calculationFields: FieldCalculationFields;
}

export interface HiddenFieldDef extends FieldBase<"hidden"> {}

export interface CheckboxFieldDef extends FieldBase<"checkbox"> {}

/** Free-form object, checked by the `object` rule (NoSQL / prototype-pollution safe). */
export interface ObjectFieldDef extends FieldBase<"object"> {
    /** Max nesting depth below the root (validation default 3). */
    readonly maxDepth?: number;
    /** Allow arrays of safe values (validation default false). */
    readonly allowArrays?: boolean;
}

/** Document upload stored in the file explorer under `rootName/<parentId>/documentFolder`. */
export interface FileFieldDef extends FieldBase<"file"> {
    readonly rootName: string;
    /** Path on the edited item holding the parent id (usually `"_id"`). */
    readonly parentId: string;
    readonly documentFolder: string;
    /** Path on the edited item holding the tenant id. */
    readonly tenantId: string;
    readonly allowedTypes?: readonly string[];
    readonly enablePdfExtraction?: boolean;
}

export interface MultiValueFieldDef extends FieldBase<"multiValue"> {
    readonly options?: FieldOptions;
    /** Category fetched for the value list (`InputMultiValue`; no live config sets it). */
    readonly getOptions?: string;
    /** Rule applied to each typed value (`InputMultiValue`; no live config sets it). */
    readonly multiValueValidation?: string;
}

/** A credential sub-field of a radio child group (no `type`: rendered as text). */
export interface RadioChildFieldDef {
    readonly name: string;
    readonly validation: ValidationRuleName;
    readonly label?: ConfigText;
    /** Stored under `<parentName>.<name>`. */
    readonly parentName?: string;
}

/** Fields shown when the radio value equals `launchValue`. */
export interface RadioChildGroup {
    readonly launchValue: string;
    readonly values: readonly RadioChildFieldDef[];
}

/** Radio group; its value is fixed in the update form (no `validation`). */
export interface RadioFieldDef extends Omit<FieldBase<"radio">, "validation"> {
    readonly validation?: ValidationRuleName;
    readonly options: readonly FieldOption[];
    readonly children?: readonly RadioChildGroup[];
}

/** Value copied from another field (`setFrom`) instead of typed in. */
export interface SetFromExistingFieldDef extends FieldBase<"setFromExistingField"> {
    readonly setFrom?: string;
}

/** Rich text editor (book pages). */
export interface TextEditorFieldDef extends FieldBase<"texteditor"> {
    readonly imageCategory?: string;
    readonly useItemIdAsImageParent?: boolean;
}

/** Image picker (file explorer modal). */
export interface ImageFieldDef extends FieldBase<"image"> {
    readonly imageCategory?: string;
    readonly isOpenModal?: boolean;
    readonly useItemIdAsImageParent?: boolean;
}

/** Status toggle; `statusLabels` are the [on, off, ...] values it cycles. */
export interface UpdateToggleFieldDef extends FieldBase<"updateToggle"> {
    readonly statusLabels: readonly string[];
}

/** A create / update form field. Discriminated on `type`. */
export type FieldDef =
    | TextFieldDef
    | NumberFieldDef
    | TextareaFieldDef
    | SelectFieldDef
    | SearchableSelectFieldDef
    | MultiSearchableSelectFieldDef
    | DateFieldDef
    | CalculatedFieldDef
    | HiddenFieldDef
    | CheckboxFieldDef
    | ObjectFieldDef
    | FileFieldDef
    | MultiValueFieldDef
    | RadioFieldDef
    | SetFromExistingFieldDef
    | TextEditorFieldDef
    | ImageFieldDef
    | UpdateToggleFieldDef;

export type FieldType = FieldDef["type"];

/** The field member for one `type`. */
export type FieldDefOfType<TType extends FieldType> = Extract<FieldDef, { type: TType }>;

/** A select option as validation reads it (`FieldOption` is assignable). */
export type ValidatedFieldOption = string | { readonly value: string | boolean; readonly name?: unknown };

/**
 * The slice of a field `@moix197/validation` reads (its input contract).
 * Every `FieldDef` satisfies it.
 * `validation` is `string` here because validation is a runtime boundary: an
 * unknown or missing rule (a radio, fixed in the update form) is reported
 * ("Missing validation rules"), not trusted; configs are held to
 * `ValidationRuleName` by `FieldDef`.
 */
export interface ValidatedFieldDef {
    readonly name: string;
    readonly validation?: string;
    readonly required?: boolean;
    readonly type?: string;
    /** Only `value` is checked; the label is not read. */
    readonly options?: readonly ValidatedFieldOption[] | string;
    readonly maxDepth?: number;
    readonly allowArrays?: boolean;
}

/**
 * A read-form entry (`forms.read.values`): which stored fields are returned
 * for display / edit hydration. Display metadata is optional.
 */
export interface ReadFieldDef {
    readonly name: string;
    readonly label?: ConfigText;
    readonly type?: FieldType;
    readonly validation?: ValidationRuleName;
    readonly options?: FieldOptions;
}

/**
 * A repeated sub-document section of a form (`fieldList` / `arrayList`): an
 * array field `name` whose items use `values`. Section hooks run per changed
 * item (`runFieldListHooks`): `beforeNew` on create, `beforeUpdate` on update.
 */
export interface FieldListSection {
    readonly name: string;
    readonly values: readonly FieldDef[];
    readonly sectionTitle?: ConfigText;
    readonly sectionTitleSingular?: ConfigText;
    readonly useDrawerToUpdate?: boolean;
    readonly itemsTable?: ItemsTableConfig;
    /** Lets `isActive` through validation for this section's items. */
    readonly hasSepareteActivationToggle?: boolean;
    readonly beforeNew?: readonly HookAction[];
    readonly beforeUpdate?: readonly HookAction[];
}

/** Type guard for one field member. */
export function isFieldOfType<TType extends FieldType>(
    field: FieldDef,
    type: TType,
): field is FieldDefOfType<TType> {
    return field.type === type;
}
