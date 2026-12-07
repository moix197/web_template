import type { DataRecord } from "@moix197/helpers";

/** Body of the `/api/delete` request for a filter preset (`activeTenant` stays an object, so it needs a JSON body, not a query string). */
export function buildDeletePresetBody(
    presetId: string,
    activeTenant: DataRecord | null | undefined,
) {
    return {
        category: "filterPresets",
        id: presetId,
        activeTenant: activeTenant || null,
    };
}
