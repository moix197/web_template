/**
 * Typed test doubles shared by the server-helpers tests.
 * Not a test file (vitest only collects `*.test.ts`).
 *
 * `untrusted` and `makeFakeModel` mirror `packages/db/src/__tests__/fakes.ts`.
 * They are not imported from there: that file is outside this package's
 * `rootDir` (typecheck) and `@moix197/db` does not export it.
 */
import type { ClientSession, DbHydratedDocument, DbModel } from "@moix197/db/server";
import type { CategoryModel, ConfigDocument } from "@moix197/helpers";

/**
 * A value as it arrives from an untrusted caller: the type system cannot
 * vouch for it. Used to exercise runtime guards with inputs their static
 * types exclude.
 */
export function untrusted<T>(value: unknown): T {
    return value as T;
}

/**
 * Stand-in for a mongo `ClientSession`. The hook engine only forwards the
 * session to its injected callbacks, so the tests only compare identity.
 */
export function makeFakeSession(id = "session"): ClientSession {
    return untrusted<ClientSession>({ id });
}

function notStubbed(name: string) {
    return (): never => {
        throw new Error(`fake model: ${name}() is not stubbed`);
    };
}

type ModelStatics = Omit<DbModel, never>;

/** A full `DbModel` whose methods throw unless overridden. */
export function makeFakeModel(overrides: Partial<ModelStatics> = {}): DbModel {
    class FakeDocument implements DbHydratedDocument {
        save = notStubbed("save");
        toObject = notStubbed("toObject");
    }
    const statics: ModelStatics = {
        find: notStubbed("find"),
        findOne: notStubbed("findOne"),
        findOneAndUpdate: notStubbed("findOneAndUpdate"),
        updateOne: notStubbed("updateOne"),
        updateMany: notStubbed("updateMany"),
        deleteOne: notStubbed("deleteOne"),
        deleteMany: notStubbed("deleteMany"),
        ...overrides,
    };
    return Object.assign(FakeDocument, statics);
}

/**
 * A model for the app registry (`CreateLifecycleDeps.basicModels`): the full
 * `DbModel` plus the helpers `CategoryModel` view visibility reads use. Every
 * method throws (a placeholder for registries the test never reads).
 */
export function makeFakeAppModel<TDoc extends ConfigDocument = ConfigDocument>(): DbModel & CategoryModel<TDoc> {
    class FakeDocument implements DbHydratedDocument {
        save = notStubbed("save");
        toObject = notStubbed("toObject");
    }
    return Object.assign(FakeDocument, {
        find: notStubbed("find"),
        findOne: notStubbed("findOne"),
        findById: notStubbed("findById"),
        findOneAndUpdate: notStubbed("findOneAndUpdate"),
        updateOne: notStubbed("updateOne"),
        updateMany: notStubbed("updateMany"),
        deleteOne: notStubbed("deleteOne"),
        deleteMany: notStubbed("deleteMany"),
        distinct: notStubbed("distinct"),
        create: notStubbed("create"),
    });
}
