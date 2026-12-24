// Root barrel for @moix197/validation.
// Mirrors the shipped index.js entrypoint but points at the TypeScript source
// so type-aware tooling (and the MCP server's ts-morph extractor) can resolve it.
export * from "./src/utils/formSubmission";
export * from "./src/utils/checkTimePassed";
export * from "./src/utils/formTyping";
export * from "./src/utils/validations";
export { buildCategorySchema } from "./src/schema/buildCategorySchema";
export { validateSafeObject } from "./src/rules/safeObject";
export * from "./src/schema/inferCategoryValues";
export { isValueEmpty } from "./src/rules/fieldRule";
