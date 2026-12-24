/**
 * What core needs from the app-owned `@moix197/product`. Core owns these types.
 * A field added later must be optional, so an app that does not set it still builds.
 */
import type { Model, Schema, Types } from "mongoose";
import type { AiIntent } from "./aiEmailTypes";
import type { ConfigIcon, ConfigLiteralMap, ConfigText, FieldListSection, FieldOption, LocalizedText, ValidationRuleName } from "./config";
import type { IndustryDefinition, IndustryFeature, IndustryRoleSource, IndustryVisibility } from "./industryTypes";

export interface ProductBrand {
    /** The app's name: sign-in page, dashboard, emails and the installed app. */
    readonly name: string;
    /** Browser tab title of pages without their own. */
    readonly title: string;
    /** Search-result text of pages without their own. */
    readonly description: string;
    /** Short description of the installed app. */
    readonly tagline: string;
    /** Browser and installed-app bar (hex). */
    readonly themeColor: string;
    /** Installed-app splash screen (hex). */
    readonly backgroundColor: string;
    /** Buttons and links in emails (6-digit hex); blue when not set. */
    readonly emailColor?: string;
}

/** The panel next to the sign-in form. Each text is plain, or one per language (`{ en, es }`). */
export interface ProductSignInPanel {
    readonly title: ConfigText;
    readonly subtitle: ConfigText;
    readonly features: readonly {
        readonly icon: ConfigIcon;
        readonly title: ConfigText;
        readonly description: ConfigText;
    }[];
}

/** Texts of one language, and its name when the app adds it. */
export interface ProductLanguage {
    /** Shown in the language menus. Needed for a language core does not have. */
    readonly name?: string;
    /** By path in core's dictionary (`packages/i18n/src/uiStrings.ts`): `"common.save"`. What is left out shows core's text, in English for an added language. */
    readonly texts: Readonly<Record<string, string>>;
}

/**
 * An industry of the app's own: core's shape, with these defaults. It gets the
 * standard owner / member / viewer roles, plus the ones `server.ts` adds, or
 * only the ones of its own set (`roles: "custom"`). Core builds each category's data model from its forms, or from `models` in `server.ts`.
 */
export interface ProductIndustry extends Omit<IndustryDefinition, "roles" | "visibility" | "generatedModels"> {
    /** `"public"` when left out: people can choose it for a new workspace. */
    readonly visibility?: IndustryVisibility;
    /** `"custom"` when `roleSets` in `server.ts` lists all its roles, the owner included. `"standard"` when left out. */
    readonly roles?: IndustryRoleSource;
}

/** A simple field the app adds to a core category: stored, in its forms, and shown to whoever may read the item. */
export interface ProductCategoryField {
    /** A new name: not one the category already has, no dots. */
    readonly name: string;
    readonly label: LocalizedText;
    readonly type: "text" | "textarea" | "number" | "checkbox" | "date" | "select";
    readonly validation: ValidationRuleName;
    /** Off when left out: items saved before the field existed do not have it. */
    readonly required?: boolean;
    readonly placeholder?: LocalizedText;
    readonly helperText?: LocalizedText;
    /** For `select`. */
    readonly options?: readonly Exclude<FieldOption, string>[];
    /** Also a column of the list. */
    readonly inTable?: boolean;
}

/** What an app may change in one field of a core category. */
export interface ProductFieldChange {
    readonly label?: LocalizedText;
    readonly placeholder?: LocalizedText;
    readonly helperText?: LocalizedText;
    readonly required?: true;
    /** More choices, after core's, of a `select` with a fixed list. Not for billing, credential, history, membership or account records. */
    readonly addOptions?: readonly Exclude<FieldOption, string>[];
}

/** What an app may change in a core category. Everything else stays as core has it. */
export interface ProductCategoryChange {
    readonly singularName?: LocalizedText;
    readonly pluralName?: LocalizedText;
    /** Hidden categories stay reachable for whoever has the right. */
    readonly hideFromNav?: true;
    /** By field name, in every form and list of the category. */
    readonly fields?: Readonly<Record<string, ProductFieldChange>>;
    /** The same, in one form only. It comes on top of `fields`. */
    readonly formFields?: Readonly<Partial<Record<"create" | "update", Readonly<Record<string, ProductFieldChange>>>>>;
    /** Not for billing, credential, history, membership or account records. */
    readonly addFields?: readonly ProductCategoryField[];
}

