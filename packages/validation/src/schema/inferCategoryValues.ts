import type { RuleValueTypes } from "./ruleValueTypes";

/*
 * Type-level mirror of `buildCategorySchema`: the values a category form
 * accepts, typed from a literal config (declared with `defineCategoryConfig`
 * or `as const`). Rule values come from `RuleValueTypes` (intended types, D9).
 */

type PropOf<T, K extends PropertyKey> = T extends { readonly [P in K]?: infer V } ? V : never;
type ElementOf<T> = T extends readonly (infer E)[] ? E : never;
type Simplify<T> = { [K in keyof T]: T[K] } & {};

type OptionValue<O> = O extends string ? O : O extends { readonly value: infer V } ? V : never;
type SelectOptionValue<F> = F extends { readonly options: readonly (infer O)[] } ? OptionValue<O> : never;
type RuleValue<R> = R extends keyof RuleValueTypes ? RuleValueTypes[R] : unknown;

/** Same precedence as the engine: `object` rule, then the select overlay (static options), then the rule. */
type FieldValue<F> = F extends { readonly validation: "object" }
    ? RuleValueTypes["object"]
    : F extends { readonly type: "select" | "searchableSelect"; readonly options: readonly unknown[] }
      ? SelectOptionValue<F>
      : F extends { readonly type: "multiSearchableSelect"; readonly options: readonly unknown[] }
        ? readonly SelectOptionValue<F>[]
        : RuleValue<PropOf<F, "validation">>;

interface Entry {
    readonly path: string;
    readonly value: unknown;
    readonly optional: boolean;
}

type FieldEntry<F> = F extends { readonly name: infer N extends string }
    ? { path: N; value: FieldValue<F>; optional: F extends { readonly required: false } ? true : false }
    : never;

type Head<P extends string> = P extends `${infer H}.${string}` ? H : P;
type AllHeads<E> = E extends Entry ? Head<E["path"]> : never;
type RequiredHeads<E> = E extends Entry ? (E["optional"] extends true ? never : Head<E["path"]>) : never;
type DirectValue<E, K extends string> = E extends Entry ? (E["path"] extends K ? E["value"] : never) : never;
type SubEntries<E, K extends string> = E extends Entry
    ? E["path"] extends `${K}.${infer R}`
        ? { path: R; value: E["value"]; optional: E["optional"] }
        : never
    : never;

/** A field that is both a value and a parent (`preferences` + `preferences.theme`) gets both types. */
type ValueAt<E, K extends string> = [SubEntries<E, K>] extends [never]
    ? DirectValue<E, K>
    : [DirectValue<E, K>] extends [never]
      ? Nest<SubEntries<E, K>>
      : DirectValue<E, K> & Nest<SubEntries<E, K>>;

/** Dot names nest; a key is optional when every field at or below it is `required: false`. */
type Nest<E> = Simplify<
    { [K in RequiredHeads<E>]: ValueAt<E, K> } & {
        [K in Exclude<AllHeads<E>, RequiredHeads<E>>]?: ValueAt<E, K>;
    }
>;

type FieldsValues<TFields> = Nest<FieldEntry<ElementOf<TFields>>>;

type ActivationValue<TDef> = TDef extends { readonly hasSepareteActivationToggle: true } ? true : false;

/** Array items: the section's fields, an optional `_id`, and `isActive` when the section has its own toggle. */
type SectionItem<S> = Simplify<
    FieldsValues<PropOf<S, "values">> & { _id?: string } & (ActivationValue<S> extends true
            ? { isActive: RuleValueTypes["boolean"] }
            : unknown)
>;

type Sections<TForm> = ElementOf<PropOf<TForm, "arrayList">> | ElementOf<PropOf<TForm, "fieldList">>;

type SectionsValues<TForm> = {
    [S in Sections<TForm> as S extends { readonly name: infer N extends string } ? N : never]?: readonly SectionItem<S>[];
};

type TopActivation<TForm> = ActivationValue<TForm> extends true ? { isActive?: RuleValueTypes["boolean"] } : unknown;

/** The form definition; `{}` (no fields) when the config does not define it. */
type FormOf<TConfig, TForm extends string> = [PropOf<PropOf<TConfig, "forms">, TForm>] extends [never]
    ? {}
    : PropOf<PropOf<TConfig, "forms">, TForm>;

/**
 * Values of `config.forms[TForm]`: top-level fields (dot names nested,
 * `required: false` optional, static select options as literal unions),
 * `isActive` with the form's activation toggle, and optional array sections.
 */
export type InferCategoryValues<TConfig, TForm extends string> = Simplify<
    FieldsValues<PropOf<FormOf<TConfig, TForm>, "values">> &
        TopActivation<FormOf<TConfig, TForm>> &
        SectionsValues<FormOf<TConfig, TForm>>
>;
