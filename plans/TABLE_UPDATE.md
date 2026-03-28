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

## Phase 2 — Stacked List Display Mode [DONE]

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

## Phase 3 — Grouped/Sectioned Views [DONE]

*Highest UX impact for overwhelm. Config-driven only — no user-facing toggle.*

**Key decisions:**
- Grouping is config-driven: `groupBy` present = always grouped, absent = flat. No user toggle.
- Grouping lives in ArrayList (parent), not in TableHover/StackedList — preserves correct CRUD indices.
- Each group renders its own TableHover/StackedList instance inside a reused `SectionBorder`.
- No new components created for group headers — SectionBorder already has collapsible, persistence, badge, ARIA.
- No existing helpers moved or relocated.

### 3.1 `groupItems` utility + tests
**File**: `packages/base-ui/src/helpers/groupItems.ts`

```typescript
import { getByPath } from "@moix197/helpers";

type GroupedData = { groupKey: string; items: any[]; isEmpty: boolean };

function groupItems(data: any[], groupByField: string, groupOrder?: string[]): GroupedData[]
```

**Logic:**
1. Iterate `data`, call `getByPath(item, groupByField)` per item to get group key
2. Collect into `Map<string, any[]>` keyed by group value
3. Items with `null`/`undefined` group value → `"Other"` group
4. If `groupOrder` provided: create groups in that order (including empty groups with `isEmpty: true`), append remaining keys alphabetically
5. If no `groupOrder`: sort alphabetically, `"Other"` last

**Tests**: `packages/base-ui/src/__tests__/groupItems.test.ts`
- Groups by simple field, nested dot-notation field
- Handles null/undefined → "Other"
- Respects groupOrder, shows empty groups when groupOrder specifies non-existent keys
- No groupOrder → alphabetical sort
- Empty data → empty array

**Verify:** `pnpm test` passes all groupItems tests

### 3.2 `indexOffset` in TableHover + StackedList
Add `indexOffset?: number` prop to both components' `TableProps` interface.

In the row render loop:
```typescript
const originalIndex = (indexOffset ?? 0) + index;
// Pass originalIndex to QuickMenuWithIcons, cb, deleteItemCb
```

~5-line change per file. Defaults to 0, so existing usage has zero regression.

**Verify:** Existing categories render identically. Callbacks receive correct indices when offset is applied.

### 3.3 SectionBorder styling for inner groups
- Pass a slimmer `className` to nested SectionBorders so they look subordinate to the outer section
- Each group uses `pageKey={parentPageKey}` + `sectionId={groupKey}` for independent collapse persistence
- `defaultExpanded={!isTerminalStatus(groupKey)}` — terminal groups collapsed by default
- Empty groups: badge shows 0, `defaultExpanded={false}`, "No items" message inside

**Verify:** Nested SectionBorder renders with less visual weight than outer section.

### 3.4 ArrayList grouping orchestration
ArrayList becomes the grouping orchestrator. No new state for toggling — `groupBy` in config = always grouped.

**New imports:**
```typescript
import { groupItems } from "@moix197/base-ui/helpers/groupItems";
// SectionBorder already imported
import { isTerminalStatus } from "@moix197/helpers";
```

**New props:** `groupBy?: string`, `groupOrder?: string[]`

**Compute groups:**
```typescript
const groupedData = useMemo(() => {
  if (!groupBy) return null;
  const groups = groupItems(items ?? [], groupBy, groupOrder);
  let offset = 0;
  return groups.map(group => {
    const result = { ...group, startIndex: offset };
    offset += group.items.length;
    return result;
  });
}, [items, groupBy, groupOrder]);
```

**Render:** When `groupedData` exists, map each group to a `SectionBorder` wrapping a TableHover/StackedList instance with `indexOffset={group.startIndex}`. When null, render flat (existing code unchanged).

**Move buttons:** Each group instance receives only its items. Existing guards (`itemsLength > 1`) naturally work within groups. Cross-group moves don't apply.

**initialLimit:** Works per-instance since each group gets its own component. "Show all" text changes to "Show all N in [groupKey]".

**Verify:**
- `groupBy: "status"` → items grouped with collapsible headers
- CRUD (add, delete, edit via drawer) works correctly in grouped mode
- Table/list displayMode toggle works while grouped
- Group collapse preferences persisted on refresh
- Config without `groupBy` → renders flat as before (no regression)

### 3.5 Config consumers pass-through
**`packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx`** — pass `groupBy`, `groupOrder` from config to ArrayList.

**`packages/forms/src/components/RelatedItemWithList.tsx`** — same pass-through.