/** What the first plan sold on a record creates: one item for each entry of a list of the plan. */
export interface ProductPlanCreate {
    /** The `name` of one of `planLists`. */
    readonly list: string;
    /** One of the app's categories. Its `beforeNew` does not run, its `afterNew` does. */
    readonly category: string;
    /** The new item's field, then the entry's (`{ kind: "kind" }`). */
    readonly entryValues: Readonly<Record<string, string>>;
    readonly staticValues?: ConfigLiteralMap;
    /** The entry's field that says how many to create. */
    readonly repeatBy?: string;
    /** Also store who applied the plan and when (`appliedBy`, `appliedByDisplay`, `appliedAt`). */
    readonly keepAppliedBy?: true;
}

/**
 * Plans, expenses and add-ons sold on a record of the app (`applied_plans`,
 * `applied_expenses`, `addons`, `applied_addons`). Core sets the record, the
 * workspace and `projectTitle` (the record's `title`) on what it creates.
 */
export interface ProductExtras {
    /** The app's categories they can be sold on; the first is the usual one. Stored with each, so never rename one. The server refuses any other. */
    readonly parents: readonly string[];
    /** List sections added to a plan's form. What each stores goes in `planFields` of `server.ts`. */
    readonly planLists?: readonly FieldListSection[];
    /** In the order they are created. */
    readonly planCreates?: readonly ProductPlanCreate[];
}

/** One feature, any of a list, or `"none"` when the route is always available. */
export type RouteFeature = IndustryFeature | readonly IndustryFeature[] | "none";

/**
 * Settings core reads in the browser and on the server (`@moix197/product`).
 * Nothing secret. Leave out what the app does not need.
 */
export interface ProductSettings {
    readonly industries?: readonly ProductIndustry[];
    /** By the category's name in core's `basicConfigs` (`contacts`). Startup fails when core no longer has it. */
    readonly categoryChanges?: Readonly<Record<string, ProductCategoryChange>>;
    /** Without it, plans, expenses and add-ons cannot be sold on a record: the four categories are hidden and refused. */
    readonly extras?: ProductExtras;
    /**
     * The feature each API route needs, by its folder under `api/product/`
     * (`"visits/[id]": "none"`). A route that is not listed answers 404.
     */
    readonly routes?: Readonly<Record<string, RouteFeature>>;
    /** Languages to add (`fr`), or core texts to replace (`en`, `es`). */
    readonly languages?: Readonly<Record<string, ProductLanguage>>;
}

/** A public page of the app's own, for search engines. */
export interface ProductSitemapEntry {
    readonly path: `/${string}`;
    readonly changeFrequency?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
    /** 0 to 1. */
    readonly priority?: number;
}

/**
 * An environment variable the app needs. It adds to core's checks and cannot
 * switch one off. An error stops startup in production and is a warning elsewhere.
 */
export interface ProductEnvRule {
    readonly name: string;
    /** Report it when it is not set. */
    readonly required?: boolean;
    /** Report it when it is set to something else. */
    readonly pattern?: RegExp;
    /** Why it is needed, or what it should look like. Shown in the report; the value never is. */
    readonly message: string;
}

/**
 * What a category stores, when its forms use fields core cannot build a model
 * from (lists, nested values, files). Core adds the workspace, the number, the
 * dates and their indexes.
 */
export interface ProductModel {
    /** A Mongoose schema definition; types by name (`"String"`, `"ObjectId"`) need no import. Name every field inside a list too: one left out is not saved. */
    readonly fields: Readonly<Record<string, unknown>>;
    /** Always per workspace: `unique` means unique in one workspace. */
    readonly indexes?: readonly { readonly fields: Readonly<Record<string, 1 | -1>>; readonly unique?: boolean }[];
}

/** What core lends a finished model. */
export interface ProductModelTools {
    /** The next number of a category in one workspace, for a model that numbers its items (`seqId`). */
    readonly nextSeqId: (tenantId: Types.ObjectId, category: string) => Promise<number>;
    /** Forms send "" for an optional record nobody picked. Call it on the schema so that is stored as none instead of refused. */
    readonly acceptUnpickedRecords: <TDoc>(schema: Schema<TDoc>) => void;
}

/** A Mongoose model of any document. Core reads its schema and collection, and refuses to start when they are not safe. */
export type ProductBuiltModel = Pick<Model<never>, "modelName" | "collection">;

