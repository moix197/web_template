/**
 * Presentation / navigation parts of a category config: tables, related
 * sections, custom actions, visibility, mirroring, filters, palette.
 */
import type {
    ConfigColor,
    ConfigIcon,
    ConfigIconRef,
    ConfigLiteral,
    ConfigLiteralMap,
    ConfigText,
    LegacyConfigQuirk,
} from "./configCommonTypes";
import type {
    CustomActionValueMappingDef,
    LifecycleHookAction,
    NewItemAction,
    SendNotificationAction,
} from "./configHookTypes";

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** Column renderers TableHover / StackedList / TimelineList implement (else plain text). */
export type ItemsTableColumnType = "badge" | "status" | "date" | "isActive" | "indexValueName" | "quickMenu";

export interface ItemsTableColumnDef {
    /** Column id / fallback header. */
    readonly key: string;
    /** Path of the displayed value on the item (`quickMenu` columns have none). */
    readonly value?: string;
    readonly label?: ConfigText;
    readonly type?: ItemsTableColumnType;
    readonly className?: string;
    /** Text shown before the value (e.g. `"V"` for versions). */
    readonly prefix?: string;
}

/**
 * A column declaring nothing (`{}`): every definition field reads as
 * `undefined`. Only `expensesModels` has one.
 */
export type EmptyItemsTableColumn = LegacyConfigQuirk<
    Readonly<Record<string, never>>,
    "itemsTable.values: [{}] (expensesModels): a column with no key / value / label, rendered as an empty cell"
>;

/** A column: a definition, or a bare value path. */
export type ItemsTableColumn = ItemsTableColumnDef | string | EmptyItemsTableColumn;

export type ItemsTableDisplayMode = "list" | "timeline";

export interface ItemsTableConfig {
    readonly values: readonly ItemsTableColumn[];
    readonly indexValueName?: string;
    readonly displayMode?: ItemsTableDisplayMode;
    readonly allowDisplayModeToggle?: boolean;
    readonly groupBy?: string;
    readonly groupOrder?: readonly string[];
    readonly allowGroupToggle?: boolean;
    readonly highlight?: readonly "latest"[];
    /** Client-side initial row slice. */
    readonly initialLimit?: number;
    /** Server pagination page size (URL-driven). */
    readonly pageSize?: number;
    readonly customActions?: readonly CustomActionDef[];
}

// ---------------------------------------------------------------------------
// Custom actions (itemsTable.customActions, related[].customActions,
// forms.update.headerActions)
// ---------------------------------------------------------------------------

export interface ConfirmModalDef {
    readonly active: boolean;
    readonly titleText?: ConfigText;
    readonly bodyText?: ConfigText;
    readonly confirmText?: ConfigText;
    readonly closeText?: ConfigText;
}

/** Show the action only when the item's `field` matches (checked: equals, in, notEquals). */
export type CustomActionShowWhen =
    | { readonly field: string; readonly equals: ConfigLiteral; readonly in?: undefined; readonly notEquals?: undefined }
    | { readonly field: string; readonly in: readonly ConfigLiteral[]; readonly equals?: undefined; readonly notEquals?: undefined }
    | { readonly field: string; readonly notEquals: ConfigLiteral; readonly equals?: undefined; readonly in?: undefined };

/** Disable the action when a related item matching `matchFields` exists (`shouldDisableAction`). */
export interface CustomActionDisableConditionDef {
    readonly type: "existsInCategory";
    readonly category: string;
    /** Related-item field <- value path (`_id`, `userTenant._id`) or static value. */
    readonly matchFields: Readonly<Record<string, string>>;
}

interface CustomActionBase {
    readonly label?: ConfigText;
    readonly title?: ConfigText;
    readonly popoverText?: ConfigText;
    readonly icon?: ConfigIconRef;
    readonly color?: ConfigColor;
    readonly confirmModal?: ConfirmModalDef;
    readonly showWhen?: CustomActionShowWhen;
    readonly disableCondition?: CustomActionDisableConditionDef | readonly CustomActionDisableConditionDef[];
    /** Overrides label/title/popover while disabled. */
    readonly disabledState?: {
        readonly label?: ConfigText;
        readonly title?: ConfigText;
        readonly popoverText?: ConfigText;
    };
}

/** Set `field` to `value` through the update route. */
export interface UpdateFieldCustomAction extends CustomActionBase {
    readonly actionType: "updateField";
    readonly field: string;
    readonly value: ConfigLiteral;
}

/** POST to `endpoint` with `params` read from the item. */
export interface BackendCustomAction extends CustomActionBase {
    readonly actionType: "backendAction";
    readonly endpoint: string;
    readonly params?: readonly { readonly name: string; readonly fromField: string }[];
    readonly responseAction?: "openInNewTab";
    readonly responseField?: string;
}