**Verify:** End-to-end with a real config category.

### 3.6 Apply to a test config
- Add `groupBy: "status"` and `groupOrder` to one config (e.g., tasks or invoices)
- **Verify:** Full end-to-end test with real data

---

## Phase 4 — Dynamic Group-By Dropdown [DONE]

*Replace the hardcoded group toggle with a user-facing dropdown that lets users pick which field to group by.*

**Key decisions:**
- `allowGroupToggle: true` renders a dropdown button instead of the current simple toggle
- Dropdown options are derived from `valuesToUse` (excluding `quickMenu` and `indexValueName` types)
- Each option groups data by that field; a "None" option flattens the list
- Config `groupBy` becomes the **default selection**, not a hardcoded lock — users can group by any visible column
- `groupOrder` only applies when the active group field matches the config's `groupBy` — for any other field, groups are sorted alphabetically with "Other" last
- Selected field persisted in localStorage per section

### 4.1 Replace toggle button with dropdown

**File**: `packages/base-dashboard/src/components/lists/ArrayList.tsx`

- Replace the `FaLayerGroup` / `FaList` toggle button with a `DropdownButton` (already exported from `@moix197/base-ui`)
- Dropdown label: the grouping icon (`FaLayerGroup`); active state shows the selected field name
- Build options from `arrayListItem.itemsTable.values`:
  ```typescript
  const groupableFields = valuesToUse
      .filter(v => v.type !== "quickMenu" && v.type !== "indexValueName")
      .map(v => ({ label: v.label || v.key, value: v.value }));
  ```
- Add a "None" option at the top that sets grouping to `null` (flat view)
- On select: update `activeGroupField` state + persist to localStorage

### 4.2 Refactor group state

**File**: `packages/base-dashboard/src/components/lists/ArrayList.tsx`

- Replace `isGrouped: boolean` state with `activeGroupField: string | null`
- Initialize from localStorage → fall back to config `groupBy` → fall back to `null`
- `groupedData` useMemo uses `activeGroupField` instead of `groupBy` directly
- `groupOrder` only passed to `groupItems` when `activeGroupField === groupBy` (the config default); otherwise `undefined`

### 4.3 Update config shape

- `groupBy` remains as the **default** group field (optional) — no config changes needed
- `allowGroupToggle` now controls dropdown visibility (already wired)
- No new config properties required

**Verify Phase 4:**
- `allowGroupToggle: true` + `groupBy: "status"` → dropdown appears, "status" pre-selected, items grouped by status
- Select a different field (e.g., "deliverableName") → items regroup by that field, no `groupOrder` applied
- Select "None" → flat list
- Refresh → selection persisted
- `allowGroupToggle: false` or absent → no dropdown, behaves as Phase 3 (static `groupBy`)
- Config without `groupBy` + `allowGroupToggle: true` → dropdown appears with "None" selected by default

---

## Phase 5 — StackedList Two-Line Card Redesign + Polish [DONE]

*Restructure StackedList rows from a two-line card layout into a multi-column card grid. Includes button color refinements and mobile header fix.*

### Problem

The current StackedList row is a single-row flexbox: `[Title (flex-1)] ---gap--- [Badge] [Name] [Date] [⋮]`. This causes:
1. **Huge desktop gap** — `flex-1` on primary field expands greedily, pushing metadata far right
2. **No alignment across rows** — secondary fields have no width constraints, varying content sizes cause jagged layout
3. **Mobile info loss** — secondary fields hidden with `hidden sm:flex`, users see only title + actions
4. **Not distinct from table** — feels like a broken table rather than a purposeful list view

### Solution — Two-Line Card

Restructure each row into two lines, matching proven UX patterns (GitHub Issues, Linear, email clients):

```
┌──────────────────────────────────────────────────────┐
│ Invoice #1234                       [Pending]    [⋮] │
│ Client: Acme Corp                       03/28/2026  │
└──────────────────────────────────────────────────────┘
```

- **Top line**: title (left, semibold, truncate) + badge/status fields + quickMenu (right)
- **Bottom line**: text metadata as `label: value` pairs (left, dim) + date fields (right, dim)
- **No hidden fields on mobile** — two-line layout fits all screen sizes naturally

### 5.1 Extend field classification

**File**: `packages/base-ui/src/components/tables/StackedList.tsx`

Extend the existing `primaryField / secondaryFields / quickMenuField` useMemo to further classify secondary fields:

