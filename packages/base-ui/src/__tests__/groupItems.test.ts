import { describe, it, expect } from "vitest";
import { groupItems } from "../helpers/groupItems";

describe("groupItems", () => {
  it("groups by a simple field", () => {
    const data = [
      { name: "A", status: "active" },
      { name: "B", status: "pending" },
      { name: "C", status: "active" },
    ];
    const result = groupItems(data, "status");

    expect(result).toHaveLength(2);
    const activeGroup = result.find((g) => g.groupKey === "active");
    const pendingGroup = result.find((g) => g.groupKey === "pending");
    expect(activeGroup?.items).toHaveLength(2);
    expect(pendingGroup?.items).toHaveLength(1);
  });

  it("groups by nested dot-notation field", () => {
    const data = [
      { name: "A", meta: { type: "x" } },
      { name: "B", meta: { type: "y" } },
      { name: "C", meta: { type: "x" } },
    ];
    const result = groupItems(data, "meta.type");

    expect(result).toHaveLength(2);
    expect(result.find((g) => g.groupKey === "x")?.items).toHaveLength(2);
    expect(result.find((g) => g.groupKey === "y")?.items).toHaveLength(1);
  });

  it("places null/undefined values into 'Other' group", () => {
    const data = [
      { name: "A", status: "active" },
      { name: "B", status: null },
      { name: "C" },
    ];
    const result = groupItems(data, "status");

    const otherGroup = result.find((g) => g.groupKey === "Other");
    expect(otherGroup?.items).toHaveLength(2);
  });

  it("sorts alphabetically with 'Other' last when no groupOrder", () => {
    const data = [
      { name: "A", status: "zebra" },
      { name: "B", status: null },
      { name: "C", status: "alpha" },
    ];
    const result = groupItems(data, "status");

    expect(result.map((g) => g.groupKey)).toEqual(["alpha", "zebra", "Other"]);
  });

  it("respects groupOrder and shows empty groups", () => {
    const data = [
      { name: "A", status: "active" },
      { name: "B", status: "active" },
    ];
    const result = groupItems(data, "status", [
      "pending",
      "active",
      "completed",
    ]);

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual(
      expect.objectContaining({
        groupKey: "pending",
        isEmpty: true,
        items: [],
      }),
    );
    expect(result[1]).toEqual(
      expect.objectContaining({
        groupKey: "active",
        isEmpty: false,
      }),
    );
    expect(result[1].items).toHaveLength(2);
    expect(result[2]).toEqual(
      expect.objectContaining({
        groupKey: "completed",
        isEmpty: true,
        items: [],
      }),
    );
  });

  it("appends remaining keys alphabetically after groupOrder", () => {
    const data = [
      { name: "A", status: "active" },
      { name: "B", status: "extra" },
      { name: "C", status: null },
    ];
    const result = groupItems(data, "status", ["active"]);

    expect(result.map((g) => g.groupKey)).toEqual([
      "active",
      "extra",
      "Other",
    ]);
  });

  it("returns empty array for empty data", () => {
    expect(groupItems([], "status")).toEqual([]);
  });

  it("returns empty array for null/undefined data", () => {
    expect(groupItems(null as any, "status")).toEqual([]);
    expect(groupItems(undefined as any, "status")).toEqual([]);
  });
});