/**
 * Builds a whole Mongoose model, for a category that needs its own hooks,
 * methods or collection name; `ProductModel` is enough for the rest. Core adds
 * nothing to it: it must have a required `tenantId`, an index that starts with
 * it, and start every unique index with it.
 */
export type ProductFinishedModel = (tools: ProductModelTools) => ProductBuiltModel;

/**
 * What a job or a migration works with. It runs for no one in particular, so
 * nothing limits it to one workspace: put `tenantId` in every read and write.
 */
export interface ProductTaskContext {
    /** The Mongoose model of a category (`"visits"`). Throws when there is none. */
    readonly model: (category: string) => Model<Record<string, unknown>>;
    /** All of them, for the helpers of `@moix197/db/server`. */
    readonly models: Readonly<Record<string, Model<Record<string, unknown>>>>;
}

/** The fields a role may use: `["*"]` for all, never empty. By parent category for items that hang from another (`comments`). */
export type ProductFieldList = readonly string[] | Readonly<Record<string, readonly string[]>>;

/**
 * A role people of one industry can have, next to core's. It can work with the
 * industry's own categories and core's everyday ones, and read the workspace
 * and its members. Billing, credentials, history, invites and managing members
 * stay with core's roles; asking for one stops startup.
 */
export interface ProductRole {
    /** Stored with each member, so do not rename it. Not a name core uses. */
    readonly key: string;
    readonly label: string;
    /** More than 0 and less than the owner's 100; member is 50, viewer 10. Members manage only those ranked at or below them. */
    readonly rank: number;
    /** Other roles of the industry whose rights it also has. */
    readonly inherits?: readonly string[];
    /** `"visits:read"`, `"visits:*"`. What is not listed is refused, except reading its own notifications and marking them as read. The dashboard needs `"tenants:read"` and `"userTenants:read"`, or `"userTenants:readOwn"` for someone who must not see the other members. */
    readonly permissions: readonly string[];
    /** The only fields it may use, by category and action. */
    readonly fieldPermissions?: Readonly<Record<string, Readonly<Partial<Record<"create" | "read" | "update" | "delete", ProductFieldList>>>>>;
    /** Categories where it sees every item, not only those it takes part in. */
    readonly globalVisibility?: readonly string[];
}

/** Work the app repeats on a schedule. */
export interface ProductJob {
    /** Lowercase words joined by `-`. */
    readonly name: string;
    /** Cron, in UTC (`"0 6 * * *"`). */
    readonly schedule: string;
    /** May run again after a failure or a restart: running twice must do no harm. */
    readonly run: (context: ProductTaskContext) => Promise<void>;
}

/**
 * A change to stored data, made once per database when the app starts, after
 * core's own. It must finish well within 5 minutes (after that another instance
 * may start it again), do no harm if it runs twice, and suit the release still
 * running. Never edit, rename or remove one that shipped: add another.
 */
export interface ProductMigration {
    /** `product-2026-01-31-what-it-does`; the prefix is required. */
    readonly id: string;
    readonly up: (context: ProductTaskContext) => Promise<void>;
}

/**
 * A paid plan the app sells to its workspaces. A start creates the listed plans whose `code` is missing and never
 * changes an existing one: price and texts are changed in the dashboard. A plan deleted there comes back while listed.
 */
export interface ProductPlan {
    /** Capital letters, digits and `_`; not `FREE`, which core always creates. Another code is another plan. */
    readonly code: string;
    readonly name: string;
    readonly description?: string;
    /** Before the discount, in whole units (`30` = 30.00). */
    readonly price: number;
    /** Percent. */
    readonly discount?: number;
    /** USD when left out. */
    readonly currency?: string;
    readonly interval: "month" | "year";
    /** What the plan includes, as listed when choosing it. */
    readonly entitlements?: readonly string[];
}

/** What people can pay for, besides core's plans. The lists are fixed when the server starts; a request can only pick from them. */
export interface ProductPayments {
    /**
     * Records a one-time checkout may be for: the name stored on the invoice,
     * then the app's category (`{ Visit: "visits" }`). The record must be in
     * the caller's workspace. Never rename one that shipped.
     */
    readonly checkoutParents?: Readonly<Record<string, string>>;
    /** The app's categories a stored payment (`payments`) may belong to. */
    readonly recordParents?: readonly string[];
}