```typescript
const { primaryField, badgeFields, metadataFields, dateFields, quickMenuField } = useMemo(() => {
  if (!valuesToUse) return { primaryField: null, badgeFields: [], metadataFields: [], dateFields: [], quickMenuField: null };

  let primary: TableValue | null = null;
  let quickMenu: TableValue | null = null;
  const badges: TableValue[] = [];
  const metadata: TableValue[] = [];
  const dates: TableValue[] = [];

  for (const field of valuesToUse) {
    if (field.type === "quickMenu") {
      quickMenu = field;
    } else if (!primary && field.type !== "indexValueName") {
      primary = field;
    } else if (field.type === "badge" || field.type === "status") {
      badges.push(field);
    } else if (field.type === "date") {
      dates.push(field);
    } else {
      metadata.push(field);
    }
  }

  return { primaryField: primary, badgeFields: badges, metadataFields: metadata, dateFields: dates, quickMenuField: quickMenu };
}, [valuesToUse]);
```

Placement rules:
- **Top line right**: `badgeFields` (colored, prominent) + `quickMenuField`
- **Bottom line left**: `metadataFields` as `label: value` in small dim text
- **Bottom line right**: `dateFields` in small dim text

### 5.2 Restructure row layout

**File**: `packages/base-ui/src/components/tables/StackedList.tsx`

Replace the current single `flex items-center` row with a two-line card:

```tsx
<div className="flex flex-col gap-1 px-4 py-3 rounded-lg border border-gray-700 bg-primary transition-colors {statusBorder} {activeRing}">
  {/* Top line: title + badges + actions */}
  <div className="flex items-center gap-2">
    <div className="flex-1 min-w-0">
      <span className="font-semibold text-sm text-secondary uppercase truncate block">
        {renderCellValue(primaryField, item)}
      </span>
    </div>
    <div className="flex items-center gap-2 flex-shrink-0">
      {badgeFields.map(field => renderCellValue(field, item))}
      {quickMenu}
    </div>
  </div>

  {/* Bottom line: metadata left, dates right */}
  {(metadataFields.length > 0 || dateFields.length > 0) && (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-3 min-w-0">
        {metadataFields.map(field => (
          <span className="text-xs text-secondary/60 truncate">
            <span className="opacity-60">{field.label || field.key}:</span>{" "}
            {getNestedValue(item, field.value)}
          </span>
        ))}
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        {dateFields.map(field => renderCellValue(field, item))}
      </div>
    </div>
  )}
</div>
```

### 5.3 Remove `hidden sm:flex` on secondary fields

The two-line layout naturally fits all screen sizes. No more hiding secondary fields on mobile. Bottom line uses `flex-wrap` so metadata wraps gracefully on small screens.

### 5.4 What stays the same

- Status left-border stripe (`border-l-4`)
- Active ring state / hover state
- Show-more truncation logic
- All click handlers, CRUD callbacks, QuickMenu rendering
- `indexOffset` support
- Props interface (no changes needed)
- No changes to ArrayList, configs, or other consumers

**Verify Phase 5:**
- Open a category with `displayMode: "list"` and 4-5 fields → rows show two-line cards with title+badge on top, metadata below
- Rows with varying content lengths → badges align on top-right, no gap in the middle
- Mobile viewport → all fields visible (no more hidden secondary fields)
- Category with only 2-3 fields → bottom line minimal or absent, still clean
- Toggle between table and list → clearly different visual styles
- CRUD operations (add, delete, edit via drawer) still work in list mode
- Grouped mode + stacked list → still works correctly
- Show-more truncation → still works

---

## Config Shape Summary (After All Phases)

```typescript
// itemsTable in any config's arrayList definition
itemsTable: {
    values: [...],                          // existing — column definitions
    indexValueName?: string,                // existing — row numbering
    quickMenu?: string[],                   // existing — legacy action items
    initialLimit?: number,                  // Phase 1 — show-more truncation
    displayMode?: "table" | "list",         // Phase 2 — default mode
    allowDisplayModeToggle?: boolean,       // Phase 2 — user toggle visibility
    groupBy?: string,                       // Phase 3 — default field to group by
    groupOrder?: string[],                  // Phase 3 — explicit group ordering (only applies when grouping by the groupBy field)
    allowGroupToggle?: boolean,             // Phase 3 — show group toggle (Phase 4 upgrades to dropdown)
}
```

---

## What NOT to Change

- ArrayList's CRUD logic (add, delete, move, drawer) — stays as-is
- TableHover's existing rendering — only add indexOffset prop
- StackedList's props interface — no changes to public API
- QuickMenuWithIcons — unchanged
- SectionBorder — reused as-is for group headers (no modifications)
- FormDrawer — unchanged
- Config files that don't opt in — zero regression
- No existing helpers moved or relocated
