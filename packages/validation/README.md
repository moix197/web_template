# @moix197/validation

Validates every config-driven write (server create / update / bulkCreate, lifecycle hooks, workers, seeds) and every `BasicForm` submit. Configs name a rule per field (`validation: "text"`); the engine runs that rule and returns `{ err, name, result }` per field, where `result` lists every failing step in order and callers show `result[0].message`.

This package reaches client bundles (`@moix197/forms`), so it must stay free of server-only imports.

## Rule registry (Zod)

Every rule runs from a Zod (`zod/mini`, tree-shakable) registry. The hand-written `validationsPerField` table is no longer read by the engine.

| File (`src/rules/`) | Role |
|---|---|
| `registry.ts` | `ruleRegistry` (rule name → schema factory, or `null` to fail closed) and `getRuleSchema(name)`: `undefined` = unknown name, `null` = registered as always failing (`paymentMethods`); both fail closed as "missing rules". The record `satisfies Record<ValidationRuleName, ...>`, so a missing entry is a compile error |
| `ruleSchema.ts` | `RuleSchema`, `RuleSchemaFactory`, `ValidationResponse`, `FieldValidator`; `chainRule(steps)` builds a schema from the legacy leaf validators: every step runs, one custom issue per failing step, same message, throws propagate |
| `issuesToResult.ts` | `issuesToResult(issues)` → `{ err: true, message }[]`; `runRuleSchema(schema, value)` → `[]` when valid |
| `ruleContext.ts` | `RuleContext` (`now()`, `env()`) and `defaultRuleContext` (`new Date()` and `NEXT_PUBLIC_*`, read at call time). `getRuleSchema(name, ctx?)` passes it to every factory; tests inject a fixed clock and env. `fileObject` calls `ctx.env()` on every parse (never at module load), so its URL allowlist follows `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_IMAGE_BASE_URL` exactly like `validateFileObject` |
| `textRules.ts` | `text`, `textAllowEmptyString`, `logo`, `accountName`, `title`, `content`, `tiers`, `vault`, `type`, `teamId`, `vaultId` |
| `identifierRules.ts` | `email`, `name`, `relativeURL`, `letters`, `lettersAllowEmptyString`, `apiCredential`, `objectId`, `status` (custom regexes via the legacy leaf validators, not `z.email()`; `letters` and `lettersAllowEmptyString` throw `TypeError` on most non-strings (`undefined`, `null`, `[]`, booleans; `0`, `5` and `{}` return the error instead), `apiCredential` throws on truthy non-strings (`5`, `true`, `{}`)) |
| `numberRules.ts` | `number`, `price`, `discount`, `totalAmount`, `amount`, `integer`, `parts`, `initialAmount`, `availableAmount`, `toBuyAmount`, `lockedAmount` (values are never converted: numeric strings stay strings, `integer` accepts decimals; `""` passes `number` but fails the others with `value is empty`) |
| `dateRules.ts` | `boolean`, `date`, `end` (date must be after `ctx.now()`), `launch` (literal port: never passes, since it wants length 8 and an ISO date; throws `TypeError` on `null`/`undefined`). `convertStringDatesToDateObjects` stays a server pre-step |
| `structuredRules.ts` | `object` (registry entry = defaults: depth 3, no arrays) and `objectRule({ maxDepth, allowArrays })` for per-field limits; `fileObject`, `mentionsArray`, `richText`. First error only, same messages (`object` interpolates the key / max depth). `richText` only validates: sanitising stays a server-path step after a successful parse |
| `selectRules.ts` | Select overlay factories: `selectRule(options)` (non-empty, then string whitelist) and `multiSelectRule(options)` (array of whitelisted strings). Boolean option values never match (bug kept) |
| `legacyRules.ts` | `target`, `redeem`, `vesting` (literal ports; `vesting` reads `ctx.now()` and can never pass when active; all three throw `TypeError` on `null`/`undefined`) and `paymentMethods: null` (always fails closed) |
| `safeObject.ts` | `validateSafeObject` (moved from `formSubmission.ts`, still re-exported there): blocks `$` keys, `__` keys, `constructor` / `prototype`, non-primitive values (arrays only with `allowArrays`), depth over `maxDepth`, JSON over 10 KB |
| `fileStorageUrl.ts` | `fileStorageUrlPrefixes(env)`: allowed file URL prefixes (`<supabase origin>/storage/v1/`, `<image base URL>/`); none configured = https only |

`validate()` keeps its signature and output. The object and select overlays are chosen first, exactly as before; an object-format `object` rule runs `objectRule` with the field's `maxDepth` / `allowArrays`. The select overlay (field `type` select / searchableSelect / multiSearchableSelect with an array `options`) replaces the rule chain via `selectRule` / `multiSelectRule`. Otherwise the rule name picks the schema from the registry. Unknown names and `paymentMethods` fail closed with `Missing validation rules for type "<x>"`.

### Parity policy

