import type {
    ConfigIconRef,
    CustomActionDef,
    CustomActionHookDef,
    DataRecord,
    IdLike,
    ResolvedConfigTexts,
} from "@moix197/helpers";

/** A config custom action with its texts already resolved to the active locale. */
export type ResolvedCustomAction = ResolvedConfigTexts<CustomActionDef>;

/** An action defined in code: runs `onClick` with the row. */
export interface CodeCustomAction {
    readonly label?: string;
    readonly title?: string;
    readonly popoverText?: string;
    readonly icon?: ConfigIconRef;
    readonly onClick: (item: DataRecord, index: number) => Promise<void> | void;
    readonly actionType?: undefined;
    readonly confirmModal?: undefined;
    readonly disabledState?: undefined;
    readonly disableCondition?: undefined;
    readonly showWhen?: undefined;
}

/** What a row quick menu accepts as an extra action. */
export type QuickMenuAction = ResolvedCustomAction | CodeCustomAction;

/** A row as the quick menu and custom actions see it. */
export type ActionItem = DataRecord & { _id?: IdLike };

/** The parts of a (locale-resolved) category config the quick menu reads. */
export interface QuickMenuCategoryConfig {
    readonly forms?: {
        readonly update?: {
            readonly values?: readonly {
                readonly disabled?: boolean;
                readonly readOnly?: boolean;
            }[];
        };
    };
    readonly customActionHooks?: Readonly<Record<string, CustomActionHookDef | undefined>>;
}

export type QuickMenuConfig = Readonly<Record<string, QuickMenuCategoryConfig | undefined>>;
