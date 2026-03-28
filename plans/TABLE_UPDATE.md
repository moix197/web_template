# ArrayList Display Modes Plan

## Context

The `ArrayList` component (`packages/base-dashboard/src/components/lists/ArrayList.tsx`) wraps `TableHover` (`packages/base-ui/src/components/tables/TableHover.tsx`) to display config-driven data as a table grid. When categories have 20+ items, the uniform table rows create visual overwhelm — every row competes equally for attention with no anchor points for scanning.

**Goal**: Introduce alternative display modes (stacked list first, grouped views later), improve scannability within the existing table, and give users a config-controlled toggle to switch views.

**Key constraint**: This is config-driven — the component doesn't know the data shape upfront. All changes must work with the existing `valuesToUse` / `itemsTable.values` descriptor array.

---

## Critical Files

| File | Role |
|---|---|
| `packages/base-ui/src/components/tables/TableHover.tsx` | Presentational table grid (289 lines) |
| `packages/base-dashboard/src/components/lists/ArrayList.tsx` | CRUD wrapper around TableHover |
| `packages/base-ui/src/components/borders/SectionBorder.tsx` | Collapsible section with `headerContent` slot |
| `packages/base-ui/src/components/others/QuickMenuWithIcons.tsx` | Row action menu |
| `apps/base-app/src/data/config/*.ts` | 17 config files with `itemsTable` definitions |
| `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx` | Primary consumer of ArrayList |
| `packages/forms/src/components/RelatedItemWithList.tsx` | Secondary consumer of ArrayList |

---

## Phase 1 — Table Scannability Quick Wins ✅ DONE

*No new components. Improve the existing TableHover.*

### 1.1 Status left-border stripe
Add a 4px colored left border to each table row, keyed to the item's status field. Preattentive visual encoding — users scan status before reading text.

- In `TableHover`, detect if any column in `valuesToUse` has `type: "badge"` or `type: "status"` — use that field's value to determine the border color
- Add a `statusColorMap` utility or reuse existing status color logic from `Badge.tsx`
- Apply as `border-l-4 border-l-{color}` on the row div

### 1.2 Column visual hierarchy
- Primary column (index 0, non-quickMenu): `font-semibold` + slightly larger
- Secondary columns: `text-muted-foreground` or reduced opacity
- This is a CSS-only change inside `TableHover`'s row rendering loop

### 1.3 "Show more" truncation
- Add `initialLimit?: number` to `itemsTable` config shape
- `TableHover` slices `data` to `initialLimit` (default: no limit / show all)
- Render a "Show all X items" button below the truncated list
- Config example: `itemsTable: { values: [...], initialLimit: 10 }`

### 1.4 Sticky header row
- Add `sticky top-0 z-10 bg-primary` to the header div in `TableHover` when data length exceeds a threshold (e.g., 10 items)
- Requires the parent container to have a max-height with overflow-y-auto

**Verify Phase 1:**
- Open any category with 20+ items → status border visible, primary column stands out
- Scroll a long list → header stays pinned
- Add `initialLimit: 5` to one config → only 5 items shown with "Show all" button
- Existing categories without changes → render exactly as before (no regression)

---

## Phase 2 — Stacked List Display Mode

*New presentational component + displayMode plumbing.*

### 2.1 Create `StackedList` component
**File**: `packages/base-ui/src/components/tables/StackedList.tsx`

- Accepts the **same props interface** as `TableHover` (same `TableProps`)
- Renders each item as a horizontal strip:
  - Left: primary field (`valuesToUse[0]`) with semibold weight
  - Center/right: secondary fields as small badges or muted text
  - Far right: quickMenu (if present in `valuesToUse`)
- On mobile: stacks vertically (already natural for a list layout)
- Supports the same cell types: `text`, `badge`, `date`, `isActive`, `quickMenu`, `status`
- Supports `deleteItemCb`, `moveItemCb`, `cb` (row click), `customActions` — same handlers
- Inherits Phase 1 features: status left-border, show-more, visual hierarchy

### 2.2 Add `displayMode` to ArrayList
- New optional prop: `displayMode?: "table" | "list"`, defaults to `"table"`
- Read from config: `arrayListItem.itemsTable.displayMode`
- Single conditional branch: render `TableHover` or `StackedList`
- CRUD logic (add, delete, move, drawer) stays untouched

