import { readProperty } from "./propertyAccess";

/** `config` is an opaque category config; `record` the item being edited. */
export function shouldRenderFormHeaderActions(
    config: unknown,
    record: unknown
): boolean {
    const headerActions = readProperty(
        readProperty(readProperty(config, "forms"), "update"),
        "headerActions"
    );
    return (
        Array.isArray(headerActions) &&
        headerActions.length > 0 &&
        Boolean(readProperty(record, "_id"))
    );
}
