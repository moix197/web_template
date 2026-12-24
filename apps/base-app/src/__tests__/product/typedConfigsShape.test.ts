/**
 * Converting a config to `defineCategoryConfig(...)` is type-only: the runtime
 * object must stay exactly what it was. `preConversionConfigs.json` was
 * captured from the configs before conversion (same normalizer).
 */
import { describe, expect, it, vi } from "vitest";

// The app's own settings, without the example app of core's tests
vi.unmock("@moix197/product");

import corePreConversion from "../fixtures/preConversionConfigs.json";
import { getConfigByCategory } from "@/data/config/configs";
import tenants from "@/data/config/tenants";
import preConversion from "./fixtures/preConversionConfigs.json";
import { normalizeConfigSnapshot } from "../fixtures/normalizeConfigSnapshot";
import wedding_videography_tasks from "@/data/config/wedding_videography_tasks";
import applied_deliverables from "@/data/config/applied_deliverables";
import interests from "@/data/config/interests";
import weddings from "@/data/config/weddings";
import deliverables from "@/data/config/deliverables";
import shoot_sessions from "@/data/config/shoot_sessions";
import videography_projects from "@/data/config/videography_projects";

// Core's categories with what this app adds to them
const { memberships, relationships } = getConfigByCategory("weddings");

const converted: Record<string, unknown> = {
    memberships,
    relationships,
    wedding_videography_tasks,
    applied_deliverables,
    interests,
    weddings,
    deliverables,
    shoot_sessions,
    videography_projects,
};

const before: Record<string, unknown> = preConversion;

it("the workspace form and its billing rules name exactly this app's industries", () => {
    expect(normalizeConfigSnapshot(tenants)).toEqual(corePreConversion.tenants);
});

describe("defineCategoryConfig conversion keeps runtime shape (wedding categories)", () => {
    it("covers the same configs as the captured snapshot", () => {
        expect(Object.keys(converted).sort()).toEqual(Object.keys(before).sort());
    });

    it.each(Object.keys(converted))("%s is deep-equal to its pre-conversion shape", (name) => {
        expect(normalizeConfigSnapshot(converted[name])).toEqual(before[name]);
    });
});
