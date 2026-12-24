import { UserFacingError } from "@moix197/next-server";
import { flattenUpdateObject, getNestedValueStrict } from "@moix197/helpers/src/utils";

/** As stored values compare: an ObjectId and a Date like their strings, no value like null. */
const comparable = (value: unknown) => JSON.stringify(value ?? null);

/**
 * Refuses (409) to write over a value that somebody else saved while this
 * request was under way: `seen` is the record when the request read it, `now`
 * the one in its transaction. Only the fields it writes count, and not when
 * both saved the same value (a double click).
 */
export function assertNotChangedMeanwhile(seen: object, now: object | null, written: object): void {
    if (!now) return;
    const isLost = Object.entries(flattenUpdateObject(written)).some(([path, value]) => {
        const current = comparable(getNestedValueStrict(now, path));
        return current !== comparable(getNestedValueStrict(seen, path)) && current !== comparable(value);
    });
    if (isLost) throw new UserFacingError({ key: "errors.changedMeanwhile", statusCode: 409 });
}
