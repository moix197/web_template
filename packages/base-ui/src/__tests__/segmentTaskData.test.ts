import { describe, it, expect } from "vitest";
import { transformSegmentToTaskData } from "../components/others/segmentTaskData";

describe("transformSegmentToTaskData", () => {
    const mappings = [
        { keyForNewItem: "title", dynamicVariablesValue: "Task for {name}" },
        { keyForNewItem: "status", staticValue: "todo" },
        { keyForNewItem: "event.startAt", keyToGetValueFrom: "startAt" },
    ];

    it("builds the data from the segment", () => {
        const data = transformSegmentToTaskData(
            { name: "Ann", startAt: "2026-01-01" },
            { valuesToUseForNewItem: mappings },
            null,
        );
        expect(data).toEqual({
            title: "Task for Ann",
            status: "todo",
            event: { startAt: "2026-01-01" },
        });
    });

    it("does not write the rendered template into the shared config", () => {
        const config = { valuesToUseForNewItem: mappings };
        transformSegmentToTaskData({ name: "Ann" }, config, null);
        expect(config.valuesToUseForNewItem[0]).toEqual({
            keyForNewItem: "title",
            dynamicVariablesValue: "Task for {name}",
        });
        const second = transformSegmentToTaskData({ name: "Bob" }, config, null);
        expect(second.title).toBe("Task for Bob");
    });
});
