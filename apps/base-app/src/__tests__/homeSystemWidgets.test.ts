/** A widget of a category the role may not read shows "We couldn't load this information" for ever. */
import { expect, it } from "vitest";
import { hasAll } from "@moix197/web_auth/src/server/helpers";
import homeSystem from "@/data/config/home_system";
import { industryRoleRegistry } from "@/data/roles/registry";

it.each(Object.entries(homeSystem.dashboardWidgets))("the system home of the %s asks only for what the role may read", (role, widgets) => {
    const permissions = industryRoleRegistry.system?.[role]?.permissions ?? [];
    expect(widgets.length).toBeGreaterThan(0);
    for (const { props } of widgets) {
        expect(hasAll(new Set(permissions), [`${props.category}:read`]), props.category).toBe(true);
    }
});