export interface DeleteCustomAction extends CustomActionBase {
    readonly actionType: "delete";
}

export interface EditCustomAction extends CustomActionBase {
    readonly actionType: "edit";
}

/** Create an item in `targetCategory` from `customActionHooks[hookType]`. */
export interface HookCustomAction extends CustomActionBase {
    readonly actionType?: undefined;
    readonly hookType: string;
    readonly targetCategory?: string;
    /** Config holding `customActionHooks` (default: the current category). */
    readonly sourceConfig?: string;
}

export type CustomActionDef =
    | UpdateFieldCustomAction
    | BackendCustomAction
    | DeleteCustomAction
    | EditCustomAction
    | HookCustomAction;

/**
 * `customActionHooks[name]`: the client (QuickMenuWithIcons) reads only
 * `valuesToUseForNewItem` and POSTs the result to /api/create.
 */
export type CustomActionHookDef = LegacyConfigQuirk<
    NewItemAction | SendNotificationAction,
    "customActionHooks entries carry hook-action keys (type, category, staticValues, recipients ...) that nothing executes"
> & {
    readonly valuesToUseForNewItem?: readonly CustomActionValueMappingDef[];
};

// ---------------------------------------------------------------------------
// Related sections (forms.update.related)
// ---------------------------------------------------------------------------

export type RelatedCustomComponent = "FileListDisplay" | "SelectionGrid" | "CommentList";

/** Props forwarded to `customComponent` (SelectionGrid / FileListDisplay / CommentList). */
export interface RelatedComponentProps {
    readonly parentScope?: string;
    readonly optionsCategory?: string;
    readonly extraDataCategory?: string;
    /** Filters for the `extraDataCategory` fetch (e.g. `{ status: "connected" }`). */
    readonly extraDataFilters?: Readonly<Record<string, string>>;
    readonly extraIdField?: string;
    readonly itemIdField?: string;
    readonly currentItemField?: string;
    readonly gridCols?: number;
    readonly displayConfig?: {
        readonly titleField: string;
        readonly subtitleField?: string;
        readonly priceField?: string;
        readonly currencyField?: string;
        readonly featuresField?: string | readonly string[];
        readonly badgeField?: string;
    };
    readonly actionConfig?: {
        readonly actionLabel: ConfigText;
        readonly currentLabel?: ConfigText;
        readonly downgradeLabel?: ConfigText;
        readonly endpoint?: string;
        readonly paypalButtonMode?: "subscription";
        readonly usePayPalButton?: boolean;
        readonly requiresExtraSelection?: { readonly displayField: string; readonly label: ConfigText };
    };
}

/** Narrow a related list's items to the ids held in a parent array (`filterArrayByConfig`). */
export interface RelatedArrayFilter {
    readonly arrayField: string;
    readonly arrayIdField: string;
    readonly strategy: "meta" | "relationship" | "field";
    readonly sourceField?: string;
    readonly relationshipConfig?: { readonly from: string; readonly to: string; readonly rel: string };
    readonly fallbackBehavior?: "show_all" | "show_none";
}

/** Parent hooks a child update can trigger (see `forms.update.triggerParentHooks`). */
export interface RelatedParentHooks {
    readonly applyAccessMirroring?: boolean;
    readonly hooks?: readonly LifecycleHookAction[];
}

/**
 * A list of another category's items on the detail page, joined by
 * `item[passedValue] === related[relatedValue]`.
 */
export interface RelatedSectionDef {
    /** Related category. */
    readonly name: string;
    readonly relatedValue?: string;
    readonly passedValue?: string;
    readonly label?: ConfigText;
    readonly sectionTitle?: ConfigText;
    readonly sectionTitleSingular?: ConfigText;
    readonly itemsTable?: ItemsTableConfig;
    readonly customActions?: readonly CustomActionDef[];
    readonly customComponent?: RelatedCustomComponent;
    readonly componentProps?: RelatedComponentProps;
    readonly showAsArrayList?: boolean;
    readonly showAtMain?: boolean;
    readonly showAtMainTop?: boolean;
    readonly showListInput?: boolean;
    readonly useInlineForm?: boolean;
    readonly useDrawerToUpdate?: boolean;
    readonly allowAddNew?: boolean;
    readonly allowDelete?: boolean;
    readonly allowUpload?: boolean;
    readonly hideWhenNestedRelated?: boolean;
    /** Root folder (file lists). */
    readonly rootName?: string;
    /** Extra query params for fetching (spelling is the runtime key). */
    readonly aditionalDataForFetching?: Readonly<Record<string, string>>;
    /** Values merged into items created from this section. */
    readonly additionalDataValues?: ConfigLiteralMap;
    readonly relatedDataFilters?: Readonly<Record<string, readonly string[]>>;
    readonly arrayFilter?: RelatedArrayFilter;
    readonly statusColors?: Readonly<Record<string, ConfigColor>>;
    readonly badgeIndicator?: {
        readonly field: string;
        readonly value: string;
        readonly color: ConfigColor;
        readonly label: ConfigText;
    };
    /** Tabbed group rendering several related sections together. */
    readonly renderGroup?: {
        readonly id: string;
        readonly items: readonly string[];
        readonly label?: ConfigText;
        readonly tabs?: Readonly<Record<string, ConfigText>>;
    };
    /** Id of the `renderGroup` this section is rendered inside. */
    readonly partOfGroup?: string;
    /** Run by a child update's `triggerParentHooks` (`hookName: "onAcceptance"`). */
    readonly onAcceptance?: RelatedParentHooks;
}

