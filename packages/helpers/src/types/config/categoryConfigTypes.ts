/**
 * The top-level shape of a category config (apps/base-app/src/data/config)
 * and the registry types used to look configs up. Declare configs with
 * `defineCategoryConfig` so literals are checked (no unknown keys, exact hook
 * / field members) and field names stay literal.
 */
import type {
    ConfigColor,
    ConfigIcon,
    ConfigLiteralMap,
    ConfigText,
    LegacyConfigQuirk,
    RoleAllowLists,
} from "./configCommonTypes";
import type { FieldDef, FieldListSection, ReadFieldDef } from "./configFieldTypes";
import type { HookAction, LifecycleHookAction } from "./configHookTypes";
import type {
    AccessMirroringConfigDef,
    CategoryFiltersDef,
    CommandPaletteConfigDef,
    CreateActionDef,
    CustomActionDef,
    CustomActionHookDef,
    DataSourceDef,
    ItemsTableConfig,
    NavParentDef,
    OptimisticUpdateDef,
    PdfExtractionDef,
    PostCreationBehaviorDef,
    RelatedSectionDef,
    TriggerParentHooksDef,
    VisibilityConfigDef,
} from "./configUiTypes";

/** How list reads are scoped: `related` inherits access from the parent item (`scope` / `scopeId`). */
export type CategoryDataScope = "all" | "related" | "userOnly";

export type CategoryDataDef = {
    /** Category key used by routes, permissions and the model registry. */
    readonly name: string;
    readonly singularName: ConfigText;
    readonly pluralName: ConfigText;
    /**
     * Model key when it differs from `name`: several configs can share one
     * collection (e.g. `discardedEmails` -> `incomingEmails`).
     */
    readonly model?: string;
    /** Config key when the registry key differs (`discardedEmails`). */
    readonly configName?: string;
    readonly icon?: ConfigIcon;
    readonly hideFromNav?: boolean;
    readonly menuPosition?: number;
    readonly navParent?: string;
    readonly navOrder?: number;
    readonly navParentDef?: NavParentDef;
    readonly scope?: CategoryDataScope;
    /** Field holding the owning id for user-scoped reads (`notifications` -> `recipientId`). */
    readonly scopeField?: string;
    /**
     * Stored fields (top-level names) that no form shows, such as a contact's tax id. Reads already leave
     * them out; naming them here also drops filters on them (the read answers as without the filter), so nobody can guess their values.
     */
    readonly privateFields?: readonly string[];
};

/**
 * Category-level role allow-lists, checked by the guards (`CategoryAccessConfig`).
 * A type alias (not an interface) so it stays assignable to auth's indexed slice.
 */
export type CategoryAccessDef = {
    readonly system?: RoleAllowLists;
    readonly tenant?: RoleAllowLists;
};

/** Fields of a create / update form plus repeated sub-document sections. */
export type FormFieldsDef = {
    readonly values?: readonly FieldDef[];
    readonly fieldList?: readonly FieldListSection[];
    readonly arrayList?: readonly FieldListSection[];
};

export type CreateFormDef = FormFieldsDef;

export type UpdateFormDef = FormFieldsDef & {
    /** Run by the update route before the write (`changedFields` gate `triggerFields`). */
    readonly beforeUpdate?: readonly LifecycleHookAction[];
    /** Run by the update route after the write. */
    readonly afterUpdate?: readonly LifecycleHookAction[];
    readonly related?: readonly RelatedSectionDef[];
    /** Actions in the update form header (same descriptors as custom actions). */
    readonly headerActions?: readonly CustomActionDef[];
    readonly hideForm?: boolean;
    readonly triggerParentHooks?: TriggerParentHooksDef;
    /** Lets `isActive` through validation (separate activation toggle). */
    readonly hasSepareteActivationToggle?: boolean;
    readonly activationAccess?: { readonly update?: readonly string[] };
};

export type ReadFormDef = {
    readonly values: readonly ReadFieldDef[];
};

export type CategoryFormsDef = {
    readonly create?:
        | CreateFormDef
        | LegacyConfigQuirk<readonly [], "forms.create: [] (invoices): consumers read forms.create.values, so it behaves as 'no create form'">;
    readonly update?: UpdateFormDef;
    readonly read?: ReadFormDef;
    /** Admin read view (aiEmailDrafts). */
    readonly readFull?: ReadFormDef;
    /**
     * Legacy create-field list: read by `[category]/new/page.tsx` and
     * `InlineCommentForm`; only `transactions` defines it.
     */
    readonly new?: readonly FieldDef[];
    /** Values a new item starts with. */
    readonly defaultValues?: ConfigLiteralMap;
};