A rule moves to the registry only with a parity table (`src/__tests__/parity/<group>.table.ts`): literal `input → expected result[]` rows (or "throws `TypeError`"), covering at least `""`, `"   "`, `undefined`, `null`, `[]`, `0`, `5`, `true`, `false`, `{}`, a passing and a failing string. The table first passes against the legacy chain, then the same rows run against the Zod schema and through `validate()`. Behaviour is kept exactly, quirks included (loose typing, full error list, English messages, throwing validators).

`ruleRegistryCompleteness.test.ts` checks that every `VALIDATION_RULE_NAMES` entry is registered or listed in `NOT_YET_PORTED` (now `[]`), and that every registered rule has a parity table.

## Category schemas (`src/schema/`)

`buildCategorySchema(config, { valueType, ctx?, resolveOptions? })` returns a `zod/mini` schema for `config.forms[valueType]`:

- top-level fields, dot names nested (`couple.partnerA` → `{ couple: { partnerA } }`); a field that is also a parent (`preferences` + `preferences.theme`) keeps its whole value and also runs the child rules;
- `isActive` (optional) when the form has `hasSepareteActivationToggle`;
- optional array sections (`arrayList` / `fieldList`): items also accept `_id` (`objectId`) and, with the section's own toggle, a required `isActive`; a non-array value fails with `<section> must be an array.`;
- keys outside the form are stripped; the output is rebuilt from the declared paths only (the payload is never spread); absent values and empty parents are left out of the output (`{}` parses to `{}`, never `{ address: {} }`).

Each field runs the same rule as `validate()` (shared internal `src/rules/fieldRule.ts`: object limits, select overlay with `resolveOptions` for string sources, registry, fail closed), with the engine's semantics: a required field runs its rule even when absent, `required: false` skips empty values. Date conversion and richText sanitising are not part of the schema: they stay pre/post steps of the server write path. `ctx` (default `defaultRuleContext`) feeds time- and env-dependent rules.

`InferCategoryValues<typeof config, "update">` is the schema's output type (D9: intended types, from `RuleValueTypes` in `ruleValueTypes.ts`, one key per rule name): `required: false` keys are optional, static select options become literal unions (`readonly` arrays for multi selects), numbers are ``number | `${number}` ``, dates `Date | string`, booleans `boolean | "true" | "false"`. The runtime stays as loose as today for parity rules (e.g. `text` passes numbers), so the type is narrower than what the schema accepts; that one documented assertion lives in `buildCategorySchema`. Use a literal config (`defineCategoryConfig` or `as const`); a widened config gives index-signature types.

`validateValuesFromDataModelAndReturnOnlyValidOnes` validates through the same per-field schemas (`buildFieldRulesSchema`, flat keys so `bulkValidate`'s reading of dot names is kept exactly). Unchanged: its signature (incl. the default `valueType = "update"`), the whitelist (`pickAllowed`; `tenantId` only where the form lists it), all-or-throw, the case-C drop (invalid top level + valid sections returns the sections), date pre-conversion, richText post-sanitising and the error text. Known quirk kept: a dot-name field sent nested (`{ couple: { partnerA } }`) is whitelisted but not run through its rule on this path.

### Client safety

`clientSafeImports.test.ts` fails if `index.ts` or any non-test file under `src/` imports `@moix197/server-helpers`, `@moix197/db`, `mongoose`, a `*/server` path or a `node:*` module.

## API / Available Methods

Unchanged by the registry work, plus `buildCategorySchema` and the type `InferCategoryValues` (Phase 6), and `isValueEmpty(value)` (what counts as "left empty": absent, `null`, `""`, `[]`).

| Module | Exports |
|---|---|
| `formSubmission.ts` | `validate`, `bulkValidate`, `validationsPerField` (`@deprecated`: legacy rule table, no longer read by the engine, kept as the parity oracle), `validateSafeObject`; types `FieldValidationRule` (`emptyMessage`: what a form shows when the field was left empty), `ValidationRules`, `FieldValidationError` |
| `validations.ts` | `validateFormAndLaunchActions`, `validateValuesFromDataModelAndReturnOnlyValidOnes` (server write path: whitelist + all-or-throw), `convertStringDatesToDateObjects`; types `FormActionResult`, `FieldDef`, `OptionsResolver` |
| `formTyping.ts` | leaf validators (`validateEmptyString`, `validateAmpleText`, `validatePlainText`, `validateRichText`, `validateNumbers`, `validateDate`, `validateEmail`, `validateObjectId`, `validateFileObject`, `validateBoolean`, ...), `isAllowedFileUrl`, `createSelectValidator`, `createMultiSelectValidator` |
| `schema/buildCategorySchema.ts` | `buildCategorySchema(config, { valueType, ctx?, resolveOptions? })` |
| `schema/inferCategoryValues.ts` | type `InferCategoryValues<TConfig, TForm>` |
| `checkTimePassed.ts` | `checkTimePassed`, `checkSecondDateComesAfter`, `checkDateIsAfterToday` |

The registry modules and the other `src/schema/` helpers (`buildFieldRulesSchema`, `RuleValueTypes`) are internal (not re-exported from the barrel).