/**
 * Child -> parent hook trigger: when `when.field` changes to `when.equals`,
 * run the parent's `related[name = this category][hookName]` hooks.
 */
export interface TriggerParentHooksDef {
    readonly hookName: "onAcceptance";
    readonly parentField: string;
    readonly parentIdField: string;
    readonly when: { readonly field: string; readonly equals: ConfigLiteral };
}

// ---------------------------------------------------------------------------
// Access / visibility
// ---------------------------------------------------------------------------

export interface VisibilityRuleDef {
    readonly allowedRoles?: readonly string[];
    readonly allowCreator?: boolean;
    readonly allowOwner?: boolean;
    readonly allowAssignees?: boolean;
    readonly allowTenantOwner?: boolean;
}

export interface VisibilityConfigDef {
    readonly rules: Readonly<Record<string, VisibilityRuleDef>>;
    readonly availableOptions: readonly string[];
    readonly defaultVisibility?: string;
}

export interface AccessMirroringTargetDef {
    readonly category: string;
    readonly strategy?: "direct" | "indirect";
    readonly relationField?: string;
    readonly matchField?: string;
    readonly childModel?: string;
}

export interface AccessMirroringConfigDef {
    readonly enabled: boolean;
    readonly targets: readonly AccessMirroringTargetDef[];
}

// ---------------------------------------------------------------------------
// Navigation / page behaviour
// ---------------------------------------------------------------------------

export interface NavParentDef {
    readonly key: string;
    readonly label: ConfigText;
    readonly icon?: ConfigIconRef;
    readonly navOrder?: number;
    readonly actions?: readonly { readonly href: string; readonly icon?: ConfigIcon }[];
}

export interface CommandPaletteConfigDef {
    readonly enabled?: boolean;
    readonly showParent?: boolean;
    readonly showSiblings?: boolean;
    readonly maxSiblings?: number;
    readonly parentRelationship?: {
        readonly category: string;
        readonly foreignKey: string;
        readonly parentKey?: string;
    };
}

export interface CategoryFiltersDef {
    /** Show a "filter by member" control. */
    readonly allowFilterByMember?: boolean;
    /** Opt-in "upcoming" filter (see `UpcomingConfig`). */
    readonly upcoming?: { readonly dateField: string; readonly excludeStatuses?: readonly string[] };
}

export interface PostCreationBehaviorDef {
    readonly action: "redirect" | "stay";
    readonly clearForm?: boolean;
    readonly showToast?: boolean;
    readonly delay?: number;
}

/** Replaces the create flow with a backend call (e.g. OAuth connect). */
export interface CreateActionDef {
    readonly actionType: "backendAction";
    readonly endpoint: string;
    readonly label: ConfigText;
    readonly icon?: ConfigIconRef;
    readonly responseAction?: "openInNewTab";
    readonly responseField?: string;
}

/** Per-action API overrides (each an `/api/...` URL). */
export interface DataSourceDef {
    readonly getAll?: string;
    readonly create?: string;
    readonly update?: string;
    readonly delete?: string;
}

export interface OptimisticUpdateDef {
    readonly enabled: boolean;
    readonly retryOnError: boolean;
    readonly debounceMs: number;
}

/**
 * One extraction rule (structurally `@moix197/pdf_handler` `ExtractionPattern`,
 * which depends on helpers and should alias this type).
 */
export interface PdfExtractionPatternDef {
    readonly label: string;
    readonly pattern: RegExp | string;
    readonly targetField: string;
    readonly relatedCategory?: string;
    readonly relatedField?: string;
    readonly transform?: "trim" | "parseDate" | "parseNumber" | "uppercase" | "lowercase" | "slugify" | "none";
    readonly defaultValue?: ConfigLiteral;
    readonly required?: boolean;
}

export interface PdfExtractionDef {
    /** Field holding the uploaded document reference. */
    readonly fieldName: string;
    readonly patterns: readonly PdfExtractionPatternDef[];
}