### 2.3 Display mode toggle (config-controlled)
- New config property: `itemsTable.allowDisplayModeToggle?: boolean` (default `false`)
- When `true`, render a small icon toggle (table icon / list icon) in the `SectionBorder` `headerContent` slot, next to the existing "Add New" button
- Toggle switches between `"table"` and `"list"` modes locally via `useState`
- The `displayMode` from config sets the **default**; the toggle overrides it in the current session
- When `allowDisplayModeToggle` is `false` or absent, no toggle shown — behaves exactly as today

### 2.4 Persist user preference
- Store selected mode in `localStorage` using the same `pageKey` pattern that `SectionBorder` already uses for collapse state
- Key format: `displayMode_${pageKey}`
- On mount, check localStorage → use stored preference if exists, otherwise fall back to config default

**Verify Phase 2:**
- Set `displayMode: "list"` on one config → items render as stacked list
- Set `allowDisplayModeToggle: true` → toggle icon appears in section header
- Click toggle → switches between table and list views
- Refresh page → preference persisted
- Config without `displayMode` → renders as table (no regression)
- All CRUD operations (add, delete, reorder, edit via drawer) work in both modes

---

## Phase 3 — Grouped/Sectioned Views

*Highest UX impact for overwhelm, but more complex.*

### 3.1 Add `groupBy` config property
- New config property: `itemsTable.groupBy?: string` — field name to group by (e.g., `"status"`, `"kind"`)
- Optional: `itemsTable.groupOrder?: string[]` — explicit ordering of group keys (e.g., `["pending", "inProgress", "completed"]`)
- Without `groupOrder`, groups are sorted alphabetically

### 3.2 Grouping logic (shared utility)
**File**: `packages/base-ui/src/utils/groupItems.ts`

- `groupItems(data: any[], groupByField: string, groupOrder?: string[]): GroupedData[]`
- Returns `{ groupKey: string, items: any[] }[]`
- Handles nested paths (dot notation) since `getNestedValue` already exists in TableHover
- Used by both `TableHover` and `StackedList`

### 3.3 Render grouped sections
- Both `TableHover` and `StackedList` accept `groupBy` and `groupOrder` props
- When `groupBy` is set, render items under collapsible group headers with item count badges
- Each group header: `groupKey` label + `(N items)` badge + collapse/expand chevron
- Completed/terminal status groups collapse by default; others expand by default
- Phase 1's `initialLimit` applies per-group, not globally

### 3.4 Add `"grouped-list"` display mode
- Extend `displayMode` to `"table" | "list" | "grouped-list"`
- `"grouped-list"` = stacked list layout + grouping enabled
- Toggle cycles through available modes (or just shows the modes that make sense based on config)

**Verify Phase 3:**
- Set `groupBy: "status"` on a tasks config → items grouped by status with collapsible headers
- Set `groupOrder: ["pending", "inProgress", "completed"]` → groups appear in that order
- Collapse a group → persists on refresh
- "Completed" group auto-collapsed by default
- All CRUD operations work within grouped views
- Toggle cycles between table / list / grouped-list

---

## Config Shape Summary (After All Phases)

```typescript
// itemsTable in any config's arrayList definition
itemsTable: {
    values: [...],                          // existing — column definitions
    indexValueName?: string,                // existing — row numbering
    quickMenu?: string[],                   // existing — legacy action items
    initialLimit?: number,                  // Phase 1 — show-more truncation
    displayMode?: "table" | "list" | "grouped-list",  // Phase 2/3 — default mode
    allowDisplayModeToggle?: boolean,       // Phase 2 — user toggle visibility
    groupBy?: string,                       // Phase 3 — field to group by
    groupOrder?: string[],                  // Phase 3 — explicit group ordering
}
```

---

## What NOT to Change

- ArrayList's CRUD logic (add, delete, move, drawer) — stays as-is
- TableHover's existing API — only additive changes
- Config files that don't opt in — zero regression
- QuickMenuWithIcons — reused as-is in both display modes
- SectionBorder — used as-is, just more content in `headerContent`
