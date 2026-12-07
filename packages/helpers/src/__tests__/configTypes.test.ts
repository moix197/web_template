import { describe, expect, expectTypeOf, it } from "vitest";
import {
    assertNeverHookAction,
    defineCategoryConfig,
    isFieldOfType,
    isRecord,
    readCreateFormFields,
    type CategoryConfig,
    type ConfigFieldName,
    type ExtraKeyPaths,
    type FieldDef,
    type FieldType,
    type HookAction,
    type HookActionType,
} from "../../index";

// Exhaustive over every hook action the engine implements: adding a member to
// `HookAction` without handling it here is a compile error (`never` check).
function hookPhaseOf(action: HookAction): "guard" | "write" | "message" | "infra" {
    switch (action.type) {
        case "validateItemsLimit":
        case "preventDuplicateCreate":
        case "rateLimit":
        case "validateStatusTransition":
        case "validateMembershipChange":
        case "validateProviderCurrencyConstraint":
            return "guard";
        case "addValue":
        case "newItem":
        case "newItemsFromArray":
        case "updateItem":
        case "customActionNewItem":
        case "atomicVersionCreate":
        case "ensureSingleDefault":
        case "deleteItem":
            return "write";
        case "sendEmail":
        case "sendNotification":
            return "message";
        case "disconnectRealtimeUser":
        case "broadcastRefetch":
        case "scheduleJob":
            return "infra";
        default:
            return assertNeverHookAction(action);
    }
}

const sampleConfig = defineCategoryConfig({
    data: { name: "samples", singularName: "Sample", pluralName: "Samples" },
    forms: {
        create: {
            values: [
                { name: "title", type: "text", validation: "text" },
                { name: "status", type: "select", validation: "status", options: ["draft", "done"] },
            ],
        },
        update: {
            values: [{ name: "notes", type: "textarea", validation: "textAllowEmptyString" }],
            afterUpdate: [{ type: "broadcastRefetch" }],
        },
        read: { values: [{ name: "title" }] },
    },
    beforeNew: [{ type: "addValue", userValues: { createdBy: "userTenant._id" } }],
});

describe("config types", () => {
    it("defineCategoryConfig returns its argument unchanged", () => {
        const input = { data: { name: "x", singularName: "X", pluralName: "Xs" } } as const;
        expect(defineCategoryConfig(input)).toBe(input);
    });

    it("keeps literal field names and hook types", () => {
        expectTypeOf<ConfigFieldName<typeof sampleConfig>>().toEqualTypeOf<"title" | "status" | "notes">();
        expectTypeOf(sampleConfig.beforeNew[0].type).toEqualTypeOf<"addValue">();
        expectTypeOf<ConfigFieldName<CategoryConfig>>().toEqualTypeOf<string>();
    });

    it("reports unknown keys by path, through unions and arrays", () => {
        type Bad = {
            data: { name: "x"; singularName: "x"; pluralName: "x"; typo: 1 };
            beforeNew: [{ type: "rateLimit"; keyFrom: "ip"; prefix: "p"; limit: 1; windowMs: 1; staticValues: {} }];
            forms: { update: { related: [{ name: "n"; sectionTItleSingular: "s" }] } };
        };
        expectTypeOf<ExtraKeyPaths<Bad, CategoryConfig>>().toEqualTypeOf<
            ".data.typo" | ".beforeNew[0].staticValues" | ".forms.update.related[0].sectionTItleSingular"
        >();
        expectTypeOf<ExtraKeyPaths<typeof sampleConfig, CategoryConfig>>().toBeNever();
    });

    it("classifies every hook action (exhaustive switch)", () => {
        expect(hookPhaseOf({ type: "broadcastRefetch" })).toBe("infra");
        expect(hookPhaseOf({ type: "addValue", staticValues: { a: 1 } })).toBe("write");
        expectTypeOf<HookActionType>().toEqualTypeOf<HookAction["type"]>();
    });

    it("narrows fields by type", () => {
        const field: FieldDef = { name: "kind", type: "select", validation: "text", options: ["a"] };
        expect(isFieldOfType(field, "select") && field.options).toEqual(["a"]);
        expectTypeOf<Extract<FieldType, "select" | "date" | "file">>().toEqualTypeOf<"select" | "date" | "file">();
    });

    it("reads create-form fields from an opaque registry", () => {
        const fields = [{ name: "a", validation: "text" }];
        expect(readCreateFormFields({ x: { forms: { create: { values: fields } } } }, "x")).toBe(fields);
        expect(readCreateFormFields({ x: { forms: { create: [] } } }, "x")).toBeUndefined();
        expect(readCreateFormFields({}, "x")).toBeUndefined();
        expect(isRecord([])).toBe(true);
        expect(isRecord(null)).toBe(false);
    });
});
