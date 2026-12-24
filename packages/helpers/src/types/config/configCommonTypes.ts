/**
 * Building blocks shared by every part of a category config (fields, hooks,
 * UI metadata). Type-only, runtime-free, browser-safe: no mongoose / server
 * imports; React only via `import type`.
 */
import type { ComponentType } from "react";
import type { PermissionAction } from "@moix197/auth/src/types";

/** A UI string per language: core's two, plus any the app added (missing ones show English). */
export type LocalizedText = { readonly en: string; readonly es: string; readonly [locale: string]: string };

/** A label as configs write it: a plain string or a per-locale map. */
export type ConfigText = string | LocalizedText;

/**
 * An icon component as configs reference it (react-icons components, e.g.
 * `FaFolder`). Structural so helpers needs only React's types.
 */
export type ConfigIcon = ComponentType<{ className?: string; size?: string | number }>;

/**
 * Icon reference: an icon component, or the name of one resolved through the
 * UI's icon map (e.g. `"FaCheck"` in custom actions).
 */
export type ConfigIconRef = ConfigIcon | string;

/**
 * A literal a config writes into a document as is (`staticValues`, filters).
 * `Date` values are created when the config module loads, not per request.
 */
export type ConfigLiteral =
    | string
    | number
    | boolean
    | null
    | undefined
    | Date
    | readonly ConfigLiteral[]
    | { readonly [key: string]: ConfigLiteral };

/** Field name -> literal (dot paths allowed as keys). */
export type ConfigLiteralMap = { readonly [field: string]: ConfigLiteral };

/**
 * Field name -> source path. The engine resolves each path with `getByPath`
 * (strings containing `{...}` are interpolated instead, where noted).
 */
export type ConfigPathMap = { readonly [field: string]: string };

/** `{ key, value }` pair: write the value read at path `value` into `key`. */
export interface ConfigKeyValuePath {
    readonly key: string;
    readonly value: string;
}

/** Status -> statuses it may move to (see `isTransitionAllowed`). */
export type StatusTransitionMap = Readonly<Partial<Record<string, readonly string[]>>>;

/** Role allow-lists per action, e.g. `{ read: ["owner", "admin"] }` (empty list: nobody). */
export type RoleAllowLists = Readonly<Partial<Record<PermissionAction, readonly string[]>>>;

/** Tailwind-ish color token used by badges and actions. */
export type ConfigColor = "red" | "green" | "blue" | "yellow" | "gray" | "purple";

/**
 * Narrowly-scoped escape hatch: the exact WRONG shape a live config still has
 * at one property (typo'd key, misplaced hook, unsupported value), accepted
 * only at that property so the config keeps its runtime shape until the bug
 * is fixed on purpose. `TReason` records what the engine really does with it
 * (searchable; see the README "Config types" findings). Never use it to
 * loosen a correct shape; delete the alternative once the config is fixed.
 */
export type LegacyConfigQuirk<TValue, TReason extends string> = TReason extends string ? TValue : never;

/**
 * `T` after `resolveConfigLocales` ran over it: every `{ en, es }` text is a
 * plain string (functions, classes, icons and dates pass through). The
 * dashboard context hands components configs in this shape, while
 * `resolveConfigLocales<T>` itself still returns `T`; use it where a component
 * reads config texts from the context.
 */
export type ResolvedConfigTexts<T> = T extends LocalizedText
    ? string
    : T extends abstract new (...args: never[]) => unknown
      ? T
      : T extends (...args: never[]) => unknown
        ? T
        : T extends Date
          ? T
          : T extends readonly (infer TItem)[]
            ? readonly ResolvedConfigTexts<TItem>[]
            : T extends object
              ? { [TKey in keyof T]: ResolvedConfigTexts<T[TKey]> }
              : T;