/**
 * A category config. The config types are aliases, not interfaces, so they
 * stay assignable to the indexed slices consumers declare (`CategoryAccessConfig`).
 */
export type CategoryConfig = {
    readonly data: CategoryDataDef;
    readonly forms?: CategoryFormsDef;
    readonly itemsTable?: ItemsTableConfig;
    readonly access?: CategoryAccessDef;
    readonly visibility?: VisibilityConfigDef;
    readonly accessMirroring?: AccessMirroringConfigDef;

    /** Create route, before insert (output merged into the new item). */
    readonly beforeNew?: readonly LifecycleHookAction[];
    /** Create route, after insert, inside the create transaction. */
    readonly afterNew?: readonly LifecycleHookAction[];
    /** Delete route, inside the delete transaction; throw to abort. */
    readonly beforeDelete?: readonly LifecycleHookAction[];
    /** `deleteItem` cascades run in the delete transaction, the rest post-commit. */
    readonly afterDelete?: readonly HookAction[];
    /** PDF extract-and-update route, after extraction. */
    readonly afterPdfExtraction?: readonly LifecycleHookAction[];
    // No top-level beforeUpdate / afterUpdate: update hooks live in forms.update.
    /** Client-side "create from item" actions referenced by `hookType`. */
    readonly customActionHooks?: Readonly<Record<string, CustomActionHookDef>>;
    readonly pdfExtraction?: PdfExtractionDef;

    readonly dataSource?: DataSourceDef;
    /** Filter applied on first load of the list page (Mongo-style values allowed). */
    readonly defaultFilters?: ConfigLiteralMap;
    readonly filters?: CategoryFiltersDef;
    readonly commandPaletteConfig?: CommandPaletteConfigDef;
    readonly views?: { readonly enabled: boolean };
    readonly statusColors?: Readonly<Record<string, ConfigColor>>;
    readonly postCreationBehavior?: PostCreationBehaviorDef;
    readonly preventNewItemFromCategoryPage?: boolean;
    readonly createAction?: CreateActionDef;
    readonly allowCreateInBulk?: boolean;
    readonly optimisticUpdate?: OptimisticUpdateDef;
    /** false: no websocket broadcasts on writes (private per-user categories). */
    readonly broadcastOnUpdate?: boolean;
    /** Reject /api/bulkUpdate (`assertBulkUpdateAllowed`). */
    readonly disableBulkUpdate?: boolean;
    /** Reject /api/delete for everyone, whatever their permissions: records to keep. */
    readonly preventDelete?: true;
    readonly requireMembershipToUpdate?: boolean;
    readonly skipRoleCheckForCreate?: boolean;
    /** false: creatable without an active tenant (bootstrap categories only). */
    readonly requiresActiveTenant?: boolean;
};

// ---------------------------------------------------------------------------
// Client (role-filtered) configs
// ---------------------------------------------------------------------------

/** CRUD flags for one permission scope (a category name). */
export interface ScopedCrudFlags {
    readonly create: boolean;
    readonly read: boolean;
    readonly update: boolean;
    readonly delete: boolean;
}

/** Scope (category name) -> CRUD flags; a scope the role has no grant in is absent. */
export type ScopedCategoryPermissions = Readonly<Partial<Record<string, ScopedCrudFlags>>>;

/**
 * A category config as the dashboard receives it: role-filtered by the
 * server (`filterConfigsForUser`, `@moix197/auth`), which adds `perm`.
 * Static configs never declare `perm`. A category the role cannot see
 * arrives as a placeholder holding only
 * `data: { hideFromNav: true, hasNoPermissions: true }` (no `perm`).
 */
export type ClientCategoryConfig = Omit<CategoryConfig, "data"> & {
    readonly data: CategoryDataDef & { readonly hasNoPermissions?: boolean };
    readonly perm?: ScopedCategoryPermissions;
};

/** Registry key -> role-filtered config (the dashboard context's `config`). */
export type ClientCategoryConfigMap = Readonly<Partial<Record<string, ClientCategoryConfig>>>;

// ---------------------------------------------------------------------------
// Registry / lookup
// ---------------------------------------------------------------------------

/** Registry key -> config. Lookups may miss, so entries read as `CategoryConfig | undefined`. */
export type CategoryConfigMap = Readonly<Partial<Record<string, CategoryConfig>>>;

