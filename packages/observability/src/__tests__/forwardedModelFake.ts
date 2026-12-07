/**
 * Typed registry-model placeholder for the activity deps (the injected db
 * functions are mocked, so it is never called).
 * Not a test file (vitest only collects `*.test.ts`).
 */
import type { ForwardedModel } from "@moix197/helpers/src/types/modelTypes";

function unexpected(method: string): never {
    throw new Error(`unexpected model.${method}() call`);
}

export function makeForwardedModel(): ForwardedModel {
    return class {
        save = () => unexpected("save");
        toObject = () => unexpected("toObject");
        static find = () => unexpected("find");
        static findOne = () => unexpected("findOne");
    };
}
