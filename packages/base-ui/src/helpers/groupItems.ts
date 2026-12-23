import { getByPath } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";

type GroupedData<T = DataRecord> = { groupKey: string; items: T[]; isEmpty: boolean };

/**
 * Groups an array of items by a field path, with optional explicit ordering.
 * Items with null/undefined group values are placed in an "Other" group.
 */
function groupItems<T = DataRecord>(
  data: readonly T[] | null | undefined,
  groupByField: string,
  groupOrder?: readonly string[],
): GroupedData<T>[] {
  if (!data || data.length === 0) return [];

  // Collect items into groups
  const groupMap = new Map<string, T[]>();
  for (const item of data) {
    const rawValue = getByPath(item, groupByField);
    const key =
      rawValue === null || rawValue === undefined ? "Other" : String(rawValue);

    const group = groupMap.get(key);
    if (group) {
      group.push(item);
    } else {
      groupMap.set(key, [item]);
    }
  }

  if (groupOrder && groupOrder.length > 0) {
    // Build groups in explicit order, including empty groups for missing keys
    const result: GroupedData<T>[] = [];
    const usedKeys = new Set<string>();

    for (const key of groupOrder) {
      const items = groupMap.get(key) || [];
      result.push({ groupKey: key, items, isEmpty: items.length === 0 });
      usedKeys.add(key);
    }

    // Append remaining keys not in groupOrder, sorted alphabetically, "Other" last
    const remaining = Array.from(groupMap.keys())
      .filter((k) => !usedKeys.has(k))
      .sort((a, b) => {
        if (a === "Other") return 1;
        if (b === "Other") return -1;
        return a.localeCompare(b);
      });

    for (const key of remaining) {
      result.push({
        groupKey: key,
        items: groupMap.get(key) ?? [],
        isEmpty: false,
      });
    }

    return result;
  }

  // No groupOrder: sort alphabetically, "Other" last
  const sortedKeys = Array.from(groupMap.keys()).sort((a, b) => {
    if (a === "Other") return 1;
    if (b === "Other") return -1;
    return a.localeCompare(b);
  });

  return sortedKeys.map((key) => ({
    groupKey: key,
    items: groupMap.get(key) ?? [],
    isEmpty: false,
  }));
}

export { groupItems };
export type { GroupedData };
