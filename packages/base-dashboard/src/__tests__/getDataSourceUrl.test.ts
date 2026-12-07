import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// `useDataFetcher` imports `getCall` from `@moix197/base-ui` which transitively
// pulls in packages that don't resolve in vitest (e.g. @moix197/validation).
// Mock the entire barrel so the import chain resolves cleanly.
vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    mergeObjects: vi.fn(),
}));

import type { ClientCategoryConfigMap } from "@moix197/helpers";
import { getDataSourceUrl } from "../hooks/useDataFetcher";
import { makeClientConfig } from "./testConfigs";

describe("getDataSourceUrl", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("returns the custom URL when dataSource.getAll is present", () => {
        const configObject = {
            queueJobHistory: makeClientConfig("queueJobHistory", { dataSource: { getAll: "/api/queue-history" } }),
        };
        const result = getDataSourceUrl(configObject, "queueJobHistory", "getAll");
        expect(result).toBe("/api/queue-history");
    });

    it("returns undefined when dataSource key is absent on the category", () => {
        const configObject = {
            tasks: makeClientConfig("tasks"),
        };
        const result = getDataSourceUrl(configObject, "tasks", "getAll");
        expect(result).toBeUndefined();
    });

    it("returns undefined when the category itself is absent", () => {
        const configObject: ClientCategoryConfigMap = {};
        const result = getDataSourceUrl(configObject, "nonexistent", "getAll");
        expect(result).toBeUndefined();
    });

    it("returns undefined when the action key is missing from dataSource (no cross-action bleed)", () => {
        const configObject = {
            tasks: makeClientConfig("tasks", { dataSource: { create: "/api/create-task" } }),
        };
        // Requesting 'getAll' but only 'create' is defined — no cross-action bleed
        const result = getDataSourceUrl(configObject, "tasks", "getAll");
        expect(result).toBeUndefined();
    });

    it("does not bleed across action keys", () => {
        const configObject = {
            tasks: makeClientConfig("tasks", { dataSource: {
                    getAll: "/api/tasks-all",
                    create: "/api/tasks-create",
                } }),
        };
        expect(getDataSourceUrl(configObject, "tasks", "getAll")).toBe("/api/tasks-all");
        expect(getDataSourceUrl(configObject, "tasks", "create")).toBe("/api/tasks-create");
        expect(getDataSourceUrl(configObject, "tasks", "update")).toBeUndefined();
        expect(getDataSourceUrl(configObject, "tasks", "delete")).toBeUndefined();
    });

    it("returns undefined and logs console.error when URL does not start with /api/", () => {
        const configObject = {
            tasks: makeClientConfig("tasks", { dataSource: { getAll: "https://external.example.com/data" } }),
        };
        const result = getDataSourceUrl(configObject, "tasks", "getAll");
        expect(result).toBeUndefined();
        expect(console.error).toHaveBeenCalledOnce();
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining("[dataSource] Invalid URL for tasks.getAll"),
        );
    });

    it("logs console.error mentioning the category, action, and bad URL", () => {
        const configObject = {
            contacts: makeClientConfig("contacts", { dataSource: { getAll: "http://bad-url.com/contacts" } }),
        };
        getDataSourceUrl(configObject, "contacts", "getAll");
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining('contacts.getAll: "http://bad-url.com/contacts"'),
        );
    });

    it("returns the URL when it starts with /api/ and does not log any error", () => {
        const configObject = {
            invites: makeClientConfig("invites", { dataSource: { getAll: "/api/custom-invites" } }),
        };
        const result = getDataSourceUrl(configObject, "invites", "getAll");
        expect(result).toBe("/api/custom-invites");
        expect(console.error).not.toHaveBeenCalled();
    });
});