/**
 * `dashboardConfig` shape (configs.ts): `common` categories plus one map per
 * industry. A registry key can differ from `data.name` (key `visits`,
 * name `clinic_visits`).
 */
export type IndustryConfigRegistry = Readonly<Record<string, CategoryConfigMap>> & {
    readonly common: CategoryConfigMap;
};

/** `getConfigByCategory(industry)`: `common` overlaid with the industry's map. */
export type ResolveIndustryConfigs = (industry: string | null | undefined) => CategoryConfigMap;

/** Engine callback (`runConfigActions` `getConfigByCategoryCb`). */
export type GetCategoryConfig = (category: string, industry?: string) => CategoryConfig | undefined;

// ---------------------------------------------------------------------------
// Literal helpers
// ---------------------------------------------------------------------------

type PropOf<T, K extends PropertyKey> = T extends { readonly [P in K]?: infer V } ? V : never;

type NamesIn<TList> = TList extends readonly (infer E)[]
    ? E extends { readonly name: infer N extends string }
        ? N
        : never
    : never;

type FormFieldNames<TForm> =
    | NamesIn<PropOf<TForm, "values">>
    | NamesIn<PropOf<TForm, "fieldList">>
    | NamesIn<PropOf<TForm, "arrayList">>;

/**
 * Field names a config declares in its create / update / read forms (and
 * section names), as literals when the config was declared with
 * `defineCategoryConfig`; `string` for a widened `CategoryConfig`.
 */
export type ConfigFieldName<TConfig extends CategoryConfig> =
    | FormFieldNames<PropOf<PropOf<TConfig, "forms">, "create">>
    | FormFieldNames<PropOf<PropOf<TConfig, "forms">, "update">>
    | FormFieldNames<PropOf<PropOf<TConfig, "forms">, "read">>;

// ---------------------------------------------------------------------------
// Exactness check used by defineCategoryConfig
// ---------------------------------------------------------------------------

type MatchingMembers<T, S> = S extends unknown ? (T extends S ? S : never) : never;
/** The members of union `S` that `T` is assignable to (all of `S` when none is). */
type NarrowTo<T, S> = [MatchingMembers<T, S>] extends [never] ? S : MatchingMembers<T, S>;
type KeysOfUnion<S> = S extends unknown ? keyof S : never;
type PropOfUnion<S, K extends PropertyKey> = S extends unknown ? (K extends keyof S ? S[K] : never) : never;
type ElementOf<S> = S extends readonly (infer E)[] ? E : never;

type ObjectExtraKeyPaths<T, S, TPath extends string> = {
    [K in keyof T & string]: K extends KeysOfUnion<S>
        ? ExtraKeyPaths<T[K], Exclude<PropOfUnion<S, K>, undefined>, `${TPath}.${K}`>
        : `${TPath}.${K}`;
}[keyof T & string];

type ArrayExtraKeyPaths<T extends readonly unknown[], S, TPath extends string> = {
    [I in keyof T & `${number}`]: ExtraKeyPaths<T[I], S, `${TPath}[${I}]`>;
}[keyof T & `${number}`];

/**
 * Paths (e.g. `".forms.update.related[0].sectionTItleSingular"`) of keys in
 * `T` that the matching member(s) of `S` do not declare, recursively through
 * objects, tuples and union members. `never` when `T` has no unknown key.
 * Only literal shapes are walked (widened arrays / index signatures stop the
 * walk), so a recursive type such as `ConfigLiteral` cannot loop.
 */
export type ExtraKeyPaths<T, S, TPath extends string = ""> = T extends (...args: never[]) => unknown
    ? never
    : T extends RegExp | Date
      ? never
      : T extends readonly unknown[]
        ? number extends T["length"]
            ? never // not a literal tuple (widened type): nothing to check
            : ArrayExtraKeyPaths<T, ElementOf<NarrowTo<T, S>>, TPath>
        : T extends object
          ? string extends keyof T
              ? never // index signature (widened type): nothing to check
              : ObjectExtraKeyPaths<T, NarrowTo<T, S>, TPath>
          : never;

/**
 * `unknown` when `T` declares only keys of `S`; otherwise an object type
 * whose required `unknownConfigKeys` property names the offending paths, so
 * `T & RejectExtraKeys<T, S>` fails with those paths in the message.
 */
export type RejectExtraKeys<T, S> = [ExtraKeyPaths<T, S>] extends [never]
    ? unknown
    : { readonly unknownConfigKeys: ExtraKeyPaths<T, S> & string };