/**
 * Which records of a category belong to the person who wrote the email. An
 * unknown sender gets none, except from a `catalog`.
 *
 * `fields` are all a draft gets of each record: `"status"`, or `"sessions.label"` for a value inside a list (an
 * entry with `isActive: false` is left out). Without them it gets the whole record except the workspace, write-only
 * fields, and notes and ids, which are known by their name (`remarks` would be sent), also a field you add later. So
 * name them, and do not name what customers must not see.
 */
export type ProductEmailScope =
    /** `field` holds the id of the sender's contact (`"customer"`). */
    | { readonly kind: "contactRef"; readonly field: string; readonly fields?: readonly string[] }
    /** `field` holds the sender's email address. */
    | { readonly kind: "senderEmail"; readonly field: string; readonly fields?: readonly string[] }
    /**
     * Hangs, by `scope` and `scopeId`, from the sender's records of another of the industry's categories.
     * Nothing is sent when several contacts have the sender's address. A core category must have `fields`.
     * `details` adds fields of the `catalog` record whose id is in `idField`: a sold plan stores its name and
     * price, the plan says what it includes. Those of a sold plan come from the copy kept with the sale
     * (`planContents`): features, the app's lists and added fields, never the plan's name or price.
     */
    | {
        readonly kind: "scopedTo";
        readonly parentCategory: string;
        readonly fields?: readonly string[];
        readonly details?: { readonly category: string; readonly idField: string; readonly fields: readonly string[] };
    }
    /** Every record, whoever writes: only for what the business shows to everybody. */
    | { readonly kind: "catalog"; readonly fields?: readonly string[] };

/** How AI email drafts are written for one industry. */
export interface ProductAiEmail {
    /** Added to the instructions of every draft. */
    readonly tone?: string;
    /** The categories a draft may use, by what the email is about. Core has rules for `contacts`, `invoices`, `plans` and `addons`; any other needs one in `scopes`. */
    readonly context?: Readonly<Partial<Record<AiIntent, readonly string[]>>>;
    /** By category. A core category can only hang from one of the industry's own (`scopedTo`), with its `fields`. */
    readonly scopes?: Readonly<Record<string, ProductEmailScope>>;
    /**
     * What a draft may say of the plans on offer besides core's fields: fields the app added to plans and values of
     * its `extras.planLists` (`"includedSessions.label"`). Those named in the `details` of sold plans count too.
     */
    readonly planFields?: readonly string[];
}

/**
 * Settings only the server reads (`@moix197/product/server`). They never reach
 * the browser. Leave out what the app does not need.
 */
export interface ProductServerSettings {
    /** Public pages to list next to core's home and sign-in pages. */
    readonly sitemap?: readonly ProductSitemapEntry[];
    /** Environment variables to check at startup, after core's own. */
    readonly envRules?: readonly ProductEnvRule[];
    /** By category of one of the app's own industries. */
    readonly models?: Readonly<Record<string, ProductModel>>;
    /** The same, for a category whose model the app builds itself. */
    readonly finishedModels?: Readonly<Record<string, ProductFinishedModel>>;
    /** What a plan stores for each of `extras.planLists`: a Mongoose list, types by name (`[{ label: { type: "String" } }]`). */
    readonly planFields?: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>;
    /** Roles to add, by industry. */
    readonly roles?: Readonly<Record<string, readonly ProductRole[]>>;
    /**
     * All the roles of an industry with `roles: "custom"`, instead of core's three. `owner` is required and ranks
     * 100. `owner`, and a role that inherits it, may also hold billing, credentials and the workspace's emails;
     * `admin` members, invites and the workspace. Any other role has the limits of `ProductRole`.
     */
    readonly roleSets?: Readonly<Record<string, readonly ProductRole[]>>;
    readonly jobs?: readonly ProductJob[];
    /** In the order they run, new ones last. A failing one keeps the app from serving until it succeeds. */
    readonly migrations?: readonly ProductMigration[];
    /** The paid plans to create when missing, instead of core's example one. None are created while `SYSTEM_TENANT_ID` is set. */
    readonly plans?: readonly ProductPlan[];
    readonly payments?: ProductPayments;
    /** AI email drafts, by industry of the app. Without an entry a draft gets the email, its thread and a neutral tone. */
    readonly aiEmail?: Readonly<Record<string, ProductAiEmail>>;
}
